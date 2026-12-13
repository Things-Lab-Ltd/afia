const { naira } = require("../../utils/money");
const { notify, signal, shopRecipients } = require("./notification.service");
const { preferencesFor } = require("./preferences");

const METHOD = { CASH: "cash", TRANSFER: "transfer", POS: "POS", OTHER: "other" };
const receiptLabel = (inv) => inv.receiptRef;
const personName = (u) => u?.name || u?.phone || "Someone";

// After a sale is paid, inside its transaction: alerts owners and managers who want it, and
// refreshes every open sales screen. The person who made the sale isn't alerted about their own.
const salePaid = async (tx, invoice, actor) => {
  const watchers = await shopRecipients(tx, invoice.shopId, "sale.viewAll");
  const others = watchers.filter((id) => id !== actor.id);
  const prefs = await preferencesFor(tx, invoice.shopId, others);
  const total = Number(invoice.totalKobo);
  const wanted = others.filter((id) => {
    const p = prefs.get(id);
    if (p.saleMode === "EVERY") return true;
    return p.saleMode === "OVER_AMOUNT" && p.saleMinKobo != null && total >= Number(p.saleMinKobo);
  });
  const items = invoice.items?.reduce((n, i) => n + i.quantity, 0) ?? 0;
  await notify(tx, {
    userIds: wanted,
    shopId: invoice.shopId,
    type: "sale.paid",
    title: `${naira(total)} sale · ${personName(actor)}`,
    body: [receiptLabel(invoice), items && `${items} item${items === 1 ? "" : "s"}`, METHOD[invoice.paymentMethod], invoice.customerName]
      .filter(Boolean)
      .join(" · "),
    url: `/dashboard/sales/${invoice.id}`,
    data: { invoiceId: invoice.id, totalKobo: total },
  });
  await signal(tx, [...watchers, actor.id], "sales", { shopId: invoice.shopId, invoiceId: invoice.id });
};

// Cancelling a paid sale moves money and stock, so everyone watching sales hears about it,
// whatever their sale setting, unless they turned alerts off.
const saleCancelled = async (tx, invoice, actor, wasPaid) => {
  const watchers = await shopRecipients(tx, invoice.shopId, "sale.viewAll");
  if (wasPaid) {
    const others = watchers.filter((id) => id !== actor.id);
    const prefs = await preferencesFor(tx, invoice.shopId, others);
    await notify(tx, {
      userIds: others.filter((id) => prefs.get(id).saleMode !== "OFF"),
      shopId: invoice.shopId,
      type: "sale.cancelled",
      title: `Sale cancelled · ${naira(invoice.totalKobo)}`,
      body: `${receiptLabel(invoice)} cancelled by ${personName(actor)}. Stock returned.`,
      url: `/dashboard/sales/${invoice.id}`,
      data: { invoiceId: invoice.id },
    });
  }
  await signal(tx, [...watchers, actor.id, invoice.createdById], "sales", { shopId: invoice.shopId, invoiceId: invoice.id });
};

// New unpaid invoices: no alert, but open sales lists refresh.
const invoiceCreated = async (tx, invoice, actor) => {
  const watchers = await shopRecipients(tx, invoice.shopId, "sale.viewAll");
  await signal(tx, [...watchers, actor.id], "sales", { shopId: invoice.shopId, invoiceId: invoice.id });
};

module.exports = { salePaid, saleCancelled, invoiceCreated };
