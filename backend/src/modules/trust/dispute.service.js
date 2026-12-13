const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");
const { sendRefund } = require("../payments/checkout.service");
const { ownsOrder } = require("../buyers/ownership");

// A problem with a purchase. The buyer opens it, the shop answers or puts it right; either can ask
// Afia to decide. Money paid online is refunded through Paystack; other refunds are the shop's to make.
const DISPUTE_DAYS = 30;
const DAY_MS = 86_400_000;
const REASON_TEXT = {
  NOT_RECEIVED: "didn't receive the order",
  NOT_AS_DESCRIBED: "says it isn't as described",
  DAMAGED: "says it arrived damaged",
  WRONG_ITEM: "got the wrong item",
  OTHER: "has a problem with the order",
};
const OUTCOME_TEXT = { REFUND: "Full refund", PARTIAL_REFUND: "Part refund", REPLACEMENT: "Replacement", REJECTED: "No refund", WITHDRAWN: "Withdrawn by the buyer" };
const ord = (invoice) => invoice.invoiceRef;

const disputeInclude = {
  messages: { orderBy: { createdAt: "asc" }, select: { id: true, role: true, body: true, createdAt: true } },
  invoice: {
    select: { number: true, invoiceRef: true, receiptNumber: true, receiptRef: true, totalKobo: true, paidKobo: true, paidAt: true, payOnline: true, publicToken: true, customerName: true, customerPhone: true, items: { select: { description: true, quantity: true, lineTotalKobo: true } } },
  },
  shop: { select: { id: true, name: true, slug: true, phone: true, whatsapp: true } },
  refunds: { select: { amountKobo: true, status: true, createdAt: true } },
};

// What each side sees. The buyer doesn't see the shop's internal ids; the shop sees the buyer's phone.
const view = (d, side) => ({
  id: d.id,
  reason: d.reason,
  status: d.status,
  outcome: d.outcome,
  refundKobo: d.refundKobo,
  createdAt: d.createdAt,
  escalatedAt: d.escalatedAt,
  resolvedAt: d.resolvedAt,
  messages: d.messages,
  refunds: d.refunds,
  shop: { name: d.shop.name, slug: d.shop.slug, phone: d.shop.phone, whatsapp: d.shop.whatsapp },
  order: {
    number: ord(d.invoice),
    totalKobo: d.invoice.totalKobo,
    paidKobo: d.invoice.paidKobo,
    paidAt: d.invoice.paidAt,
    paidOnline: d.invoice.payOnline,
    items: d.invoice.items,
    ...(side !== "BUYER" && { customerName: d.invoice.customerName, customerPhone: d.invoice.customerPhone, publicToken: d.invoice.publicToken }),
  },
});

const adminIds = async (tx) => (await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 50 })).map((u) => u.id);

const tellBuyer = (tx, d, title, body) =>
  notify(tx, { userIds: [d.userId], type: "dispute.update", title, body, url: `/account/disputes/${d.id}` });
const tellShop = async (tx, d, title, body) => {
  const ids = await shopRecipients(tx, d.shopId, "order.manage");
  await notify(tx, { userIds: ids, shopId: d.shopId, type: "order.dispute", title, body, url: `/dashboard/disputes/${d.id}` });
  await signal(tx, ids, "disputes", { shopId: d.shopId, disputeId: d.id });
};

// ---------- Buyer ----------

const openDispute = async (user, { token, reason, message }) => {
  await limit(`dispute:${user.id}`, 5, DAY_MS, "You've opened several problems today. Try again tomorrow.");
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findUnique({ where: { publicToken: String(token) }, select: { id: true, shopId: true, number: true, invoiceRef: true, status: true, paidKobo: true, paidAt: true, createdAt: true, customerPhone: true, dispute: { select: { id: true } } } });
    if (!ownsOrder(invoice, user)) throw new AppError(404, "Order not found");
    if (invoice.dispute) throw new AppError(409, "There's already a problem open for this order");
    if (invoice.paidKobo <= 0n) throw new AppError(400, "Nothing has been paid for this order. Contact the shop.");
    const since = invoice.paidAt ?? invoice.createdAt;
    if (since < new Date(Date.now() - DISPUTE_DAYS * DAY_MS)) throw new AppError(400, `Problems can be raised within ${DISPUTE_DAYS} days`);
    const d = await tx.dispute.create({
      data: { shopId: invoice.shopId, invoiceId: invoice.id, userId: user.id, reason, messages: { create: { authorId: user.id, role: "BUYER", body: message } } },
      include: disputeInclude,
    });
    await logActivity(tx, { shopId: invoice.shopId, actor: user, action: "dispute.opened", entityType: "dispute", entityId: d.id, summary: `${user.name ?? "A buyer"} ${REASON_TEXT[reason]} (${ord(invoice)})` });
    await tellShop(tx, { ...d, userId: user.id }, `Problem with ${ord(invoice)}`, `${user.name ?? "The buyer"} ${REASON_TEXT[reason]}. Reply within 3 days.`);
    return view(d, "BUYER");
  });
};

