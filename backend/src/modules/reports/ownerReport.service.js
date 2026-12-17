const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const { naira } = require("../../utils/money");
const { appUrl } = require("../../utils/appUrl");
const { watDate, watDateStart, WAT_OFFSET_MS, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { notify } = require("../notifications/notification.service");
const { LOW_STOCK_AT } = require("../sales/summary.service");

// Owner report (item 41): the day or week in a few lines, written to be sent to the owner's own
// WhatsApp (one tap from the reminder). Afia doesn't message WhatsApp itself: that needs the
// Business API, which costs per message; the share link is free and needs no approval.

const BATCH = 100;

// Daily: today so far. Weekly: the seven days before this Monday.
const periodFor = (period, now = new Date()) => {
  const today = watDateStart(watDate(now));
  if (period === "day") return { start: today, end: new Date(Math.min(now.getTime(), today.getTime() + DAY_MS)), days: 1 };
  const weekday = (new Date(now.getTime() + WAT_OFFSET_MS).getUTCDay() + 6) % 7;
  const monday = new Date(today.getTime() - weekday * DAY_MS);
  return { start: new Date(monday.getTime() - 7 * DAY_MS), end: monday, days: 7 };
};

const change = (now, before) => {
  if (!before) return now ? " (new)" : "";
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? " (same as before)" : ` (${pct > 0 ? "up" : "down"} ${Math.abs(pct)}%)`;
};

// The numbers, for a role that may see them. Cost and profit only for people allowed product costs.
const buildReport = async (shop, role, period, now = new Date()) => {
  const { start, end, days } = periodFor(period, now);
  const prevStart = new Date(start.getTime() - days * DAY_MS);
  const paid = (from, to) => ({ shopId: shop.id, status: "PAID", paidAt: { gte: from, lt: to } });
  const showCost = can(role, "product.cost");
  const [sales, prev, top, [cost], expenses, unpaid, lowStock, waiting, visits] = await Promise.all([
    prisma.invoice.aggregate({ where: paid(start, end), _sum: { totalKobo: true }, _count: true }),
    prisma.invoice.aggregate({ where: paid(prevStart, start), _sum: { totalKobo: true } }),
    prisma.$queryRaw`
      SELECT MAX(i.description) AS name, SUM(i.quantity)::int AS quantity
      FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
      WHERE v."shopId" = ${shop.id} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}
      GROUP BY COALESCE(i."productId"::text, i.description) ORDER BY quantity DESC LIMIT 3`,
    showCost
      ? prisma.$queryRaw`
          SELECT COALESCE(SUM(i."lineTotalKobo" - i."unitCostKobo" * i.quantity), 0)::bigint AS profit,
                 COUNT(*) FILTER (WHERE i."unitCostKobo" IS NULL)::int AS missing
          FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
          WHERE v."shopId" = ${shop.id} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}`
      : [null],
    showCost ? prisma.expense.aggregate({ where: { shopId: shop.id, spentAt: { gte: start, lt: end } }, _sum: { amountKobo: true } }) : null,
    prisma.invoice.aggregate({ where: { shopId: shop.id, status: "UNPAID", NOT: { payOnline: true, paidKobo: 0 } }, _sum: { totalKobo: true, paidKobo: true }, _count: true }),
    prisma.product.count({ where: { shopId: shop.id, isActive: true, quantity: { lte: LOW_STOCK_AT } } }),
    prisma.invoice.count({ where: { shopId: shop.id, orderStatus: "NEW", status: { not: "CANCELLED" }, NOT: { payOnline: true, paidKobo: 0 } } }),
    prisma.shopStat.aggregate({
      // Stat days are Enugu calendar dates.
      where: { shopId: shop.id, kind: "STORE_VIEW", day: { gte: new Date(`${watDate(start)}T00:00:00Z`), lte: new Date(`${watDate(new Date(end.getTime() - 1))}T00:00:00Z`) } },
      _sum: { count: true },
    }),
  ]);
  const salesKobo = Number(sales._sum.totalKobo ?? 0);
  const prevKobo = Number(prev._sum.totalKobo ?? 0);
  const owed = Number(unpaid._sum.totalKobo ?? 0) - Number(unpaid._sum.paidKobo ?? 0);
  const label = period === "day" ? `today (${watDate(start)})` : `last week (${watDate(start)} to ${watDate(new Date(end.getTime() - DAY_MS))})`;

  // Plain lines with bold labels: they read well in WhatsApp without emoji.
  const lines = [`*${shop.name}* — ${label}`, ""];
  lines.push(`*Sales:* ${naira(salesKobo)} from ${sales._count} sale${sales._count === 1 ? "" : "s"}${change(salesKobo, prevKobo)}`);
  let profitKobo = null;
  let spentKobo = null;
  if (showCost && cost) {
    profitKobo = Number(cost.profit);
    spentKobo = Number(expenses?._sum.amountKobo ?? 0);
    lines.push(`*Profit on goods:* ${naira(profitKobo)}${cost.missing ? " (some items have no cost price)" : ""}`);
    if (spentKobo) lines.push(`*Expenses:* ${naira(spentKobo)}, so ${naira(profitKobo - spentKobo)} after expenses`);
  }
  if (top.length) lines.push(`*Best sellers:* ${top.map((t) => `${t.name} (${t.quantity})`).join(", ")}`);
  if (unpaid._count) lines.push(`*Owed to you:* ${naira(owed)} by ${unpaid._count} customer${unpaid._count === 1 ? "" : "s"}`);
  if (waiting) lines.push(`*New orders waiting:* ${waiting}`);
  if (lowStock) lines.push(`*Running low:* ${lowStock} product${lowStock === 1 ? "" : "s"}`);
  const views = visits._sum.count ?? 0;
  if (views) lines.push(`*Store visits:* ${views}`);
  lines.push("", `Open Afia: ${appUrl("/dashboard")}`);
  return {
    period,
    from: watDate(start),
    to: watDate(new Date(end.getTime() - 1)),
    salesKobo,
    salesCount: sales._count,
    previousSalesKobo: prevKobo,
    // Null for people who can't see costs.
    profitKobo,
    expensesKobo: spentKobo,
    missingCost: Boolean(cost?.missing),
    top: top.map((t) => ({ name: t.name, quantity: Number(t.quantity) })),
    owed: { kobo: owed, customers: unpaid._count },
    waitingOrders: waiting,
    lowStock,
    visits: views,
    text: lines.join("\n"),
  };
};

const ownerReport = async (shopId, userId, period) => {
  const { shop, role } = await getShopAccess(shopId, userId, "reports.view");
  return buildReport(shop, role, period);
};

const watHour = (now) => new Date(now.getTime() + WAT_OFFSET_MS).getUTCHours();

// Worker, every minute: claim this hour's reports (DigestRun's key stops a second send) and remind
// each person, a batch per transaction.
const runReports = async (now = new Date()) => {
  const hour = watHour(now);
  const today = watDateStart(watDate(now));
  const monday = (new Date(now.getTime() + WAT_OFFSET_MS).getUTCDay() + 6) % 7 === 0;
  const kinds = [["report.daily", "DAILY", "day"], ...(monday ? [["report.weekly", "WEEKLY", "week"]] : [])];
  for (const [kind, freq, period] of kinds) {
    for (;;) {
      const claimed = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw`
          INSERT INTO "DigestRun" ("userId", "shopId", kind, "periodStart")
          SELECT p."userId", p."shopId", ${kind}, ${today}
          FROM "NotificationPreference" p JOIN "Shop" s ON s.id = p."shopId" AND s.status <> 'SUSPENDED'
          WHERE p.report = ${freq}::"ReportFrequency" AND p."reportHour" = ${hour}
            AND NOT EXISTS (SELECT 1 FROM "DigestRun" d WHERE d."userId" = p."userId" AND d."shopId" = p."shopId" AND d.kind = ${kind} AND d."periodStart" = ${today})
          LIMIT ${BATCH}
          ON CONFLICT DO NOTHING
          RETURNING "userId", "shopId"`;
        if (!rows.length) return rows;
        const shopIds = [...new Set(rows.map((r) => r.shopId))];
        const shops = new Map((await tx.shop.findMany({ where: { id: { in: shopIds } }, select: { id: true, name: true, ownerId: true } })).map((s) => [s.id, s]));
        const members = await tx.shopMember.findMany({ where: { shopId: { in: shopIds }, status: "ACTIVE" }, select: { shopId: true, userId: true, role: true } });
        const roleOf = (r) => (shops.get(r.shopId)?.ownerId === r.userId ? "OWNER" : members.find((m) => m.shopId === r.shopId && m.userId === r.userId)?.role);
        for (const r of rows) {
          const role = roleOf(r);
          if (!role || !can(role, "reports.view")) continue;
          await notify(tx, {
            userIds: [r.userId],
            shopId: r.shopId,
            type: `report.${period}`,
            title: period === "day" ? "Your day in numbers" : "Your week in numbers",
            body: `${shops.get(r.shopId).name}: tap to see it and send it to your WhatsApp.`,
            url: `/dashboard/report?period=${period}`,
            data: { period },
          });
        }
        return rows;
      });
      if (claimed.length < BATCH) break;
    }
  }
};

module.exports = { ownerReport, buildReport, periodFor, runReports };
