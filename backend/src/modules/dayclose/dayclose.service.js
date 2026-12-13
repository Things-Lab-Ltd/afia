const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");

// Days back a count can still be entered for (someone forgot to close up).
const MAX_DAYS_BACK = 7;

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const kobo = z.number().int().min(0).max(MAX_PRICE_KOBO);

const closeSchema = z.object({
  date: ymd.optional(),
  openingCashKobo: kobo.default(0),
  countedCashKobo: kobo,
  note: z.string().trim().max(300).optional(),
});
const dateQuerySchema = z.object({ date: ymd.optional() });
const historySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(60).default(30),
});

// Checks the day is a real date, not in the future, and recent enough.
const resolveDay = (date) => {
  const today = watDate();
  const day = date ?? today;
  const start = watDateStart(day);
  if (Number.isNaN(start.getTime()) || watDate(start) !== day) throw new AppError(400, "That isn't a real date");
  if (day > today) throw new AppError(400, "You can't close a day that hasn't happened yet");
  if (watDateStart(today).getTime() - start.getTime() > MAX_DAYS_BACK * DAY_MS) {
    throw new AppError(400, `You can close up to ${MAX_DAYS_BACK} days back`);
  }
  return { day, start, end: new Date(start.getTime() + DAY_MS) };
};

// What the day's sales say the drawer and accounts should show.
// Refunds: cash sales from an earlier day cancelled on this day (the cash went back out today).
// A sale paid and cancelled on the same day nets to nothing, so it's left out entirely.
const expectedFor = async (db, shopId, start, end) => {
  // Money in is every payment received today (full sales and part payments on credit), whatever
  // happened to the sale later. Money out is the cash taken on sales cancelled today.
  const byMethod = await db.invoicePayment.groupBy({
    by: ["method"],
    where: { shopId, receivedAt: { gte: start, lt: end } },
    _sum: { amountKobo: true },
  });
  const refunds = await db.invoicePayment.aggregate({
    where: { shopId, method: "CASH", invoice: { status: "CANCELLED", cancelledAt: { gte: start, lt: end } } },
    _sum: { amountKobo: true },
  });
  // Cash spent from the drawer today (transport, food...).
  const cashExpenses = await db.expense.aggregate({ where: { shopId, method: "CASH", spentAt: { gte: start, lt: end } }, _sum: { amountKobo: true } });
  // Cash paid to suppliers from the drawer today.
  const cashSuppliers = await db.supplierPayment.aggregate({ where: { shopId, method: "CASH", paidAt: { gte: start, lt: end } }, _sum: { amountKobo: true } });
  const salesCount = await db.invoice.count({ where: { shopId, status: "PAID", paidAt: { gte: start, lt: end } } });
  const unconfirmedTransfers = await db.invoice.count({
    where: { shopId, status: "PAID", paymentMethod: "TRANSFER", paidAt: { gte: start, lt: end }, transferConfirmedAt: null },
  });
  const sum = (method) => Number(byMethod.find((r) => r.method === method)?._sum.amountKobo ?? 0);
  return {
    cashSalesKobo: sum("CASH"),
    cashRefundsKobo: Number(refunds._sum.amountKobo ?? 0),
    cashExpensesKobo: Number(cashExpenses._sum.amountKobo ?? 0),
    cashSuppliersKobo: Number(cashSuppliers._sum.amountKobo ?? 0),
    transferKobo: sum("TRANSFER"),
    posKobo: sum("POS"),
    otherKobo: sum("OTHER"),
    salesCount,
    unconfirmedTransfers,
  };
};

// Staff count blind: they never see the expected cash or the difference.
const forRole = (close, role) => {
  if (!close || can(role, "reports.view")) return close;
  const { countedCashKobo, openingCashKobo, businessDate, closedByName, createdAt, updatedAt, note, id } = close;
  return { id, businessDate, closedByName, countedCashKobo, openingCashKobo, note, createdAt, updatedAt };
};

