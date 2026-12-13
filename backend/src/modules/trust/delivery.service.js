const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { appUrl } = require("../../utils/appUrl");
const { loadInvoice, forRole, documentInclude } = require("../sales/invoice.service");
const { logActivity } = require("../activity/activity.service");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");

// Delivery tracking (item 39). The shop assigns a rider; the rider moves it along from a private
// link (no account): picked up → delivered. The buyer's order link shows where it is.
const STEPS = { ASSIGNED: 0, PICKED_UP: 1, DELIVERED: 2 };
const LINK_DAYS_AFTER = 3;
const ord = (invoice) => invoice.invoiceRef;
const riderLink = (token) => appUrl(`/r/${token}`);

const assignRider = async (shopId, invoiceId, user, { riderName, riderPhone }) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "order.manage");
  if (invoice.source !== "STOREFRONT" || invoice.fulfillment !== "DELIVERY") throw new AppError(400, "This order isn't for delivery");
  if (invoice.status === "CANCELLED") throw new AppError(400, "This order was cancelled");
  // Paying online: only once it's paid (or the first part of pay small small).
  if (invoice.payOnline && invoice.paidKobo === 0n) throw new AppError(400, "This order isn't paid yet");
  return prisma.$transaction(async (tx) => {
    const current = await tx.delivery.findUnique({ where: { invoiceId } });
    if (current?.status === "DELIVERED") throw new AppError(400, "This order was already delivered");
    // A new rider gets a new link; the old one stops working.
    const data = { riderName, riderPhone, riderToken: crypto.randomBytes(24).toString("base64url"), assignedAt: new Date() };
    const delivery = current
      ? await tx.delivery.update({ where: { id: current.id }, data: { ...data, status: current.status } })
      : await tx.delivery.create({ data: { shopId, invoiceId, ...data } });
    if (invoice.orderStatus === "NEW") await tx.invoice.updateMany({ where: { id: invoiceId, orderStatus: "NEW" }, data: { orderStatus: "CONFIRMED", orderStatusAt: new Date() } });
    await logActivity(tx, { shopId, actor: user, action: "order.rider", entityType: "invoice", entityId: invoiceId, summary: `${ord(invoice)}: ${current ? "rider changed to" : "rider"} ${riderName} (${riderPhone})` });
    await signal(tx, await shopRecipients(tx, shopId, "order.manage"), "sales", { shopId, invoiceId });
    const updated = await tx.invoice.findUnique({ where: { id: invoiceId }, include: documentInclude });
    return { invoice: forRole(updated, role), delivery: sellerView(delivery) };
  });
};

const sellerView = (d) =>
  d && { status: d.status, riderName: d.riderName, riderPhone: d.riderPhone, assignedAt: d.assignedAt, pickedUpAt: d.pickedUpAt, deliveredAt: d.deliveredAt, riderLink: riderLink(d.riderToken) };

const getDelivery = async (shopId, invoiceId, userId) => {
  await loadInvoice(shopId, invoiceId, userId, "order.manage");
  return sellerView(await prisma.delivery.findUnique({ where: { invoiceId } }));
};

// What the buyer's order page shows.
const buyerView = (d) => d && { status: d.status, riderName: d.riderName, riderPhone: d.status === "DELIVERED" ? null : d.riderPhone, assignedAt: d.assignedAt, pickedUpAt: d.pickedUpAt, deliveredAt: d.deliveredAt };

const loadByToken = async (token) => {
  const d = await prisma.delivery.findUnique({
    where: { riderToken: String(token) },
    include: {
      shop: { select: { name: true, phone: true, addressLine: true, landmark: true, area: true } },
      invoice: { select: { id: true, number: true, invoiceRef: true, status: true, customerName: true, customerPhone: true, deliveryAddress: true, deliveryZone: true, buyerNote: true, totalKobo: true, paidKobo: true, items: { select: { description: true, quantity: true } } } },
    },
  });
  if (!d || d.invoice.status === "CANCELLED") throw new AppError(404, "This link isn't active");
  if (d.deliveredAt && d.deliveredAt < new Date(Date.now() - LINK_DAYS_AFTER * 86_400_000)) throw new AppError(404, "This link isn't active");
  return d;
};

// The rider's page: where to pick up, where to take it, how much to collect.
const riderView = async (token) => {
  await limit(`rider:${String(token).slice(0, 12)}`, 300, 3_600_000, "Too many requests. Wait a little.");
  const d = await loadByToken(token);
  const due = d.invoice.totalKobo - d.invoice.paidKobo;
  return {
    status: d.status,
    order: ord(d.invoice),
    shop: d.shop,
    buyer: { name: d.invoice.customerName, phone: d.invoice.customerPhone, address: d.invoice.deliveryAddress, area: d.invoice.deliveryZone, note: d.invoice.buyerNote },
    items: d.invoice.items,
    collectKobo: due > 0n ? due : 0n,
    riderName: d.riderName,
  };
};

const riderUpdate = async (token, { status }) => {
  await limit(`riderset:${String(token).slice(0, 12)}`, 30, 3_600_000, "Too many updates. Wait a little.");
  const d = await loadByToken(token);
  if (STEPS[status] <= STEPS[d.status]) throw new AppError(409, `Already ${d.status === "DELIVERED" ? "delivered" : "picked up"}`);
  // Delivered straight from assigned is fine (the rider forgot to tap); pickedUpAt is set too.
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.delivery.updateMany({
      where: { id: d.id, status: d.status, riderToken: d.riderToken },
      data: { status, pickedUpAt: d.pickedUpAt ?? now, ...(status === "DELIVERED" && { deliveredAt: now }) },
    });
    if (!count) throw new AppError(409, "This delivery just changed. Refresh.");
    // The order follows: on the way when picked up, completed when delivered (forward only).
    const orderStatus = status === "PICKED_UP" ? "ON_THE_WAY" : "COMPLETED";
    const from = status === "PICKED_UP" ? ["NEW", "CONFIRMED"] : ["NEW", "CONFIRMED", "ON_THE_WAY"];
    await tx.invoice.updateMany({ where: { id: d.invoice.id, orderStatus: { in: from } }, data: { orderStatus, orderStatusAt: now } });
    await logActivity(tx, { shopId: d.shopId, actor: { id: null, name: d.riderName }, action: "order.delivery", entityType: "invoice", entityId: d.invoice.id, summary: `${ord(d.invoice)} ${status === "PICKED_UP" ? "picked up" : "delivered"} by ${d.riderName}` });
    const ids = await shopRecipients(tx, d.shopId, "order.manage");
    await signal(tx, ids, "sales", { shopId: d.shopId, invoiceId: d.invoice.id });
    if (status === "DELIVERED") {
      const due = d.invoice.totalKobo - d.invoice.paidKobo;
      await notify(tx, {
        userIds: ids,
        shopId: d.shopId,
        type: "order.delivered",
        title: `${ord(d.invoice)} delivered`,
        body: `${d.riderName} delivered to ${d.invoice.customerName}.${due > 0n ? " Mark it paid when you have the money." : ""}`,
        url: `/dashboard/sales/${d.invoice.id}`,
      });
    }
  });
  return riderView(token);
};

module.exports = { assignRider, getDelivery, buyerView, riderView, riderUpdate };
