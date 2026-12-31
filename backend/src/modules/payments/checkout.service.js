const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { appUrl } = require("../../utils/appUrl");
const { limit } = require("../../utils/rateLimit");
const { logActivity } = require("../activity/activity.service");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");
const { lockInvoice, markPaidInTx, addPaymentInTx } = require("../sales/invoice.service");
const { gateway, feeBps, payoutReady, isTest, testGateway } = require("./gateway");
const { releaseHoldsInTx, extendHoldsInTx } = require("./holds");

// Online payments for storefront orders: start, settle (from the webhook, the buyer's return page or
// the worker, whichever comes first, exactly once), and clean up abandoned checkouts.

// Who did it, in records: nobody signed in, the payment provider told us.
const SYSTEM = { id: null, name: "Online payment" };
const PAY_WINDOW_MS = 30 * 60 * 1000;
const MIN_INSTALMENT_KOBO = 100_000; // ₦1,000, or whatever is left if less
const orderLabel = (invoice) => invoice.invoiceRef;

const canTakeOnline = (shop) => shop.cardPayments && shop.kycStatus === "VERIFIED" && payoutReady(shop.payout);

// Asks the provider how a payment went (by our reference, or its own checkout id).
const check = (att) => gateway().verify({ reference: att.reference, providerRef: att.providerRef ?? null });

// Providers want an email. The buyer's own when they gave one at checkout (the receipt goes there);
// otherwise a label made from their phone, which nobody reads.
const payEmail = (invoice) =>
  invoice.customerEmail || `${String(invoice.customerPhone ?? "buyer").replace(/\D/g, "") || "buyer"}@${process.env.PAY_EMAIL_DOMAIN || "buyers.afia.ng"}`;

const startPayment = async (invoice, amountKobo, payoutCode) => {
  const g = gateway();
  if (!g) throw new AppError(503, "Online payments aren't available right now");
  const reference = `afia_${crypto.randomBytes(12).toString("hex")}`;
  const attempt = await prisma.paymentAttempt.create({
    data: { shopId: invoice.shopId, invoiceId: invoice.id, reference, amountKobo, provider: g.name },
  });
  try {
    const started = await g.initialize({
      reference,
      amountKobo,
      email: payEmail(invoice),
      name: invoice.customerName,
      payoutCode,
      feeKobo: Math.floor((amountKobo * feeBps()) / 10_000),
      // Paystack adds ?reference= to this, Bachs ?checkout_id=. Giving up comes back with ours.
      returnUrl: appUrl("/pay/return"),
      cancelUrl: appUrl(`/pay/return?reference=${reference}`),
      metadata: { invoiceId: invoice.id, order: orderLabel(invoice) },
    });
    const { authorizationUrl } = started;
    await prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: { authorizationUrl, providerRef: started.providerRef ?? null, sellerShareKobo: started.sellerShareKobo != null ? BigInt(started.sellerShareKobo) : null },
    });
    require("../telemetry/telemetry.service").track("payment.started", { shopId: invoice.shopId, props: { provider: g.name, amountKobo } });
    return { reference, authorizationUrl, amountKobo };
  } catch (err) {
    await prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "FAILED", failureReason: "Couldn't start" } });
    throw err;
  }
};

// Right after the order is created. If the payment can't even start, the order is undone.
const startOrderPayment = async (invoice, amountKobo, shop) => {
  try {
    return await startPayment(invoice, amountKobo, shop.payout.subaccountCode);
  } catch (err) {
    await abandonOrder(invoice.id);
    throw err;
  }
};

// The same checkout sent again (double tap, retry): the payment already started, or a fresh one.
const resumePayment = async (invoice) => {
  if (invoice.status !== "UNPAID") return null;
  const last = await prisma.paymentAttempt.findFirst({ where: { invoiceId: invoice.id }, orderBy: { createdAt: "desc" } });
  if (last?.status === "PENDING" && last.authorizationUrl && last.createdAt > new Date(Date.now() - 25 * 60_000)) {
    return { reference: last.reference, authorizationUrl: last.authorizationUrl, amountKobo: last.amountKobo };
  }
  return null;
};

