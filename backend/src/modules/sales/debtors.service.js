const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");

// Open credit sales: goods taken, not fully paid. Staff see only the ones they sold.
const openCredit = (shopId, role, userId) => ({
  shopId,
  status: "UNPAID",
  creditAt: { not: null },
  ...(!can(role, "sale.viewAll") && { createdById: userId }),
});

// "Who owes me": one row per customer, biggest debt first.
const listDebtors = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "customer.view");
  const groups = await prisma.invoice.groupBy({
    by: ["customerId"],
    where: openCredit(shopId, role, userId),
    _sum: { totalKobo: true, paidKobo: true },
    _count: true,
    _min: { creditAt: true },
    _max: { remindedAt: true },
  });
  const customers = await prisma.customer.findMany({
    where: { id: { in: groups.map((g) => g.customerId).filter(Boolean) } },
    select: { id: true, name: true, phone: true },
  });
  const byId = new Map(customers.map((c) => [c.id, c]));
  const debtors = groups
    .map((g) => ({
      customer: byId.get(g.customerId) ?? { id: null, name: "Customer removed", phone: null },
      owedKobo: Number((g._sum.totalKobo ?? 0n) - (g._sum.paidKobo ?? 0n)),
      invoices: g._count,
      oldestAt: g._min.creditAt,
      lastRemindedAt: g._max.remindedAt,
    }))
    .sort((a, b) => b.owedKobo - a.owedKobo);
  return { debtors, totalOwedKobo: debtors.reduce((n, d) => n + d.owedKobo, 0) };
};

const loadCustomer = async (shopId, customerId) => {
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, shopId: true, name: true, phone: true } });
  if (!customer || customer.shopId !== shopId) throw new AppError(404, "Customer not found");
  return customer;
};

// One customer's open credit sales, oldest first, with what has been paid on each.
const getDebtor = async (shopId, customerId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "customer.view");
  const customer = await loadCustomer(shopId, customerId);
  const invoices = await prisma.invoice.findMany({
    where: { ...openCredit(shopId, role, userId), customerId },
    orderBy: { creditAt: "asc" },
    select: {
      id: true, number: true, invoiceRef: true, totalKobo: true, paidKobo: true, creditAt: true, dueAt: true, remindedAt: true, publicToken: true,
      _count: { select: { items: true } },
      payments: { orderBy: { receivedAt: "asc" }, select: { id: true, amountKobo: true, method: true, receivedAt: true } },
    },
  });
  const owedKobo = invoices.reduce((n, i) => n + Number(i.totalKobo - i.paidKobo), 0);
  const { shopId: _s, ...rest } = customer;
  return { customer: rest, owedKobo, invoices };
};

// The app opens WhatsApp itself; this just notes that a reminder went out, so nobody sends twice.
const markReminded = async (shopId, customerId, user) => {
  const { role } = await getShopAccess(shopId, user.id, "customer.view");
  const customer = await loadCustomer(shopId, customerId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.invoice.updateMany({ where: { ...openCredit(shopId, role, user.id), customerId }, data: { remindedAt: new Date() } });
    if (count === 0) throw new AppError(400, `${customer.name} doesn't owe anything`);
    const owed = await tx.invoice.aggregate({ where: { ...openCredit(shopId, role, user.id), customerId }, _sum: { totalKobo: true, paidKobo: true } });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "sale.reminded",
      entityType: "customer",
      entityId: customerId,
      summary: `Sent ${customer.name} a reminder to pay ${naira((owed._sum.totalKobo ?? 0n) - (owed._sum.paidKobo ?? 0n))}`,
    });
  });
};

module.exports = { listDebtors, getDebtor, markReminded };
