const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const overviewSchema = z.object({ from: ymd.optional(), to: ymd.optional() });
const MAX_DAYS = 366;

const n = (v) => Number(v ?? 0);
const dayKey = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// Everything the reports page charts, for a stretch of Enugu days and the same length before it:
// money per day (sales, cost of goods, expenses), store orders and visits per day, how people
// paid, the hours sales happen, and the products that sold. Sales count on the day they were
// fully paid, like the profit report. Profit figures are left out for staff who can't see costs.
const reportOverview = async (shopId, userId, { from, to }) => {
  const { role } = await getShopAccess(shopId, userId, "reports.view");
  const withCost = can(role, "product.cost");

  const today = watDate();
  const toDay = to ?? today;
  const fromDay = from ?? watDate(new Date(watDateStart(toDay).getTime() - 29 * DAY_MS + DAY_MS / 2));
  const start = watDateStart(fromDay);
  const end = new Date(watDateStart(toDay).getTime() + DAY_MS);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new AppError(400, "That isn't a real date");
  if (end <= start) throw new AppError(400, "The end date is before the start date");
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (days > MAX_DAYS) throw new AppError(400, "Pick at most a year");
  const prevStart = new Date(start.getTime() - days * DAY_MS);
  const prevFromDay = watDate(prevStart);

  const [sales, costs, expenses, orders, visits, methods, hours, topProducts, owed] = await Promise.all([
    // Paid sales per Enugu day, this period and the one before.
    prisma.$queryRaw`
      SELECT (v."paidAt" + interval '1 hour')::date AS day, SUM(v."totalKobo")::bigint AS kobo, COUNT(*)::int AS count
      FROM "Invoice" v
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${prevStart} AND v."paidAt" < ${end}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT (v."paidAt" + interval '1 hour')::date AS day,
             COALESCE(SUM(i."unitCostKobo" * i.quantity), 0)::bigint AS cost,
             COALESCE(SUM(i."lineTotalKobo") FILTER (WHERE i."unitCostKobo" IS NULL), 0)::bigint AS "noCost"
      FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${prevStart} AND v."paidAt" < ${end}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT (e."spentAt" + interval '1 hour')::date AS day, e.category, SUM(e."amountKobo")::bigint AS kobo
      FROM "Expense" e
      WHERE e."shopId" = ${shopId} AND e."spentAt" >= ${prevStart} AND e."spentAt" < ${end}
      GROUP BY 1, 2`,
    // Orders placed on the online store, by the day they came in.
    prisma.$queryRaw`
      SELECT (v."issuedAt" + interval '1 hour')::date AS day, COUNT(*)::int AS count
      FROM "Invoice" v
      WHERE v."shopId" = ${shopId} AND v.source = 'STOREFRONT' AND v."issuedAt" >= ${prevStart} AND v."issuedAt" < ${end}
      GROUP BY 1`,
    prisma.shopStat.groupBy({
      by: ["day"],
      where: { shopId, kind: "STORE_VIEW", day: { gte: new Date(`${prevFromDay}T00:00:00Z`), lt: new Date(`${watDate(end)}T00:00:00Z`) } },
      _sum: { count: true },
    }),
    prisma.$queryRaw`
      SELECT COALESCE(v."paymentMethod"::text, 'OTHER') AS method, SUM(v."totalKobo")::bigint AS kobo, COUNT(*)::int AS count
      FROM "Invoice" v
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT EXTRACT(HOUR FROM v."paidAt" + interval '1 hour')::int AS hour, SUM(v."totalKobo")::bigint AS kobo, COUNT(*)::int AS count
      FROM "Invoice" v
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT i."productId" AS id, MAX(i.description) AS name, SUM(i.quantity)::int AS quantity,
             SUM(i."lineTotalKobo")::bigint AS "salesKobo",
             SUM(i."lineTotalKobo" - i."unitCostKobo" * i.quantity) FILTER (WHERE i."unitCostKobo" IS NOT NULL)::bigint AS "profitKobo",
             BOOL_OR(i."unitCostKobo" IS NULL) AS "missingCost"
      FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}
      GROUP BY i."productId", CASE WHEN i."productId" IS NULL THEN i.description END
      ORDER BY "salesKobo" DESC
      LIMIT 10`,
    // Credit given in the period that is still unpaid.
    prisma.$queryRaw`
      SELECT COALESCE(SUM(v."totalKobo" - v."paidKobo"), 0)::bigint AS kobo, COUNT(*)::int AS count
      FROM "Invoice" v
      WHERE v."shopId" = ${shopId} AND v.status = 'UNPAID' AND v."creditAt" >= ${start} AND v."creditAt" < ${end}`,
  ]);

  // One row per day from the start of the earlier period to the end, zero where nothing happened.
  const rows = new Map();
  for (let t = prevStart.getTime(); t < end.getTime(); t += DAY_MS) {
    const day = watDate(new Date(t + DAY_MS / 2));
    rows.set(day, { day, salesKobo: 0, sales: 0, costKobo: 0, noCostKobo: 0, expensesKobo: 0, orders: 0, visits: 0 });
  }
  const at = (d) => rows.get(dayKey(d));
  for (const r of sales) Object.assign(at(r.day) ?? {}, { salesKobo: n(r.kobo), sales: n(r.count) });
  for (const r of costs) Object.assign(at(r.day) ?? {}, { costKobo: n(r.cost), noCostKobo: n(r.noCost) });
  for (const r of orders) Object.assign(at(r.day) ?? {}, { orders: n(r.count) });
  for (const r of visits) Object.assign(at(r.day) ?? {}, { visits: n(r._sum.count) });
  const byCategory = new Map();
  for (const r of expenses) {
    const row = at(r.day);
    if (!row) continue;
    row.expensesKobo += n(r.kobo);
    if (row.day >= fromDay) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + n(r.kobo));
  }

  const all = [...rows.values()].map((r) => ({
    day: r.day,
    salesKobo: r.salesKobo,
    sales: r.sales,
    orders: r.orders,
    visits: r.visits,
    expensesKobo: r.expensesKobo,
    ...(withCost && { profitKobo: r.salesKobo - r.costKobo - r.expensesKobo, costKobo: r.costKobo, noCostKobo: r.noCostKobo }),
  }));
  const series = all.filter((r) => r.day >= fromDay);
  const before = all.filter((r) => r.day < fromDay);
  const total = (list) => {
    const t = { salesKobo: 0, sales: 0, orders: 0, visits: 0, expensesKobo: 0, ...(withCost && { profitKobo: 0, costKobo: 0, noCostKobo: 0 }) };
    for (const r of list) for (const k of Object.keys(t)) t[k] += r[k] ?? 0;
    return t;
  };

  return {
    from: fromDay,
    to: toDay,
    days,
    withCost,
    totals: total(series),
    previous: total(before),
    series,
    // The earlier period, day by day, so a chart can draw it faintly behind this one.
    previousSeries: before.map((r) => ({ day: r.day, salesKobo: r.salesKobo, ...(withCost && { profitKobo: r.profitKobo }) })),
    methods: methods.map((m) => ({ method: m.method, kobo: n(m.kobo), count: n(m.count) })).sort((a, b) => b.kobo - a.kobo),
    hours: Array.from({ length: 24 }, (_, hour) => {
      const h = hours.find((x) => n(x.hour) === hour);
      return { hour, kobo: n(h?.kobo), count: n(h?.count) };
    }),
    expenses: [...byCategory].map(([category, kobo]) => ({ category, kobo })).sort((a, b) => b.kobo - a.kobo),
    topProducts: topProducts.map((p) => ({
      id: p.id,
      name: p.name,
      quantity: n(p.quantity),
      salesKobo: n(p.salesKobo),
      // Profit on the units that had a cost price; null when none did.
      profitKobo: withCost && p.profitKobo != null ? n(p.profitKobo) : null,
      ...(withCost && { missingCost: Boolean(p.missingCost) }),
    })),
    owed: { kobo: n(owed[0]?.kobo), count: n(owed[0]?.count) },
  };
};

module.exports = { overviewSchema, reportOverview };
