const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const profitSchema = z.object({ from: ymd.optional(), to: ymd.optional() });
const MAX_DAYS = 366;

// Profit for a stretch of Enugu days. Sales count on the day they were fully paid (a credit sale
// counts once paid off). Cost is the cost price saved on each line at the time of sale.
const getProfit = async (shopId, userId, { from, to }) => {
  await getShopAccess(shopId, userId, "reports.view");
  await getShopAccess(shopId, userId, "product.cost");
  const today = watDate();
  const fromDay = from ?? `${today.slice(0, 8)}01`;
  const toDay = to ?? today;
  const start = watDateStart(fromDay);
  const end = new Date(watDateStart(toDay).getTime() + DAY_MS);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new AppError(400, "That isn't a real date");
  if (end <= start) throw new AppError(400, "The end date is before the start date");
  if (end.getTime() - start.getTime() > MAX_DAYS * DAY_MS) throw new AppError(400, "Pick at most a year");

  const paid = { shopId, status: "PAID", paidAt: { gte: start, lt: end } };
  const [sales, [cost], expenses, topProducts] = await Promise.all([
    prisma.invoice.aggregate({ where: paid, _sum: { totalKobo: true, discountKobo: true, deliveryKobo: true }, _count: true }),
    prisma.$queryRaw`
      SELECT COALESCE(SUM(i."unitCostKobo" * i.quantity), 0)::bigint AS cost,
             COUNT(*) FILTER (WHERE i."unitCostKobo" IS NULL)::int AS "linesWithoutCost",
             COALESCE(SUM(i."lineTotalKobo") FILTER (WHERE i."unitCostKobo" IS NULL), 0)::bigint AS "salesWithoutCost"
      FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}`,
    prisma.expense.groupBy({ by: ["category"], where: { shopId, spentAt: { gte: start, lt: end } }, _sum: { amountKobo: true } }),
    prisma.$queryRaw`
      SELECT i."productId", MAX(i.description) AS name, SUM(i.quantity)::int AS quantity,
             SUM(i."lineTotalKobo")::bigint AS "salesKobo",
             SUM(i."lineTotalKobo" - i."unitCostKobo" * i.quantity)::bigint AS "profitKobo"
      FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId"
      WHERE v."shopId" = ${shopId} AND v.status = 'PAID' AND v."paidAt" >= ${start} AND v."paidAt" < ${end}
        AND i."productId" IS NOT NULL AND i."unitCostKobo" IS NOT NULL
      GROUP BY i."productId"
      ORDER BY "profitKobo" DESC
      LIMIT 10`,
  ]);

  const salesKobo = Number(sales._sum.totalKobo ?? 0);
  const costKobo = Number(cost.cost);
  // Delivery charged to customers is income, but not from goods; discounts already came off totals.
  const grossProfitKobo = salesKobo - costKobo;
  const byCategory = expenses.map((e) => ({ category: e.category, amountKobo: Number(e._sum.amountKobo ?? 0) })).sort((a, b) => b.amountKobo - a.amountKobo);
  const expensesKobo = byCategory.reduce((n, e) => n + e.amountKobo, 0);
  return {
    from: fromDay,
    to: toDay,
    salesCount: sales._count,
    salesKobo,
    discountKobo: Number(sales._sum.discountKobo ?? 0),
    deliveryKobo: Number(sales._sum.deliveryKobo ?? 0),
    costKobo,
    grossProfitKobo,
    expensesKobo,
    netProfitKobo: grossProfitKobo - expensesKobo,
    expenses: byCategory,
    // Lines sold without a cost price make profit look higher than it is; the app says so.
    linesWithoutCost: cost.linesWithoutCost,
    salesWithoutCostKobo: Number(cost.salesWithoutCost),
    topProducts: topProducts.map((p) => ({ ...p, salesKobo: Number(p.salesKobo), profitKobo: Number(p.profitKobo) })),
  };
};

module.exports = { profitSchema, getProfit };
