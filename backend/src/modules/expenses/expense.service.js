const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");

const CATEGORIES = ["STOCK_TRANSPORT", "RENT", "STAFF_PAY", "POWER", "LEVY", "PHONE_DATA", "SHOP_SUPPLIES", "FOOD", "OTHER"];
const LABEL = {
  STOCK_TRANSPORT: "Transport",
  RENT: "Rent",
  STAFF_PAY: "Staff pay",
  POWER: "Light & fuel",
  LEVY: "Levies & tax",
  PHONE_DATA: "Airtime & data",
  SHOP_SUPPLIES: "Shop supplies",
  FOOD: "Food",
  OTHER: "Other",
};
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const createExpenseSchema = z.object({
  category: z.enum(CATEGORIES),
  amountKobo: z.number().int().min(1, "Enter the amount").max(MAX_PRICE_KOBO),
  method: z.enum(["CASH", "TRANSFER", "POS", "OTHER"]),
  note: z.string().trim().max(200).optional(),
  // The day it was spent (Enugu time). Defaults to now.
  date: ymd.optional(),
});

const listExpensesSchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  category: z.enum(CATEGORIES).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const personSelect = { select: { id: true, name: true, phone: true } };

// Staff can backdate a few days (forgot to record yesterday's okada); owners and managers a year.
const spentAtFor = (date, role) => {
  if (!date) return new Date();
  const start = watDateStart(date);
  if (Number.isNaN(start.getTime())) throw new AppError(400, "That isn't a real date");
  const today = watDateStart(watDate());
  if (start > today) throw new AppError(400, "That date is in the future");
  const maxDays = can(role, "expense.manage") ? 366 : 3;
  if (today.getTime() - start.getTime() > maxDays * DAY_MS) throw new AppError(400, `You can only record expenses from the last ${maxDays} days`);
  // Midday of that day, so it lands on the right Enugu date in every report.
  return date === watDate() ? new Date() : new Date(start.getTime() + DAY_MS / 2);
};

const createExpense = async (shopId, user, data) => {
  const { role } = await getShopAccess(shopId, user.id, "expense.record");
  const spentAt = spentAtFor(data.date, role);
  return prisma.$transaction(async (tx) => {
    const expense = await tx.expense.create({
      data: { shopId, category: data.category, amountKobo: data.amountKobo, method: data.method, note: data.note || null, spentAt, createdById: user.id },
      include: { createdBy: personSelect },
    });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "expense.recorded",
      entityType: "expense",
      entityId: expense.id,
      summary: `Spent ${naira(data.amountKobo)} on ${LABEL[data.category].toLowerCase()} (${data.method.toLowerCase()})${data.note ? ` · ${data.note}` : ""}`,
      data: { amountKobo: data.amountKobo, category: data.category, method: data.method },
    });
    return expense;
  });
};

const range = (from, to) => {
  const start = from ? watDateStart(from) : null;
  const end = to ? new Date(watDateStart(to).getTime() + DAY_MS) : null;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) throw new AppError(400, "That isn't a real date");
  return start || end ? { spentAt: { ...(start && { gte: start }), ...(end && { lt: end }) } } : {};
};

const listExpenses = async (shopId, userId, { from, to, category, cursor, limit }) => {
  const { role } = await getShopAccess(shopId, userId, "expense.record");
  const where = {
    shopId,
    ...(!can(role, "expense.manage") && { createdById: userId }),
    ...(category && { category }),
    ...range(from, to),
  };
  const [rows, total] = await Promise.all([
    prisma.expense.findMany({
      where,
      orderBy: [{ spentAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: { createdBy: personSelect },
    }),
    cursor ? null : prisma.expense.aggregate({ where, _sum: { amountKobo: true } }),
  ]);
  const hasMore = rows.length > limit;
  return {
    expenses: rows.slice(0, limit),
    nextCursor: hasMore ? rows[limit - 1].id : null,
    ...(total && { totalKobo: Number(total._sum.amountKobo ?? 0) }),
  };
};

// Owners and managers remove any expense; staff only their own, on the day they recorded it.
const deleteExpense = async (shopId, expenseId, user) => {
  const { role } = await getShopAccess(shopId, user.id, "expense.record");
  const expense = await prisma.expense.findUnique({ where: { id: expenseId } });
  if (!expense || expense.shopId !== shopId) throw new AppError(404, "Expense not found");
  if (!can(role, "expense.manage")) {
    if (expense.createdById !== user.id) throw new AppError(404, "Expense not found");
    if (watDate(expense.createdAt) !== watDate()) throw new AppError(403, "Ask the owner to remove an older expense");
  }
  await prisma.$transaction(async (tx) => {
    await tx.expense.delete({ where: { id: expenseId } });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "expense.removed",
      entityType: "expense",
      entityId: expenseId,
      summary: `Removed expense: ${naira(expense.amountKobo)} on ${LABEL[expense.category].toLowerCase()}`,
    });
  });
};

module.exports = { CATEGORIES, LABEL, createExpenseSchema, listExpensesSchema, createExpense, listExpenses, deleteExpense, range };
