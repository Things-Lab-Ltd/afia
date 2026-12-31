const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Own phone numbers: test files run in parallel and each cleans up its own users.
const PHONES = { a: "+2348000099941", b: "+2348000099942", c: "+2348000099943" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.vendorReport.deleteMany({ where: { OR: [{ shopId: { in: shopIds } }, { userId: { in: ids } }] } });
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.product.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

const client = (server, user) => async (method, path, body) => {
  const res = await fetch(`${server.base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${signAccessToken(user)}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const checkout = require("../src/modules/payments/checkout.service");

const ready = async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "StockHold" LIMIT 1`;
    return true;
  } catch {
    t.skip("database with migrations not available");
    return false;
  }
};

// A shop that takes online payments: verified owner, payout account, card payments on.
const onlineShop = async (server, name = "Zz Pay Shop") => {
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada Obi" } });
  const api = client(server, owner);
  const shop = (await api("POST", "/shops", { name, phone: "08000099941", type: "ONLINE" })).body.shop;
  await api("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [] });
  return { owner, api, shop };
};

test("phase 4: seller ID check and payout before card payments", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { api, shop } = await onlineShop(server);
  const manager = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: manager.id, phone: PHONES.b, name: "Bayo", role: "MANAGER", status: "ACTIVE" } });
  const apiM = client(server, manager);

  assert.equal((await apiM("GET", `/shops/${shop.id}/payments`)).status, 403, "owner only");
  const settings = (await api("GET", `/shops/${shop.id}/payments`)).body;
  assert.deepEqual([settings.available, settings.kycStatus, settings.cardPayments, settings.payout], [true, "NONE", false, null]);

  // Not yet verified / no payout: can't switch on.
  assert.equal((await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true })).status, 400);
  assert.equal((await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "BVN", number: "1234", consent: true })).status, 400, "bad format");
  // No check without the owner's consent, and CAC needs the type of registration.
  assert.equal((await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222" })).status, 400, "no consent");
  assert.equal((await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: false })).status, 400, "consent refused");
  assert.equal((await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "CAC", number: "RC1261103", consent: true })).status, 400, "no company type");
  const failed = (await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "BVN", number: "11111111111", consent: true })).body.check;
  assert.deepEqual([failed.status, failed.idLast4], ["FAILED", "1111"]);
  const ok = (await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true })).body.check;
  assert.equal(ok.status, "VERIFIED");
  // A later failure never undoes a success.
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "BVN", number: "33333333333", consent: true });
  assert.equal((await prisma.shop.findUnique({ where: { id: shop.id } })).kycStatus, "VERIFIED");
  // Every check records when the owner agreed to it.
  assert.ok((await prisma.shopKyc.findMany({ where: { shopId: shop.id } })).every((r) => r.consentAt));
  // The full number is never stored.
  const rows = await prisma.shopKyc.findMany({ where: { shopId: shop.id } });
  assert.ok(rows.every((r) => !JSON.stringify(r).includes("22222222222")));

  assert.equal((await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true })).status, 400, "needs payout");
  assert.equal((await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0000000000" })).status, 400, "unknown account");
  const payout = (await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" })).body.payout;
  assert.equal(payout.accountName, "TEST ACCOUNT HOLDER");
  assert.equal((await api("PATCH", `/shops/${shop.id}/payments/options`, { layaway: true })).status, 400, "layaway needs online");
  const opts = (await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true, layaway: true, layawayMinBps: 2500 })).body;
  assert.deepEqual([opts.cardPayments, opts.layaway, opts.layawayMinBps], [true, true, 2500]);

  // Afia turning verification off switches card payments off.
  const admin = await prisma.user.update({ where: { id: manager.id }, data: { role: "ADMIN" } });
  assert.equal((await client(server, admin)("POST", `/admin/shops/${shop.id}/kyc`, { status: "FAILED", reason: "Fake ID" })).status, 200);
  assert.equal((await prisma.shop.findUnique({ where: { id: shop.id } })).cardPayments, false);
});