const getDay = async (shopId, userId, { date }) => {
  const { role } = await getShopAccess(shopId, userId, "day.close");
  const { day, start, end } = resolveDay(date);
  const close = await prisma.dayClose.findUnique({ where: { shopId_businessDate: { shopId, businessDate: start } } });
  const seesMoney = can(role, "reports.view");
  return {
    date: day,
    close: forRole(close, role),
    // Live figures so far, for owners and managers.
    expected: seesMoney ? await expectedFor(prisma, shopId, start, end) : null,
    canRecount: seesMoney,
  };
};

const describe = (diff) => (diff === 0 ? "balanced" : diff < 0 ? `${naira(-diff)} short` : `${naira(diff)} over`);

const closeDay = async (shopId, user, { date, openingCashKobo, countedCashKobo, note }) => {
  const { role } = await getShopAccess(shopId, user.id, "day.close");
  const { day, start, end } = resolveDay(date);

  const saved = await prisma.$transaction(async (tx) => {
    // Lock this shop's row so two people closing at once are handled one after the other.
    await tx.$queryRaw`SELECT id FROM "Shop" WHERE id = ${shopId} FOR UPDATE`;
    const existing = await tx.dayClose.findUnique({ where: { shopId_businessDate: { shopId, businessDate: start } } });
    if (existing && !can(role, "reports.view")) {
      throw new AppError(409, `${existing.closedByName} already closed this day. Ask the owner if it needs a recount.`);
    }

    const e = await expectedFor(tx, shopId, start, end);
    const expectedCashKobo = openingCashKobo + e.cashSalesKobo - e.cashRefundsKobo - e.cashExpensesKobo - e.cashSuppliersKobo;
    const differenceKobo = countedCashKobo - expectedCashKobo;
    const data = {
      closedById: user.id,
      closedByName: user.name || user.phone,
      openingCashKobo,
      countedCashKobo,
      expectedCashKobo,
      differenceKobo,
      ...e,
      note: note || null,
    };
    const close = existing
      ? await tx.dayClose.update({ where: { id: existing.id }, data })
      : await tx.dayClose.create({ data: { shopId, businessDate: start, ...data } });

    const label = `${day}: counted ${naira(countedCashKobo)}, ${describe(differenceKobo)}`;
    await logActivity(tx, {
      shopId,
      actor: user,
      action: existing ? "day.recounted" : "day.closed",
      entityType: "day",
      entityId: close.id,
      summary: existing
        ? `Recounted ${label} (was ${naira(existing.countedCashKobo)}, ${describe(Number(existing.differenceKobo))})`
        : `Closed ${label}`,
      data: { countedCashKobo, expectedCashKobo, differenceKobo },
    });
    // Owners and managers always hear about a close; a shortfall is the thing they most need to know.
    await notify(tx, {
      userIds: await shopRecipients(tx, shopId, "reports.view", { exclude: [user.id] }),
      shopId,
      type: "day.closed",
      title: `Close of day · ${describe(differenceKobo)}`,
      body: `${user.name || user.phone} counted ${naira(countedCashKobo)} cash for ${day}. Sales ${naira(
        e.cashSalesKobo + e.transferKobo + e.posKobo + e.otherKobo
      )}.${e.unconfirmedTransfers ? ` ${e.unconfirmedTransfers} transfer(s) not confirmed.` : ""}`,
      url: `/dashboard/close?date=${day}`,
    });
    return close;
  });
  return forRole(saved, role);
};

const listCloses = async (shopId, userId, { cursor, limit }) => {
  await getShopAccess(shopId, userId, "reports.view");
  const rows = await prisma.dayClose.findMany({
    where: { shopId },
    orderBy: [{ businessDate: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const hasMore = rows.length > limit;
  return { closes: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null };
};

module.exports = { closeSchema, dateQuerySchema, historySchema, getDay, closeDay, listCloses, expectedFor };