const myDisputes = async (user) => {
  const rows = await prisma.dispute.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 50, include: disputeInclude });
  return rows.map((d) => view(d, "BUYER"));
};

const loadFor = async (where) => {
  const d = await prisma.dispute.findFirst({ where, include: disputeInclude });
  if (!d) throw new AppError(404, "Not found");
  return d;
};

const getMine = async (user, id) => view(await loadFor({ id, userId: user.id }), "BUYER");

// Adds a message and moves the status, from whoever is speaking.
const addMessage = async (d, side, author, body) =>
  prisma.$transaction(async (tx) => {
    if (d.status === "RESOLVED") throw new AppError(400, "This problem is closed");
    await tx.disputeMessage.create({ data: { disputeId: d.id, authorId: author.id, role: side, body } });
    const status = side === "SELLER" && d.status === "OPEN" ? "SELLER_REPLIED" : d.status;
    await tx.dispute.update({ where: { id: d.id }, data: { status } });
    if (side !== "BUYER") await tellBuyer(tx, d, side === "ADMIN" ? "Afia replied about your order" : `${d.shop.name} replied`, body.slice(0, 140));
    if (side !== "SELLER") await tellShop(tx, d, side === "ADMIN" ? `Afia: ${ord(d.invoice)}` : `The buyer replied (${ord(d.invoice)})`, body.slice(0, 140));
    return tx.dispute.findUnique({ where: { id: d.id }, include: disputeInclude });
  });

const buyerMessage = async (user, id, body) => {
  await limit(`disputemsg:${user.id}`, 60, DAY_MS, "Too many messages today.");
  return view(await addMessage(await loadFor({ id, userId: user.id }), "BUYER", user, body), "BUYER");
};

// Either side asks Afia to decide. The buyer can do it once the shop replied or after 3 days.
const escalate = async (d, side, actor) => {
  if (d.status === "RESOLVED" || d.status === "ESCALATED") throw new AppError(400, d.status === "RESOLVED" ? "This problem is closed" : "Afia is already looking at this");
  if (side === "BUYER" && d.status === "OPEN" && d.createdAt > new Date(Date.now() - 3 * DAY_MS)) throw new AppError(400, "Give the shop 3 days to reply first");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.dispute.updateMany({ where: { id: d.id, status: d.status }, data: { status: "ESCALATED", escalatedAt: new Date() } });
    if (!count) throw new AppError(409, "This problem just changed. Refresh.");
    await tx.disputeMessage.create({ data: { disputeId: d.id, authorId: actor.id, role: side, body: `${side === "BUYER" ? "The buyer" : "The shop"} asked Afia to decide.` } });
    await notify(tx, { userIds: await adminIds(tx), type: "admin.dispute", title: `Dispute to decide: ${d.shop.name}`, body: `${ord(d.invoice)} · ${naira(d.invoice.paidKobo)} paid`, url: `/admin/trust/disputes/${d.id}` });
    if (side === "BUYER") await tellShop(tx, d, `Afia will decide ${ord(d.invoice)}`, "The buyer asked Afia to look at this problem.");
    else await tellBuyer(tx, d, "Afia will look at your problem", `${d.shop.name} asked Afia to decide.`);
    return tx.dispute.findUnique({ where: { id: d.id }, include: disputeInclude });
  });
};

const buyerEscalate = async (user, id) => view(await escalate(await loadFor({ id, userId: user.id }), "BUYER", user), "BUYER");