// Undo a checkout nobody paid for: cancel it, free the stock, give back the code and offer.
const abandonOrder = (invoiceId) =>
  prisma.$transaction(async (tx) => {
    const row = await lockInvoice(tx, invoiceId);
    if (!row || row.status !== "UNPAID" || row.paidKobo > 0n) return false;
    const inv = await tx.invoice.update({
      where: { id: invoiceId },
      data: { status: "CANCELLED", cancelledAt: new Date() },
      select: { shopId: true, discountCode: true, offerId: true, number: true, invoiceRef: true },
    });
    await releaseHoldsInTx(tx, invoiceId);
    await tx.paymentAttempt.updateMany({ where: { invoiceId, status: "PENDING" }, data: { status: "ABANDONED" } });
    if (inv.discountCode) {
      await tx.discountCode.updateMany({ where: { shopId: inv.shopId, code: inv.discountCode, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    }
    if (inv.offerId) {
      await tx.offer.updateMany({ where: { id: inv.offerId, status: "USED" }, data: { status: "ACCEPTED" } });
      await tx.invoice.update({ where: { id: invoiceId }, data: { offerId: null } });
    }
    return true;
  });

// Stock items the paid order needs more of than the shop has (told to the seller, never blocks).
const shortagesInTx = async (tx, items) => {
  const out = [];
  for (const i of items) {
    if (!i.productId) continue;
    const row = i.variantId
      ? await tx.productVariant.findUnique({ where: { id: i.variantId }, select: { quantity: true } })
      : await tx.product.findUnique({ where: { id: i.productId }, select: { quantity: true } });
    if (row && row.quantity < i.quantity) out.push(`${i.description} (${row.quantity} of ${i.quantity})`);
  }
  return out;
};

// Records a confirmed payment, once. `verified` comes from the provider, never from the buyer.
const settle = async (reference, verified) => {
  const refunds = [];
  // What happened, for the admin dashboard; recorded once the transaction has committed.
  let outcome = null;
  // The buyer's "payment received" email, sent once the payment is saved.
  let buyerMail = null;
  await prisma.$transaction(
    async (tx) => {
      const [att] = await tx.$queryRaw`
        SELECT "id", "invoiceId", "amountKobo", "status"::text AS status FROM "PaymentAttempt" WHERE "reference" = ${reference} FOR UPDATE`;
      if (!att || att.status === "SUCCESS") return;
      const amount = BigInt(att.amountKobo);
      if (verified.status !== "SUCCESS") {
        if (verified.status === "FAILED" || verified.status === "ABANDONED") {
          await tx.paymentAttempt.update({ where: { id: att.id }, data: { status: verified.status } });
          outcome = { name: verified.status === "FAILED" ? "payment.failed" : "payment.abandoned", invoiceId: att.invoiceId, props: { amountKobo: Number(amount) } };
        }
        return;
      }
      if (BigInt(verified.amountKobo) !== amount) {
        console.error(`payment ${reference}: paid ${verified.amountKobo}, expected ${amount}`);
        await tx.paymentAttempt.update({ where: { id: att.id }, data: { status: "FAILED", failureReason: `Amount paid (${verified.amountKobo}) didn't match` } });
        outcome = { name: "payment.failed", invoiceId: att.invoiceId, props: { amountKobo: Number(amount), reason: "amount_mismatch" } };
        return;
      }
      await tx.paymentAttempt.update({ where: { id: att.id }, data: { status: "SUCCESS", channel: verified.channel ?? null, paidAt: verified.paidAt ?? new Date(), chargeId: verified.chargeId ?? null } });

      const row = await lockInvoice(tx, att.invoiceId);
      const invoice = await tx.invoice.findUnique({ where: { id: att.invoiceId }, include: { items: true } });
      outcome = { name: "payment.succeeded", shopId: invoice.shopId, props: { amountKobo: Number(amount), channel: verified.channel ?? null, late: row.status !== "UNPAID" } };
      // Paid for an order that had already expired (or was paid another way): send the money back.
      if (row.status !== "UNPAID" || row.paidKobo + amount > row.totalKobo) {
        const refund = await tx.refund.create({ data: { shopId: invoice.shopId, invoiceId: invoice.id, amountKobo: amount, reference } });
        refunds.push(refund);
        await logActivity(tx, { shopId: invoice.shopId, actor: SYSTEM, action: "order.refund", entityType: "invoice", entityId: invoice.id, summary: `${naira(amount)} paid after ${orderLabel(invoice)} closed — refunding the buyer` });
        return;
      }
      const first = row.paidKobo === 0n;
      if (first) buyerMail = invoice.id;
      const left = row.totalKobo - row.paidKobo;
      let completed;
      let short = [];
      if (amount >= left) {
        short = await shortagesInTx(tx, invoice.items);
        await markPaidInTx(tx, invoice, "ONLINE", SYSTEM, verified.paidAt ?? new Date());
        await releaseHoldsInTx(tx, invoice.id);
        completed = true;
      } else {
        ({ completed } = await addPaymentInTx(tx, invoice, { amountKobo: amount, method: "ONLINE", note: "Pay small small" }, SYSTEM));
        // First part of pay small small: the stock waits until the due date.
        if (first && invoice.layawayDueAt) await extendHoldsInTx(tx, invoice.id, invoice.layawayDueAt);
      }
      const label = orderLabel(invoice);
      const paidSoFar = row.paidKobo + amount;
      await logActivity(tx, {
        shopId: invoice.shopId,
        actor: SYSTEM,
        action: first ? "order.paid" : "order.payment",
        entityType: "invoice",
        entityId: invoice.id,
        summary: `${label} ${completed ? "paid in full" : `part paid (${naira(paidSoFar)} of ${naira(invoice.totalKobo)})`} online by ${invoice.customerName} — ${naira(amount)}`,
      });
      const handlers = await shopRecipients(tx, invoice.shopId, "order.manage");
      await signal(tx, handlers, "sales", { shopId: invoice.shopId, invoiceId: invoice.id });
      await notify(tx, {
        userIds: handlers,
        shopId: invoice.shopId,
        type: first ? "order.placed" : "order.payment",
        title: first ? `New ${completed ? "paid " : ""}order from ${invoice.customerName}` : `${invoice.customerName} paid ${naira(amount)}`,
        body: `${label} · ${completed ? `${naira(invoice.totalKobo)} paid online` : `${naira(paidSoFar)} of ${naira(invoice.totalKobo)} paid (pay small small)`}${
          short.length ? ` · Not enough stock: ${short.join(", ")}` : ""
        }`.slice(0, 300),
        url: `/dashboard/sales/${invoice.id}`,
        data: { invoiceId: invoice.id },
      });
    },
    { timeout: 30_000 }
  );
  if (outcome) {
    const shopId = outcome.shopId ?? (outcome.invoiceId && (await prisma.invoice.findUnique({ where: { id: outcome.invoiceId }, select: { shopId: true } }))?.shopId);
    require("../telemetry/telemetry.service").track(outcome.name, { shopId: shopId ?? undefined, props: outcome.props });
  }
  for (const r of refunds) await sendRefund(r.id);
  if (buyerMail) await require("../orders/order.email").emailBuyer(buyerMail, "paid");
};

// Asks the provider to refund, and records what it said. Safe to call again for a pending refund.
const sendRefund = async (refundId) => {
  // Claimed first, so two servers never send the same refund.
  const claim = `sending:${crypto.randomBytes(8).toString("hex")}`;
  const { count } = await prisma.refund.updateMany({ where: { id: refundId, status: "PENDING", providerRef: null }, data: { providerRef: claim } });
  const refund = await prisma.refund.findUnique({ where: { id: refundId } });
  if (!count) return refund;
  try {
    // The payment it gives back: its charge, and the shop's share of it (taken back first on Bachs).
    const paid = await prisma.paymentAttempt.findUnique({
      where: { reference: refund.reference },
      select: { chargeId: true, amountKobo: true, sellerShareKobo: true, shop: { select: { payout: { select: { subaccountCode: true } } } } },
    });
    const r = await gateway().refund({
      refundId: refund.id,
      reference: refund.reference,
      amountKobo: Number(refund.amountKobo),
      chargeId: paid?.chargeId ?? null,
      paymentKobo: paid ? Number(paid.amountKobo) : null,
      sellerShareKobo: paid?.sellerShareKobo != null ? Number(paid.sellerShareKobo) : null,
      payoutCode: paid?.shop.payout?.subaccountCode ?? null,
    });
    return prisma.refund.update({ where: { id: refund.id }, data: { providerRef: r.providerRef, status: r.status } });
  } catch (err) {
    // Left pending; the worker tries again, and gives up (for Afia to handle) after a day.
    console.error(`refund ${refund.id}:`, err.message);
    const giveUp = refund.createdAt < new Date(Date.now() - 86_400_000);
    return prisma.refund.update({ where: { id: refund.id }, data: { providerRef: null, ...(giveUp && { status: "FAILED" }) } });
  }
};

const sendPendingRefunds = async () => {
  const pending = await prisma.refund.findMany({ where: { status: "PENDING", providerRef: null }, select: { id: true }, orderBy: { createdAt: "asc" }, take: 20 });
  for (const r of pending) await sendRefund(r.id);
  return pending.length;
};

// The provider says something happened. Always re-checked with the provider before money moves.
// `header(name)` reads a request header (each provider signs differently).
const handleWebhook = async (rawBody, header) => {
  const g = gateway();
  if (!g) throw new AppError(404, "Not found");
  const { track } = require("../telemetry/telemetry.service");
  if (!g.verifySignature(rawBody, header)) {
    track("payment.webhook_rejected", { props: { provider: g.name } });
    throw new AppError(401, "Bad signature");
  }
  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new AppError(400, "Bad body");
  }
  track("payment.webhook", { props: { provider: g.name, type: String(event?.type ?? event?.event ?? "unknown").slice(0, 60) } });
  const e = g.parseEvent(event);
  if (!e) return null;
  if (e.kind === "payment") {
    const attempt = await prisma.paymentAttempt.findFirst({
      where: { OR: [...(e.reference ? [{ reference: e.reference }] : []), ...(e.providerRef ? [{ providerRef: e.providerRef }] : [])] },
      select: { reference: true, providerRef: true },
    });
    if (attempt) return settle(attempt.reference, await check(attempt));
    if (e.deposit) return require("./transfers.service").recordIncoming(e.deposit);
    return null;
  }
  if (e.kind === "deposit") return require("./transfers.service").recordIncoming(e.deposit);
  if (e.kind === "accountAssigned") return require("./transfers.service").accountAssigned(e.data);
  if (e.kind === "accountCapability") return require("./transfers.service").accountCapability(e);
  if (e.kind === "refund") await prisma.refund.updateMany({ where: { providerRef: e.providerRef }, data: { status: e.status } });
  return null;
};

// The buyer's return page asks how the payment went; a pending one is checked with the provider.
// `reference` is ours, or the provider's checkout id (Bachs sends the buyer back with that).
// `recheck: false` reads what's stored without asking the provider again.
const paymentStatus = async (reference, { recheck = true } = {}) => {
  const ref = String(reference);
  const att = await prisma.paymentAttempt.findFirst({
    where: { OR: [{ reference: ref }, { providerRef: ref }] },
    select: {
      reference: true,
      providerRef: true,
      status: true,
      amountKobo: true,
      createdAt: true,
      invoice: { select: { publicToken: true, number: true, invoiceRef: true, totalKobo: true, paidKobo: true, status: true, layawayDueAt: true, shop: { select: { name: true, slug: true, subdomain: true, whatsapp: true } } } },
    },
  });
  if (!att) throw new AppError(404, "Payment not found");
  if (recheck && att.status === "PENDING" && gateway()) {
    await limit(`paycheck:${att.reference}`, 120, 3_600_000, "Checking too often. Wait a moment.");
    await settle(att.reference, await check(att));
    // Once per request: still pending just means "not yet", and the page asks again later.
    return paymentStatus(att.reference, { recheck: false });
  }
  const { invoice, providerRef: _providerRef, ...rest } = att;
  return { ...rest, order: { ...invoice, number: orderLabel(invoice) } };
};

// Pay (the rest of) an order from its link: retry a failed payment, or the next pay-small-small part.
const payOrder = async (token, amountKobo) => {
  await limit(`payorder:${token}`, 10, 3_600_000, "Too many tries. Try again later.");
  const invoice = await prisma.invoice.findUnique({
    where: { publicToken: String(token) },
    include: { shop: { select: { cardPayments: true, kycStatus: true, layaway: true, payout: { select: { subaccountCode: true, provider: true } } } } },
  });
  if (!invoice || !invoice.payOnline) throw new AppError(404, "Order not found");
  if (invoice.status !== "UNPAID") throw new AppError(400, invoice.status === "PAID" ? "This order is already paid" : "This order was cancelled");
  if (!canTakeOnline(invoice.shop)) throw new AppError(400, "This shop isn't taking online payments right now. Contact them.");
  const left = Number(invoice.totalKobo - invoice.paidKobo);
  let amount;
  if (invoice.paidKobo === 0n) {
    // Not started yet: only while the stock is still held, for the amount first agreed.
    const held = await prisma.stockHold.count({ where: { invoiceId: invoice.id, expiresAt: { gt: new Date() } } });
    if (!held) throw new AppError(400, "This order expired before it was paid. Order again from the store.");
    const first = await prisma.paymentAttempt.findFirst({ where: { invoiceId: invoice.id }, orderBy: { createdAt: "asc" } });
    amount = first ? Number(first.amountKobo) : left;
    // A few more minutes to finish paying.
    await prisma.stockHold.updateMany({ where: { invoiceId: invoice.id }, data: { expiresAt: new Date(Date.now() + PAY_WINDOW_MS) } });
  } else {
    if (!invoice.layawayDueAt) throw new AppError(400, "This order is already being paid");
    amount = amountKobo ?? left;
    if (amount > left) throw new AppError(400, `Only ${naira(left)} is left to pay`);
    if (amount < Math.min(left, MIN_INSTALMENT_KOBO)) throw new AppError(400, `Pay at least ${naira(Math.min(left, MIN_INSTALMENT_KOBO))}`);
  }
  return startPayment(invoice, amount, invoice.shop.payout.subaccountCode);
};

// Worker: checkouts nobody finished. A last check with the provider (the webhook may be late),
// then cancel. Overdue pay-small-small orders free their stock and the seller is told.
const sweep = async () => {
  const stale = await prisma.invoice.findMany({
    where: { payOnline: true, status: "UNPAID", paidKobo: 0, createdAt: { lt: new Date(Date.now() - PAY_WINDOW_MS) }, stockHolds: { none: { expiresAt: { gt: new Date() } } } },
    select: { id: true, paymentAttempts: { where: { status: "PENDING" }, select: { reference: true, providerRef: true } } },
    take: 50,
  });
  for (const inv of stale) {
    for (const a of inv.paymentAttempts) await settle(a.reference, await check(a)).catch((err) => console.error("sweep verify:", err.message));
    await abandonOrder(inv.id);
  }
  const overdue = await prisma.invoice.findMany({
    where: { layawayDueAt: { lt: new Date() }, status: "UNPAID", paidKobo: { gt: 0 }, stockHolds: { some: {} } },
    select: { id: true, shopId: true, number: true, invoiceRef: true, customerName: true, paidKobo: true, totalKobo: true },
    take: 50,
  });
  for (const inv of overdue) {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.stockHold.deleteMany({ where: { invoiceId: inv.id } });
      if (!count) return;
      await notify(tx, {
        userIds: await shopRecipients(tx, inv.shopId, "order.manage"),
        shopId: inv.shopId,
        type: "order.overdue",
        title: `Pay small small overdue: ${orderLabel(inv)}`,
        body: `${inv.customerName} paid ${naira(inv.paidKobo)} of ${naira(inv.totalKobo)}. The stock is no longer held. Contact them, or cancel and refund.`,
        url: `/dashboard/sales/${inv.id}`,
      });
    });
  }
  await sendPendingRefunds();
  // Holds that ended long ago (reserved in store, finished checkouts).
  await prisma.stockHold.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) }, invoice: { layawayDueAt: null } } });
  return stale.length + overdue.length;
};

// Development only: the test payment page says "paid" or "failed", sent through the real webhook path.
const completeTestPayment = async (reference, success) => {
  if (!isTest()) throw new AppError(404, "Not found");
  const att = await prisma.paymentAttempt.findUnique({ where: { reference: String(reference) } });
  if (!att) throw new AppError(404, "Payment not found");
  testGateway.setResult(att.reference, success ? "SUCCESS" : "FAILED", Number(att.amountKobo));
  const body = Buffer.from(JSON.stringify({ event: success ? "charge.success" : "charge.failed", data: { reference: att.reference, amount: Number(att.amountKobo), channel: "card" } }));
  if (success) await handleWebhook(body, (h) => (h === "x-paystack-signature" ? testGateway.sign(body) : undefined));
  else await prisma.paymentAttempt.update({ where: { id: att.id }, data: { status: "FAILED" } });
  return paymentStatus(reference);
};

module.exports = {
  payEmail,
  SYSTEM,
  canTakeOnline,
  startOrderPayment,
  resumePayment,
  abandonOrder,
  settle,
  sendRefund,
  sendPendingRefunds,
  handleWebhook,
  paymentStatus,
  payOrder,
  sweep,
  completeTestPayment,
};
