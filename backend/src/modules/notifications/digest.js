const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const { naira } = require("../../utils/money");
const { WAT_OFFSET_MS, periodStarts } = require("../../utils/time");
const { notify, shopRecipients } = require("./notification.service");

const HOUR_MS = 60 * 60 * 1000;
const BATCH = 200;

// Start of the current hour in Enugu, as a UTC Date. WAT has whole-hour offset, so this is just
// the UTC hour; kept explicit for clarity.
const hourStart = (now) => new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
const watHour = (now) => new Date(now.getTime() + WAT_OFFSET_MS).getUTCHours();

// Claims due summaries (one row per person, shop and period) and sends them, a batch per
// transaction. The insert's primary key is the lock: a second server's insert does nothing.
// If sending fails the claim rolls back with it and the next tick tries again.
const runKind = async ({ kind, mode, periodStart, periodEnd, eveningHour = null, title, skipEmpty }) => {
  const hourFilter = eveningHour == null ? Prisma.empty : Prisma.sql`AND p."eveningHour" = ${eveningHour}`;
  for (;;) {
    const sent = await prisma.$transaction(async (tx) => {
      const claimed = await tx.$queryRaw`
        INSERT INTO "DigestRun" ("userId", "shopId", kind, "periodStart")
        SELECT p."userId", p."shopId", ${kind}, ${periodStart}
        FROM "NotificationPreference" p
        JOIN "Shop" s ON s.id = p."shopId" AND s.status <> 'SUSPENDED'
        WHERE p."saleMode" = ${mode}::"SaleAlertMode" ${hourFilter}
          AND NOT EXISTS (
            SELECT 1 FROM "DigestRun" d
            WHERE d."userId" = p."userId" AND d."shopId" = p."shopId" AND d.kind = ${kind} AND d."periodStart" = ${periodStart})
        LIMIT ${BATCH}
        ON CONFLICT DO NOTHING
        RETURNING "userId", "shopId"`;
      if (!claimed.length) return 0;

      const shopIds = [...new Set(claimed.map((c) => c.shopId))];
      const totals = await tx.invoice.groupBy({
        by: ["shopId"],
        where: { shopId: { in: shopIds }, status: "PAID", paidAt: { gte: periodStart, lt: periodEnd } },
        _sum: { totalKobo: true },
        _count: true,
      });
      const byShop = new Map(totals.map((t) => [t.shopId, { kobo: Number(t._sum.totalKobo ?? 0), count: t._count }]));
      const shops = new Map(
        (await tx.shop.findMany({ where: { id: { in: shopIds } }, select: { id: true, name: true } })).map((s) => [s.id, s.name])
      );

      for (const shopId of shopIds) {
        const stats = byShop.get(shopId) ?? { kobo: 0, count: 0 };
        if (skipEmpty && stats.count === 0) continue;
        // Only people who can still see the shop's sales.
        const allowed = new Set(await shopRecipients(tx, shopId, "sale.viewAll"));
        const userIds = claimed.filter((c) => c.shopId === shopId && allowed.has(c.userId)).map((c) => c.userId);
        await notify(tx, {
          userIds,
          shopId,
          type: `sales.${kind}`,
          title: title(shops.get(shopId) ?? "Your shop"),
          body: stats.count
            ? `${naira(stats.kobo)} from ${stats.count} sale${stats.count === 1 ? "" : "s"}`
            : "No sales recorded today.",
          url: "/dashboard/sales",
          data: { periodStart, salesKobo: stats.kobo, count: stats.count },
        });
      }
      return claimed.length;
    });
    if (sent < BATCH) return;
  }
};

// Called every minute by the notification worker.
const runDigests = async (now = new Date()) => {
  const thisHour = hourStart(now);
  // Last full hour, sent from the start of the next one.
  await runKind({
    kind: "hourly",
    mode: "HOURLY",
    periodStart: new Date(thisHour.getTime() - HOUR_MS),
    periodEnd: thisHour,
    title: (name) => `${name} · last hour`,
    skipEmpty: true,
  });
  // Today so far, sent once in the chosen evening hour.
  const hour = watHour(now);
  if (hour >= 17 && hour <= 23) {
    await runKind({
      kind: "evening",
      mode: "EVENING",
      periodStart: periodStarts(now).today,
      periodEnd: now,
      eveningHour: hour,
      title: (name) => `${name} · today`,
      skipEmpty: false,
    });
  }
};

module.exports = { runDigests };