// Closes it with an outcome. Refunds of money paid online go back through Paystack.
const resolve = async (d, side, actor, { outcome, refundKobo, note }) => {
  if (d.status === "RESOLVED") throw new AppError(400, "This problem is already closed");
  const paid = d.invoice.paidKobo;
  let refund = 0n;
  if (outcome === "REFUND") refund = paid;
  if (outcome === "PARTIAL_REFUND") {
    if (!refundKobo) throw new AppError(400, "Enter how much to refund");
    refund = BigInt(refundKobo);
    if (refund >= paid) throw new AppError(400, `A part refund is less than the ${naira(paid)} paid. Choose full refund.`);
  }
  const refundIds = [];
  const result = await prisma.$transaction(async (tx) => {
    const { count } = await tx.dispute.updateMany({
      where: { id: d.id, status: { not: "RESOLVED" } },
      data: { status: "RESOLVED", outcome, refundKobo: refund > 0n ? refund : null, resolvedAt: new Date(), resolvedById: actor.id },
    });
    if (!count) throw new AppError(409, "This problem was just closed");
    if (refund > 0n && d.invoice.payOnline) {
      // Spread over the online payments for this order, newest first, never more than each was.
      const attempts = await tx.paymentAttempt.findMany({ where: { invoiceId: d.invoiceId, status: "SUCCESS" }, orderBy: { paidAt: "desc" } });
      const already = await tx.refund.groupBy({ by: ["reference"], where: { invoiceId: d.invoiceId, status: { not: "FAILED" } }, _sum: { amountKobo: true } });
      const used = new Map(already.map((r) => [r.reference, r._sum.amountKobo ?? 0n]));
      let left = refund;
      for (const a of attempts) {
        if (left <= 0n) break;
        const room = a.amountKobo - (used.get(a.reference) ?? 0n);
        const take = room < left ? room : left;
        if (take <= 0n) continue;
        const r = await tx.refund.create({ data: { shopId: d.shopId, invoiceId: d.invoiceId, disputeId: d.id, amountKobo: take, reference: a.reference, createdById: actor.id } });
        refundIds.push(r.id);
        left -= take;
      }
      if (left > 0n) throw new AppError(400, "That's more than is left to refund online");
    }
    const how = refund > 0n ? (d.invoice.payOnline ? ` · ${naira(refund)} refunded to the buyer's card/account` : ` · the shop refunds ${naira(refund)} directly`) : "";
    const text = `${OUTCOME_TEXT[outcome]}${how}${note ? ` · ${note}` : ""}`;
    await tx.disputeMessage.create({ data: { disputeId: d.id, authorId: actor.id, role: side, body: `Closed: ${text}`.slice(0, 2000) } });
    await logActivity(tx, { shopId: d.shopId, actor, action: "dispute.resolved", entityType: "dispute", entityId: d.id, summary: `${ord(d.invoice)} problem closed by ${side === "ADMIN" ? "Afia" : side === "SELLER" ? actor.name ?? "the shop" : "the buyer"}: ${text}`.slice(0, 300) });
    if (side !== "BUYER") await tellBuyer(tx, d, `Your problem with ${d.shop.name} is closed`, text.slice(0, 140));
    if (side !== "SELLER") await tellShop(tx, d, `${ord(d.invoice)} problem closed`, text.slice(0, 140));
    return tx.dispute.findUnique({ where: { id: d.id }, include: disputeInclude });
  });
  for (const id of refundIds) await sendRefund(id);
  return refundIds.length ? prisma.dispute.findUnique({ where: { id: d.id }, include: disputeInclude }) : result;
};

const withdraw = async (user, id) => view(await resolve(await loadFor({ id, userId: user.id }), "BUYER", user, { outcome: "WITHDRAWN" }), "BUYER");

// ---------- Shop ----------

const shopDisputes = async (shopId, userId, { open }) => {
  await getShopAccess(shopId, userId, "order.manage");
  const rows = await prisma.dispute.findMany({ where: { shopId, ...(open && { status: { not: "RESOLVED" } }) }, orderBy: { updatedAt: "desc" }, take: 100, include: disputeInclude });
  return rows.map((d) => view(d, "SELLER"));
};
const shopDispute = async (shopId, userId, id) => {
  await getShopAccess(shopId, userId, "order.manage");
  return view(await loadFor({ id, shopId }), "SELLER");
};
const shopMessage = async (shopId, user, id, body) => {
  await getShopAccess(shopId, user.id, "order.manage");
  return view(await addMessage(await loadFor({ id, shopId }), "SELLER", user, body), "SELLER");
};
const shopEscalate = async (shopId, user, id) => {
  await getShopAccess(shopId, user.id, "order.manage");
  return view(await escalate(await loadFor({ id, shopId }), "SELLER", user), "SELLER");
};
// The shop can put it right (refund or replace) but can't refuse: only Afia decides "no refund".
const shopResolve = async (shopId, user, id, input) => {
  await getShopAccess(shopId, user.id, "sale.cancel");
  if (!["REFUND", "PARTIAL_REFUND", "REPLACEMENT"].includes(input.outcome)) throw new AppError(400, "Only Afia can close a problem without putting it right. Ask Afia to decide.");
  return view(await resolve(await loadFor({ id, shopId }), "SELLER", user, input), "SELLER");
};

// ---------- Afia ----------

const adminList = async ({ status }) => {
  const rows = await prisma.dispute.findMany({ where: { status: status ?? "ESCALATED" }, orderBy: { updatedAt: "asc" }, take: 100, include: disputeInclude });
  return rows.map((d) => view(d, "ADMIN"));
};
const adminGet = async (id) => view(await loadFor({ id }), "ADMIN");
const adminMessage = async (admin, id, body) => view(await addMessage(await loadFor({ id }), "ADMIN", admin, body), "ADMIN");
const adminResolve = async (admin, id, input) => {
  if (input.outcome === "WITHDRAWN") throw new AppError(400, "Only the buyer can withdraw");
  return view(await resolve(await loadFor({ id }), "ADMIN", admin, input), "ADMIN");
};

module.exports = {
  openDispute, myDisputes, getMine, buyerMessage, buyerEscalate, withdraw,
  shopDisputes, shopDispute, shopMessage, shopEscalate, shopResolve,
  adminList, adminGet, adminMessage, adminResolve,
};
