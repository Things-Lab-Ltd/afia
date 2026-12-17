const prisma = require("../../config/prismaClient");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { periodStarts, WAT_OFFSET_MS, DAY_MS } = require("../../utils/time");

const LOW_STOCK_AT = 3;

const paidSince = (shopId, since, mine) =>
  prisma.invoice.aggregate({
    where: { shopId, status: "PAID", paidAt: { gte: since }, ...mine },
    _sum: { totalKobo: true },
    _count: true,
  });

const toPeriod = (agg) => ({ salesKobo: Number(agg._sum.totalKobo ?? 0), count: agg._count });

// Sales per Enugu calendar day for the last 7 days, oldest first, zero-filled.
const last7Days = async (shopId, todayStart, userId = null) => {
  const from = new Date(todayStart.getTime() - 6 * DAY_MS);
  const rows = await prisma.$queryRaw`
    SELECT to_char(("paidAt" + interval '1 hour')::date, 'YYYY-MM-DD') AS day, SUM("totalKobo")::bigint AS total
    FROM "Invoice"
    WHERE "shopId" = ${shopId} AND status = 'PAID' AND "paidAt" >= ${from}
      AND (${userId}::text IS NULL OR "createdById" = ${userId})
    GROUP BY 1
  `;
  const byDay = new Map(rows.map((r) => [r.day, Number(r.total)]));
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(from.getTime() + i * DAY_MS + WAT_OFFSET_MS).toISOString().slice(0, 10);
    return { day, salesKobo: byDay.get(day) ?? 0 };
  });
};

// Owners and managers see the whole shop. Sales staff see only the sales they recorded.
const getSummary = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  const everything = can(role, "reports.view");
  const mine = everything ? {} : { createdById: userId };
  const starts = periodStarts();
  const [today, week, month, unpaid, lowStock, lowStockCount, productCount, recent, daily] = await Promise.all([
    paidSince(shopId, starts.today, mine),
    paidSince(shopId, starts.week, mine),
    paidSince(shopId, starts.month, mine),
    prisma.invoice.aggregate({ where: { shopId, status: "UNPAID", ...mine }, _sum: { totalKobo: true }, _count: true }),
    prisma.product.findMany({
      where: { shopId, isActive: true, quantity: { lte: LOW_STOCK_AT } },
      orderBy: { quantity: "asc" },
      take: 5,
      select: { id: true, name: true, quantity: true, images: { take: 1, orderBy: { position: "asc" }, select: { url: true } } },
    }),
    // The list above stops at 5; this is how many there really are.
    prisma.product.count({ where: { shopId, isActive: true, quantity: { lte: LOW_STOCK_AT } } }),
    prisma.product.count({ where: { shopId } }),
    prisma.invoice.findMany({
      where: { shopId, ...mine },
      orderBy: { issuedAt: "desc" },
      take: 5,
      select: {
        id: true, number: true, invoiceRef: true, receiptNumber: true, receiptRef: true, status: true, totalKobo: true, customerName: true, issuedAt: true, paidAt: true, creditAt: true,
        createdBy: { select: { id: true, name: true, phone: true } },
      },
    }),
    last7Days(shopId, starts.today, everything ? null : userId),
  ]);

  return {
    scope: everything ? "shop" : "mine",
    today: toPeriod(today),
    week: toPeriod(week),
    month: toPeriod(month),
    unpaid: toPeriod(unpaid),
    lowStock,
    lowStockCount,
    lowStockAt: LOW_STOCK_AT,
    productCount,
    recent,
    daily,
  };
};

// Paid sales per person who recorded them, best first. Owners and managers only.
const getStaffBoard = async (shopId, userId, period) => {
  await getShopAccess(shopId, userId, "reports.view");
  const since = periodStarts()[period];
  const rows = await prisma.invoice.groupBy({
    by: ["createdById"],
    where: { shopId, status: "PAID", paidAt: { gte: since }, createdById: { not: null } },
    _sum: { totalKobo: true },
    _count: true,
  });
  const ids = rows.map((r) => r.createdById);
  const [users, members] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true } }),
    prisma.shopMember.findMany({ where: { shopId, userId: { in: ids } }, select: { userId: true, name: true, role: true } }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const memberById = new Map(members.map((m) => [m.userId, m]));
  const people = rows
    .map((r) => {
      const m = memberById.get(r.createdById);
      const u = userById.get(r.createdById);
      return {
        userId: r.createdById,
        name: m?.name || u?.name || u?.phone || "Former staff",
        role: m?.role ?? "OWNER",
        salesKobo: Number(r._sum.totalKobo ?? 0),
        count: r._count,
      };
    })
    .sort((a, b) => b.salesKobo - a.salesKobo || b.count - a.count);
  return { period, people };
};

module.exports = { getSummary, getStaffBoard, LOW_STOCK_AT };