test("phase 4: paying online holds stock, settles once, abandoned checkouts are undone", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { owner, api, shop } = await onlineShop(server);
  const pub = client(server, null);
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 100_000, quantity: 5 } });
  await api("POST", `/shops/${shop.id}/discount-codes`, { code: "SAVE10", kind: "PERCENT", percentBps: 1000 });
  const order = (body) => pub("POST", `/public/shops/${shop.slug}/orders`, { buyer: { name: "Ngozi", phone: "08035550101" }, fulfillment: "DELIVERY", address: "12 Chime Avenue", clientRef: crypto.randomUUID(), ...body });

  // Not set up yet: refused, pay on delivery still works.
  assert.equal((await order({ items: [{ productId: rice.id, quantity: 1 }], payment: "ONLINE" })).status, 400);
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });
  await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true });

  const clientRef = crypto.randomUUID();
  const placed = await order({ items: [{ productId: rice.id, quantity: 3 }], payment: "ONLINE", clientRef });
  assert.equal(placed.status, 201);
  assert.ok(placed.body.payment.authorizationUrl.includes(`/pay/test/${placed.body.payment.reference}`));
  assert.equal(placed.body.payment.amountKobo, 300_000);
  // The same checkout again gives the same payment.
  assert.equal((await order({ items: [{ productId: rice.id, quantity: 3 }], payment: "ONLINE", clientRef })).body.payment.reference, placed.body.payment.reference);
  // Unpaid: not an order for the seller yet, no alert, and its stock is held from other buyers.
  assert.equal((await api("GET", `/shops/${shop.id}/invoices?orders=open`)).body.invoices.length, 0);
  assert.equal(await prisma.notification.count({ where: { userId: owner.id, type: "order.placed" } }), 0);
  assert.equal((await order({ items: [{ productId: rice.id, quantity: 3 }], buyer: { name: "Obi", phone: "08035550102" } })).status, 409, "only 2 left for others");
  assert.equal((await order({ items: [{ productId: rice.id, quantity: 2 }], buyer: { name: "Obi", phone: "08035550102" } })).status, 201);

  // A forged webhook does nothing.
  const fake = JSON.stringify({ event: "charge.success", data: { reference: placed.body.payment.reference } });
  const bad = await fetch(`${server.base}/api/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": "nope" }, body: fake });
  assert.equal(bad.status, 401);

  const paid = (await pub("POST", `/public/payments/test/${placed.body.payment.reference}`, { success: true })).body.payment;
  assert.deepEqual([paid.status, paid.order.status], ["SUCCESS", "PAID"]);
  // Again (webhook retried): still once.
  await pub("POST", `/public/payments/test/${placed.body.payment.reference}`, { success: true });
  const inv = await prisma.invoice.findFirst({ where: { shopId: shop.id, payOnline: true }, include: { payments: true } });
  assert.deepEqual([inv.status, inv.paymentMethod, inv.payments.length, inv.paidById], ["PAID", "ONLINE", 1, null]);
  assert.ok(inv.receiptNumber);
  assert.equal((await prisma.product.findUnique({ where: { id: rice.id } })).quantity, 2);
  assert.equal(await prisma.stockHold.count({ where: { invoiceId: inv.id } }), 0);
  assert.equal(await prisma.notification.count({ where: { userId: owner.id, type: "order.placed" } }), 2);
  // Paid but not delivered yet: still an open order.
  assert.equal((await api("GET", `/shops/${shop.id}/invoices?orders=open`)).body.invoices.some((i) => i.id === inv.id), true);

  // Abandoned checkout: cancelled by the worker, stock and code given back.
  const left = await order({ items: [{ productId: rice.id, quantity: 1 }], payment: "ONLINE", discountCode: "SAVE10", buyer: { name: "Emeka", phone: "08035550103" } });
  assert.equal(left.status, 201);
  assert.equal(left.body.payment.amountKobo, 90_000);
  assert.equal((await prisma.discountCode.findFirst({ where: { shopId: shop.id } })).usedCount, 1);
  const abandoned = await prisma.invoice.findFirst({ where: { shopId: shop.id, customerPhone: "+2348035550103" } });
  await prisma.invoice.update({ where: { id: abandoned.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
  await prisma.stockHold.updateMany({ where: { invoiceId: abandoned.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  await checkout.sweep();
  assert.equal((await prisma.invoice.findUnique({ where: { id: abandoned.id } })).status, "CANCELLED");
  assert.equal((await prisma.discountCode.findFirst({ where: { shopId: shop.id } })).usedCount, 0);
  assert.equal((await prisma.paymentAttempt.findFirst({ where: { invoiceId: abandoned.id } })).status, "ABANDONED");
  // Paid after it was cancelled: refunded, not a sale.
  await pub("POST", `/public/payments/test/${left.body.payment.reference}`, { success: true });
  assert.equal((await prisma.invoice.findUnique({ where: { id: abandoned.id } })).status, "CANCELLED");
  assert.equal((await prisma.refund.findFirst({ where: { invoiceId: abandoned.id } })).status, "PROCESSED");

  // The seller cancels a paid online order: the buyer is refunded and the stock comes back.
  assert.equal((await api("POST", `/shops/${shop.id}/invoices/${inv.id}/cancel`)).status, 200);
  assert.equal((await prisma.product.findUnique({ where: { id: rice.id } })).quantity, 5);
  assert.equal((await prisma.refund.findFirst({ where: { invoiceId: inv.id } })).amountKobo, 300_000n);
  await checkout.sweep();
  assert.equal((await prisma.refund.findFirst({ where: { invoiceId: inv.id } })).status, "PROCESSED");
});

test("phase 4: pay small small", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { api, shop } = await onlineShop(server);
  const pub = client(server, null);
  const tv = await prisma.product.create({ data: { shopId: shop.id, name: "TV", priceKobo: 10_000_000, quantity: 1 } });
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });
  await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true });
  const body = { items: [{ productId: tv.id, quantity: 1 }], buyer: { name: "Ngozi", phone: "08035550101" }, fulfillment: "DELIVERY", address: "12 Chime Avenue", payment: "LAYAWAY" };
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...body, clientRef: crypto.randomUUID() })).status, 400, "layaway off");
  await api("PATCH", `/shops/${shop.id}/payments/options`, { layaway: true, layawayMinBps: 2000, layawayDays: 30 });
  const whole = await pub("POST", `/public/shops/${shop.slug}/orders`, { ...body, clientRef: crypto.randomUUID(), depositKobo: 10_000_000 });
  assert.deepEqual([whole.status, whole.body.message], [400, "That's the whole amount. Choose pay now instead."]);

  const placed = (await pub("POST", `/public/shops/${shop.slug}/orders`, { ...body, clientRef: crypto.randomUUID(), depositKobo: 1_000_000 })).body;
  assert.equal(placed.payment.amountKobo, 2_000_000, "at least 20%");
  assert.ok(placed.order.layawayDueAt);
  await pub("POST", `/public/payments/test/${placed.payment.reference}`, { success: true });
  const inv = await prisma.invoice.findFirst({ where: { shopId: shop.id } });
  assert.deepEqual([inv.status, inv.paidKobo], ["UNPAID", 2_000_000n]);
  // The TV stays held until the due date; stock isn't taken yet.
  const hold = await prisma.stockHold.findFirst({ where: { invoiceId: inv.id } });
  assert.equal(hold.expiresAt.getTime(), inv.layawayDueAt.getTime());
  assert.equal((await prisma.product.findUnique({ where: { id: tv.id } })).quantity, 1);
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...body, payment: "ON_DELIVERY", buyer: { name: "Obi", phone: "08035550102" }, clientRef: crypto.randomUUID() })).status, 409);

  // Next part, then the rest.
  assert.equal((await pub("POST", `/public/payments/orders/${inv.publicToken}`, { amountKobo: 9_000_000 })).status, 400, "more than is left");
  const second = (await pub("POST", `/public/payments/orders/${inv.publicToken}`, { amountKobo: 3_000_000 })).body.payment;
  await pub("POST", `/public/payments/test/${second.reference}`, { success: true });
  const last = (await pub("POST", `/public/payments/orders/${inv.publicToken}`, {})).body.payment;
  assert.equal(last.amountKobo, 5_000_000);
  await pub("POST", `/public/payments/test/${last.reference}`, { success: true });
  const done = await prisma.invoice.findUnique({ where: { id: inv.id }, include: { payments: true } });
  assert.deepEqual([done.status, done.paidKobo, done.payments.length], ["PAID", 10_000_000n, 3]);
  assert.equal((await prisma.product.findUnique({ where: { id: tv.id } })).quantity, 0);
  assert.equal(await prisma.stockHold.count({ where: { invoiceId: inv.id } }), 0);
});

test("phase 4: shop account number confirms transfers", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { api, shop } = await onlineShop(server);
  const { testGateway } = require("../src/modules/payments/gateway");
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 100_000, quantity: 50 } });
  assert.equal((await api("POST", `/shops/${shop.id}/payments/account`)).status, 400, "verify first");
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });
  await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  const account = (await api("POST", `/shops/${shop.id}/payments/account`)).body.account;
  assert.match(account.accountNumber, /^\d{10}$/);
  assert.equal((await api("POST", `/shops/${shop.id}/payments/account`)).status, 409);

  const sale = async (qty, toShopAccount = true) => (await api("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: qty }], paid: { method: "TRANSFER", toShopAccount } })).body.invoice;
  // Sent to the trader's own account: never matched by Afia, a person checks it.
  const own = await sale(1, false);
  const one = await sale(1);
  assert.deepEqual([own.toShopAccount, one.toShopAccount], [false, true]);
  assert.equal((await api("GET", `/shops/${shop.id}/attention`)).body.transfers, 1, "only the own-account one asks");
  assert.equal((await api("POST", `/shops/${shop.id}/invoices/${one.id}/confirm-transfer`)).status, 400, "Afia-account transfers aren't ticked by hand");
  const twoA = await sale(2);
  const twoB = await sale(2);
  const { customerCode } = await prisma.dedicatedAccount.findUnique({ where: { shopId: shop.id } });
  const arrive = async (amount, sender) => {
    const reference = `dva_${crypto.randomUUID()}`;
    testGateway.setResult(reference, "SUCCESS", amount);
    const body = JSON.stringify({ event: "charge.success", data: { reference, amount, channel: "dedicated_nuban", customer: { customer_code: customerCode }, authorization: { sender_name: sender } } });
    const res = await fetch(`${server.base}/api/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": testGateway.sign(Buffer.from(body)) }, body });
    assert.equal(res.status, 200);
    return reference;
  };
  // One sale of that amount: confirmed by itself. Sent twice (webhook retry): recorded once.
  const ref = await arrive(100_000, "NGOZI EZE");
  await fetch(`${server.base}/api/payments/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-paystack-signature": testGateway.sign(Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: ref, amount: 100_000, channel: "dedicated_nuban", customer: { customer_code: customerCode } } }))) },
    body: JSON.stringify({ event: "charge.success", data: { reference: ref, amount: 100_000, channel: "dedicated_nuban", customer: { customer_code: customerCode } } }),
  });
  assert.equal(await prisma.incomingTransfer.count({ where: { shopId: shop.id } }), 1);
  const confirmed = await prisma.invoice.findUnique({ where: { id: one.id } });
  assert.ok(confirmed.transferConfirmedAt);
  assert.equal(confirmed.transferConfirmedById, null);
  assert.equal((await prisma.invoice.findUnique({ where: { id: own.id } })).transferConfirmedAt, null, "own account: left for the trader");
  assert.equal((await api("POST", `/shops/${shop.id}/invoices/${own.id}/confirm-transfer`)).status, 200);

  // Two sales of the same amount: the seller chooses.
  await arrive(200_000, "OBI");
  const { transfers, waiting } = (await api("GET", `/shops/${shop.id}/transfers`)).body;
  assert.equal(transfers.length, 1);
  assert.equal(waiting.length, 2);
  assert.equal((await api("POST", `/shops/${shop.id}/transfers/${transfers[0].id}/match`, { invoiceId: one.id })).status, 400, "amount differs");
  assert.equal((await api("POST", `/shops/${shop.id}/transfers/${transfers[0].id}/match`, { invoiceId: twoB.id })).status, 200);
  assert.ok((await prisma.invoice.findUnique({ where: { id: twoB.id } })).transferConfirmedAt);
  assert.equal((await prisma.invoice.findUnique({ where: { id: twoA.id } })).transferConfirmedAt, null);
  assert.equal((await api("POST", `/shops/${shop.id}/transfers/${transfers[0].id}/match`, { invoiceId: twoA.id })).status, 409);
});

test("phase 4: reviews only from real purchases", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { api, shop } = await onlineShop(server);
  const buyer = await prisma.user.create({ data: { phone: PHONES.b, name: "Ngozi Eze" } });
  const stranger = await prisma.user.create({ data: { phone: PHONES.c, name: "Obi" } });
  const me = client(server, buyer);
  const pub = client(server, null);
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 100_000, quantity: 50 } });
  const order = (await pub("POST", `/public/shops/${shop.slug}/orders`, { items: [{ productId: rice.id, quantity: 1 }], buyer: { name: "Ngozi", phone: PHONES.b }, fulfillment: "DELIVERY", address: "12 Chime Avenue", clientRef: crypto.randomUUID() })).body.order;

  assert.equal((await me("POST", "/me/reviews", { token: order.publicToken, rating: 5 })).status, 400, "not paid yet");
  const inv = await prisma.invoice.findFirst({ where: { publicToken: order.publicToken } });
  await api("POST", `/shops/${shop.id}/invoices/${inv.id}/pay`, { method: "CASH" });
  assert.equal((await client(server, stranger)("POST", "/me/reviews", { token: order.publicToken, rating: 1 })).status, 404, "not their order");
  assert.equal((await me("POST", "/me/reviews", { token: order.publicToken, rating: 4, body: "Good rice" })).status, 200);
  // Changing it doesn't count twice.
  await me("POST", "/me/reviews", { token: order.publicToken, rating: 2, body: "Stones in it" });
  let s = await prisma.shop.findUnique({ where: { id: shop.id } });
  assert.deepEqual([s.ratingCount, s.ratingSum], [1, 2]);
  const reviewId = (await prisma.review.findFirst({ where: { shopId: shop.id } })).id;
  assert.equal((await api("PUT", `/shops/${shop.id}/reviews/${reviewId}/reply`, { reply: "Sorry, we've changed supplier" })).status, 200);
  const listed = (await pub("GET", `/public/shops/${shop.slug}/reviews`)).body;
  assert.deepEqual([listed.rating.average, listed.reviews[0].author, listed.reviews[0].reply], [2, "Ngozi E.", "Sorry, we've changed supplier"]);
  assert.deepEqual((await pub("GET", `/public/shops/${shop.slug}`)).body.shop.rating, { average: 2, count: 1 });

  // Afia hides it: no longer counted or shown.
  const admin = await prisma.user.update({ where: { id: stranger.id }, data: { role: "ADMIN" } });
  await client(server, admin)("POST", `/admin/reviews/${reviewId}/hidden`, { hidden: true });
  s = await prisma.shop.findUnique({ where: { id: shop.id } });
  assert.deepEqual([s.ratingCount, s.ratingSum], [0, 0]);
  assert.equal((await pub("GET", `/public/shops/${shop.slug}/reviews`)).body.reviews.length, 0);

  // Report a vendor: signed in, once while open, never your own shop.
  assert.equal((await pub("POST", "/me/reports", { slug: shop.slug, reason: "SCAM" })).status, 401);
  assert.equal((await me("POST", "/me/reports", { slug: shop.slug, reason: "FAKE_PRODUCTS", details: "Fake rice" })).status, 201);
  assert.equal((await me("POST", "/me/reports", { slug: shop.slug, reason: "SCAM" })).status, 409);
  assert.equal((await api("POST", "/me/reports", { slug: shop.slug, reason: "SCAM" })).status, 400);
  const reports = (await client(server, admin)("GET", "/admin/reports")).body.reports.filter((r) => r.shop.id === shop.id);
  assert.equal(reports.length, 1);
  assert.equal((await client(server, admin)("POST", `/admin/reports/${reports[0].id}`, { status: "REVIEWED", note: "Warned" })).body.report.status, "REVIEWED");
});

test("phase 4: disputes, refunds and delivery tracking", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const { api, shop } = await onlineShop(server);
  const buyer = await prisma.user.create({ data: { phone: PHONES.b, name: "Ngozi Eze" } });
  const adminUser = await prisma.user.create({ data: { phone: PHONES.c, name: "Afia Ops", role: "ADMIN" } });
  const me = client(server, buyer);
  const admin = client(server, adminUser);
  const pub = client(server, null);
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });
  await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true });
  const shoes = await prisma.product.create({ data: { shopId: shop.id, name: "Shoes", priceKobo: 1_000_000, quantity: 5 } });
  const placed = (await pub("POST", `/public/shops/${shop.slug}/orders`, { items: [{ productId: shoes.id, quantity: 2 }], buyer: { name: "Ngozi", phone: PHONES.b }, fulfillment: "DELIVERY", address: "12 Chime Avenue", payment: "ONLINE", clientRef: crypto.randomUUID() })).body;
  const inv = await prisma.invoice.findFirst({ where: { shopId: shop.id } });

  // Delivery: only once paid; the rider moves it along from their link.
  assert.equal((await api("PUT", `/shops/${shop.id}/orders/${inv.id}/delivery`, { riderName: "Musa", riderPhone: "08031112222" })).status, 400, "not paid");
  await pub("POST", `/public/payments/test/${placed.payment.reference}`, { success: true });
  const assigned = (await api("PUT", `/shops/${shop.id}/orders/${inv.id}/delivery`, { riderName: "Musa", riderPhone: "08031112222" })).body;
  const token = assigned.delivery.riderLink.split("/r/")[1];
  assert.equal(assigned.invoice.orderStatus, "CONFIRMED");
  const riderPage = (await pub("GET", `/public/deliveries/${token}`)).body.delivery;
  assert.deepEqual([riderPage.buyer.address, riderPage.collectKobo], ["12 Chime Avenue", 0]);
  // A new rider: the old link stops working.
  const again = (await api("PUT", `/shops/${shop.id}/orders/${inv.id}/delivery`, { riderName: "Emeka", riderPhone: "08031113333" })).body;
  assert.equal((await pub("GET", `/public/deliveries/${token}`)).status, 404);
  const token2 = again.delivery.riderLink.split("/r/")[1];
  assert.equal((await pub("POST", `/public/deliveries/${token2}/status`, { status: "PICKED_UP" })).status, 200);
  assert.equal((await prisma.invoice.findUnique({ where: { id: inv.id } })).orderStatus, "ON_THE_WAY");
  assert.equal((await pub("POST", `/public/deliveries/${token2}/status`, { status: "PICKED_UP" })).status, 409);
  let doc = (await pub("GET", `/public/documents/${inv.publicToken}`)).body;
  const tracked = doc.document ?? doc.invoice ?? doc;
  assert.deepEqual([tracked.delivery.status, tracked.delivery.riderName], ["PICKED_UP", "Emeka"]);
  await pub("POST", `/public/deliveries/${token2}/status`, { status: "DELIVERED" });
  assert.equal((await prisma.invoice.findUnique({ where: { id: inv.id } })).orderStatus, "COMPLETED");

  // Dispute: buyer opens, shop replies, buyer escalates, Afia decides a part refund.
  const opened = await me("POST", "/me/disputes", { token: inv.publicToken, reason: "DAMAGED", message: "One shoe is torn" });
  assert.equal(opened.status, 201);
  const id = opened.body.dispute.id;
  assert.equal(opened.body.dispute.order.customerPhone, undefined, "buyer view");
  assert.equal((await me("POST", "/me/disputes", { token: inv.publicToken, reason: "OTHER", message: "again" })).status, 409);
  assert.equal((await me("POST", `/me/disputes/${id}/escalate`)).status, 400, "give the shop 3 days");
  assert.equal(await prisma.notification.count({ where: { userId: buyer.id, type: { startsWith: "dispute." } } }), 0);
  const replied = (await api("POST", `/shops/${shop.id}/disputes/${id}/messages`, { body: "Send a photo please" })).body.dispute;
  assert.equal(replied.status, "SELLER_REPLIED");
  assert.equal((await me("GET", "/notifications?scope=buyer")).body.notifications.some((n) => n.type === "dispute.update"), true);
  assert.equal((await api("POST", `/shops/${shop.id}/disputes/${id}/resolve`, { outcome: "REJECTED" })).status, 400, "shop can't refuse");
  assert.equal((await me("POST", `/me/disputes/${id}/escalate`)).body.dispute.status, "ESCALATED");
  assert.equal((await admin("GET", "/admin/disputes")).body.disputes.some((d) => d.id === id), true);
  assert.equal((await admin("POST", `/admin/disputes/${id}/resolve`, { outcome: "PARTIAL_REFUND", refundKobo: 2_000_000 })).status, 400, "that's all of it");
  const closed = (await admin("POST", `/admin/disputes/${id}/resolve`, { outcome: "PARTIAL_REFUND", refundKobo: 500_000, note: "Half of one pair" })).body.dispute;
  assert.deepEqual([closed.status, closed.outcome, closed.refundKobo], ["RESOLVED", "PARTIAL_REFUND", 500_000]);
  const refund = await prisma.refund.findFirst({ where: { disputeId: id } });
  assert.deepEqual([refund.amountKobo, refund.status], [500_000n, "PROCESSED"]);
  assert.equal((await me("POST", `/me/disputes/${id}/messages`, { body: "thanks" })).status, 400, "closed");
});

test("ID checks: CAC by registration type, BVN returns names to compare", async (t) => {
  const { kycProvider } = require("../src/modules/payments/kycProvider");
  const provider = kycProvider();
  if (!provider || provider.name !== "test") return t.skip("test provider only");
  // Test numbers: CAC 1261103 is a business; others aren't found.
  assert.deepEqual(await provider.lookup({ kind: "CAC", number: "1261103", companyType: "COMPANY", shopName: "Zz Ltd" }), { found: true, businessName: "Zz Ltd", providerRef: "test_1103" });
  assert.deepEqual(await provider.lookup({ kind: "CAC", number: "999999", companyType: "BUSINESS_NAME" }), { found: false });
  assert.equal((await provider.lookup({ kind: "BVN", number: "22222222222", firstName: "Ada", lastName: "Obi" })).firstName, "Ada");
  assert.equal((await provider.lookup({ kind: "NIN", number: "70123456789", firstName: "Ada", lastName: "Obi" })).lastName, "Obi");
});
