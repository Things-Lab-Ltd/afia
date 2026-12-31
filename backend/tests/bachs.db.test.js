const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");

// The whole online-payment path with Bachs as the provider: a shop sets up its payout, a buyer
// pays, the signed webhook settles the order, the buyer's return page finds it, and a payment that
// arrives after the order closed is refunded. Bachs's API is faked; calls to our own server pass.
const PHONES = { a: "+2348000099951" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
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

const ready = async (t) => {
  try {
    await prisma.$queryRaw`SELECT "providerRef" FROM "PaymentAttempt" LIMIT 1`;
    return true;
  } catch {
    t.skip("database with migrations not available");
    return false;
  }
};

// A pretend Bachs: answers by path, and keeps what was asked.
const fakeBachs = () => {
  const realFetch = global.fetch;
  const seen = [];
  const checkouts = new Map();
  // Shop account numbers: whether Bachs has switched the capability on, and deposits it knows.
  const va = { active: false };
  const deposits = new Map();
  let n = 0;
  global.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (!u.hostname.endsWith("bachs.io")) return realFetch(url, init);
    const body = init.body ? JSON.parse(init.body) : undefined;
    seen.push({ method: init.method, path: u.pathname, account: init.headers?.["X-Account-Id"], body });
    const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
    const route = `${init.method} ${u.pathname}`;
    if (route === "GET /v1/reference/banks") return reply(200, { country: "NG", banks: [{ code: "058", name: "Guaranty Trust Bank" }] });
    if (route === "POST /v1/misc/bank-accounts/resolve") return reply(200, { resolved: true, account_name: "ADA OBI" });
    if (route === "POST /v1/accounts") return reply(201, { id: "acct_e2e" });
    if (route === "POST /v1/balance_settings") return reply(200, {});
    if (route === "POST /v1/accounts/acct_e2e") {
      const bvn = body.fields?.persons?.[0]?.bvn;
      const errors = bvn === "11111111111" ? [{ field: "persons.per_1.bvn", code: "verification_failed_id_number_match", reason: "Not found" }] : [];
      return reply(200, { id: "acct_e2e", capabilities: { ngn_virtual_accounts: { status: va.active ? "active" : "pending", requested: true } }, requirements: { errors, pending_verification: errors.length ? [] : ["persons.per_1.bvn"] } });
    }
    if (route === "POST /v1/virtual-accounts") {
      if (!va.active) return reply(403, { error_code: "FORBIDDEN", detail: "Capability not active" });
      return reply(200, { id: "va_e2e", currency: "NGN", account_number: "9028057706", account_name: "Zz Bachs Shop", bank_name: "Nombank MFB", bank_code: "090645", status: "active" });
    }
    if (route.startsWith("GET /v1/payments/")) {
      const d = deposits.get(decodeURIComponent(u.pathname.split("/").pop()));
      if (!d) return reply(404, { error_code: "NOT_FOUND", detail: "Payment not found" });
      return reply(200, { payment_id: d.id, checkout_id: null, status: "succeeded", amount: d.amount, currency: "NGN", payment_method: "NGN_BANK_TRANSFER", completed_at: new Date().toISOString(), payment_method_details: { type: "bank_transfer", bank_transfer: { sender_name: "NGOZI EZE", sender_bank: "GTBank", narration: null, virtual_account: { id: "va_e2e", account_number: d.to, type: "permanent" } } } });
    }
    if (route === "POST /v1/payouts/destinations") return reply(201, { id: "pd_e2e" });
    if (route.startsWith("PATCH /v1/payouts/destinations/")) return reply(200, {});
    if (route === "POST /v1/checkout-sessions") {
      const id = `chk_e2e_${++n}`;
      checkouts.set(id, { status: "open", amount: body.pricing.amount, reference: body.reference });
      return reply(201, { checkout_id: id, checkout_url: `https://checkout.bachs.io/c/${id}`, status: "open" });
    }
    if (route.startsWith("GET /v1/checkout-sessions/")) {
      const id = decodeURIComponent(u.pathname.split("/").pop());
      const c = checkouts.get(id);
      if (!c) return reply(404, { error_code: "NOT_FOUND", detail: "Checkout not found" });
      const paid = c.status === "completed";
      return reply(200, {
        checkout_id: id,
        status: c.status,
        payment_status: paid ? "succeeded" : null,
        amount: c.amount,
        currency: "NGN",
        reference: c.reference,
        payment_method: null,
        completed_at: paid ? new Date().toISOString() : null,
        charge: paid ? { payment_id: `ch_${id}`, status: "succeeded", amount: c.amount, amount_paid: c.amount, currency: "NGN", payment_method: "NGN_CARD" } : null,
      });
    }
    if (route === "POST /v1/transfers") return reply(201, { id: "tr_e2e", status: "paid" });
    if (route === "POST /v1/refunds") return reply(201, { refund_id: "rfnd_e2e", status: "processing" });
    return reply(404, { error_code: "NOT_FOUND", detail: `fake Bachs has no ${route}` });
  };
  return { seen, va, deposits, pay: (id) => (checkouts.get(id).status = "completed"), restore: () => (global.fetch = realFetch) };
};

const deliver = async (server, event, { key = "whsec_e2e", t = Math.floor(Date.now() / 1000) } = {}) => {
  const body = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, created_at: new Date().toISOString(), organization_id: "acct_afia", ...event });
  const sig = crypto.createHmac("sha256", key).update(`${t}.${body}`).digest("hex");
  return fetch(`${server.base}/api/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "X-Bachs-Signature-V2": `t=${t},v1=${sig}` }, body });
};

test("Bachs: payout setup, a paid order, the return page and a late payment refunded", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const env = { ...process.env };
  process.env.BACHS_SECRET_KEY = "sk_sandbox_e2e";
  process.env.BACHS_WEBHOOK_SECRET = "whsec_e2e";
  delete process.env.PAYSTACK_SECRET_KEY;
  const bachs = fakeBachs();
  const server = await startServer();
  t.after(async () => {
    bachs.restore();
    process.env = env;
    await server.close();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada Obi" } });
  const api = client(server, owner);
  const pub = client(server, null);
  const shop = (await api("POST", "/shops", { name: "Zz Bachs Shop", phone: "08000099951", type: "ONLINE" })).body.shop;
  await api("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [] });
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 1_000_000, quantity: 5 } });
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });

  // Bachs writes to the seller about payouts, so the owner's own email comes first.
  const noEmail = await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  assert.equal(noEmail.status, 400);
  assert.match(noEmail.body.message ?? noEmail.body.error ?? "", /email/i);
  await prisma.user.update({ where: { id: owner.id }, data: { email: "ada.obi@example.com" } });
  const saved = await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.payout.accountName, saved.body.payout.needsUpdate], ["ADA OBI", false]);
  const payout = await prisma.shopPayout.findUnique({ where: { shopId: shop.id } });
  assert.deepEqual([payout.subaccountCode, payout.provider], ["acct_e2e", "bachs"]);
  assert.equal((await api("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true })).status, 200);
  assert.equal((await api("GET", `/shops/${shop.id}/payments`)).body.accountNumbers, true, "shop account numbers on Bachs");

  // A buyer pays ₦20,000: the checkout gives the shop ₦19,600 (₦400 kept back for Bachs's fee).
  const order = (qty) => pub("POST", `/public/shops/${shop.slug}/orders`, { buyer: { name: "Ngozi", phone: "08035550101" }, fulfillment: "DELIVERY", address: "12 Chime Avenue", clientRef: crypto.randomUUID(), items: [{ productId: rice.id, quantity: qty }], payment: "ONLINE" });
  const placed = await order(2);
  assert.equal(placed.status, 201);
  const { reference, authorizationUrl } = placed.body.payment;
  assert.match(authorizationUrl, /^https:\/\/checkout\.bachs\.io\/c\/chk_e2e_/);
  const made = bachs.seen.find((c) => c.path === "/v1/checkout-sessions");
  assert.deepEqual(made.body.pricing, { currency: "NGN", amount: "20000.00" });
  assert.deepEqual(made.body.transfer_data, { destination: "acct_e2e", amount: "19600.00" });
  assert.equal(made.account, undefined);
  const attempt = await prisma.paymentAttempt.findUnique({ where: { reference } });
  assert.equal(attempt.provider, "bachs");
  assert.equal(attempt.sellerShareKobo, 1_960_000n);
  const checkoutId = attempt.providerRef;

  // Not signed by Bachs: refused, nothing changes.
  assert.equal((await deliver(server, { type: "collection.succeeded", data: { reference } }, { key: "wrong" })).status, 401);
  assert.equal((await deliver(server, { type: "collection.succeeded", data: { reference } }, { t: Math.floor(Date.now() / 1000) - 3600 })).status, 401);
  // Signed but not paid at Bachs: the check with Bachs says so, still unpaid.
  assert.equal((await deliver(server, { type: "collection.succeeded", data: { reference, checkout_id: checkoutId } })).status, 200);
  assert.equal((await prisma.invoice.findFirst({ where: { shopId: shop.id, payOnline: true } })).status, "UNPAID");

  // The buyer's return page polls while it's still pending: each check answers "pending", never
  // "checking too often" (one look at Bachs per request, not a loop until the limit).
  for (let i = 0; i < 3; i++) {
    const waiting = await pub("GET", `/public/payments/${reference}`);
    assert.deepEqual([waiting.status, waiting.body.payment?.status], [200, "PENDING"]);
  }

  // Paid: the webhook settles it, once (delivered twice).
  bachs.pay(checkoutId);
  assert.equal((await deliver(server, { type: "collection.succeeded", data: { reference, checkout_id: checkoutId, amount: "20000.00", currency: "NGN" } })).status, 200);
  assert.equal((await deliver(server, { type: "checkout.completed", data: { reference, checkout_id: checkoutId } })).status, 200);
  const inv = await prisma.invoice.findFirst({ where: { shopId: shop.id, payOnline: true }, include: { payments: true } });
  assert.deepEqual([inv.status, inv.paymentMethod, inv.payments.length], ["PAID", "ONLINE", 1]);
  const settled = await prisma.paymentAttempt.findUnique({ where: { reference } });
  assert.deepEqual([settled.status, settled.chargeId, settled.channel], ["SUCCESS", `ch_${checkoutId}`, "card"]);

  // The buyer comes back from Bachs with ?checkout_id=: the return page finds the payment by it.
  const back = await pub("GET", `/public/payments/${checkoutId}`);
  assert.equal(back.status, 200);
  assert.deepEqual([back.body.payment.reference, back.body.payment.status, back.body.payment.providerRef], [reference, "SUCCESS", undefined]);

  // A payment that lands after its order was cancelled goes back to the buyer: the shop's share
  // is taken back from its account first, then the charge is refunded.
  const late = await order(1);
  const lateRef = late.body.payment.reference;
  const lateAttempt = await prisma.paymentAttempt.findUnique({ where: { reference: lateRef } });
  await prisma.invoice.update({ where: { id: lateAttempt.invoiceId }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  bachs.pay(lateAttempt.providerRef);
  assert.equal((await deliver(server, { type: "collection.succeeded", data: { reference: lateRef, checkout_id: lateAttempt.providerRef } })).status, 200);
  const refund = await prisma.refund.findFirst({ where: { reference: lateRef } });
  assert.deepEqual([refund.status, refund.providerRef, refund.amountKobo], ["PENDING", "rfnd_e2e", 1_000_000n]);
  const takeBack = bachs.seen.find((c) => c.path === "/v1/transfers");
  assert.deepEqual([takeBack.account, takeBack.body.destination, takeBack.body.amount], ["acct_e2e", "self", "9800.00"]);
  const sent = bachs.seen.find((c) => c.path === "/v1/refunds");
  assert.deepEqual([sent.body.charge_id, sent.body.amount], [`ch_${lateAttempt.providerRef}`, "10000.00"]);
  // Bachs says the money reached the buyer.
  assert.equal((await deliver(server, { type: "refund.paid", data: { refund_id: "rfnd_e2e", status: "success" } })).status, 200);
  assert.equal((await prisma.refund.findUnique({ where: { id: refund.id } })).status, "PROCESSED");

  // A payout saved with the provider used before has to be saved again before payments go on.
  await prisma.shopPayout.update({ where: { shopId: shop.id }, data: { provider: "paystack" } });
  assert.equal((await api("GET", `/shops/${shop.id}/payments`)).body.payout.needsUpdate, true);
  assert.equal((await order(1)).status, 400, "no online payment with an old payout account");
});

test("Bachs: shop account number from the owner's BVN, and transfers into it confirm sales", async (t) => {
  if (!(await ready(t))) return;
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const env = { ...process.env };
  process.env.BACHS_SECRET_KEY = "sk_sandbox_e2e";
  process.env.BACHS_WEBHOOK_SECRET = "whsec_e2e";
  delete process.env.PAYSTACK_SECRET_KEY;
  const bachs = fakeBachs();
  const server = await startServer();
  t.after(async () => {
    bachs.restore();
    process.env = env;
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada Obi", email: "ada.obi@example.com" } });
  const api = client(server, owner);
  const shop = (await api("POST", "/shops", { name: "Zz Bachs Shop", phone: "08000099951", type: "ONLINE" })).body.shop;
  await api("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "22222222222", consent: true });
  await api("PUT", `/shops/${shop.id}/payments/payout`, { bankCode: "058", accountNumber: "0123456789" });
  const ask = (body) => api("POST", `/shops/${shop.id}/payments/account`, body);
  const updates = () => bachs.seen.filter((c) => c.path === "/v1/accounts/acct_e2e");

  // The owner's BVN is needed, and one Bachs can't find is refused at once with nothing saved.
  assert.deepEqual([(await ask()).status, (await ask()).body.code], [400, "BVN_REQUIRED"]);
  const wrong = await ask({ bvn: "11111111111" });
  assert.deepEqual([wrong.status, wrong.body.code], [400, "BVN_REFUSED"]);
  assert.equal(await prisma.dedicatedAccount.count({ where: { shopId: shop.id } }), 0);

  // Accepted but still being checked: requested, no number yet.
  const first = await ask({ bvn: "222 2222 2223" });
  assert.deepEqual([first.status, first.body.account.accountNumber], [201, null]);
  const sent = updates().at(-1);
  assert.deepEqual(sent.body.capabilities, { ngn_virtual_accounts: { requested: true } });
  assert.deepEqual(sent.body.fields.persons[0], { first_name: "Ada", last_name: "Obi", bvn: "22222222223", relationship: { representative: true } });
  const row = await prisma.dedicatedAccount.findUnique({ where: { shopId: shop.id } });
  assert.equal(row.customerCode, "acct_e2e");
  assert.ok(!JSON.stringify(row).includes("22222222223"), "the BVN isn't kept");
  // Asking again only checks for the number; the BVN isn't sent again.
  assert.equal((await ask()).body.account.accountNumber, null);
  assert.equal(updates().length, 2);

  // Bachs turns it down: start again, and the owner hears why.
  assert.equal((await deliver(server, { type: "capability.updated", account: "acct_e2e", data: { account: "acct_e2e", capability: "virtual_accounts", status: "rejected" } })).status, 200);
  assert.equal(await prisma.dedicatedAccount.count({ where: { shopId: shop.id } }), 0);
  assert.ok(await prisma.notification.findFirst({ where: { userId: owner.id, type: "shop.account", title: { contains: "couldn't" } } }));

  // Sent again, then switched on: the number arrives by itself.
  await ask({ bvn: "22222222223" });
  bachs.va.active = true;
  assert.equal((await deliver(server, { type: "capability.updated", account: "acct_e2e", data: { account: "acct_e2e", capability: "virtual_accounts", status: "active" } })).status, 200);
  const ready_ = await prisma.dedicatedAccount.findUnique({ where: { shopId: shop.id } });
  assert.deepEqual([ready_.accountNumber, ready_.bankName, ready_.active], ["9028057706", "Nombank MFB", true]);
  assert.ok(await prisma.notification.findFirst({ where: { userId: owner.id, type: "shop.account", title: { contains: "ready" } } }));
  assert.equal((await ask({ bvn: "22222222223" })).status, 409);
  assert.equal((await api("GET", "/shops")).body.shops.find((s) => s.id === shop.id).shopAccount.accountNumber, "9028057706");

  // A ₦10,000 transfer sale into the Afia account, and the money landing.
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 1_000_000, quantity: 5 } });
  const sale = (await api("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: 1 }], paid: { method: "TRANSFER", toShopAccount: true } })).body.invoice;
  assert.equal(sale.toShopAccount, true);
  const landed = (charge, to = "9028057706") =>
    deliver(server, { type: "collection.succeeded", account: "acct_e2e", data: { charge_id: charge, checkout_id: null, reference: null, status: "SUCCEEDED", amount: "10000.00", currency: "NGN", payment_method_details: { type: "bank_transfer", bank_transfer: { sender_name: "NGOZI EZE", virtual_account: { id: "va_e2e", account_number: to, type: "permanent" } } } } });
  // Not known to Bachs (a made-up event): nothing recorded.
  assert.equal((await landed("ch_fake")).status, 200);
  assert.equal(await prisma.incomingTransfer.count({ where: { shopId: shop.id } }), 0);
  // Real, delivered twice: recorded once, the sale confirms by itself.
  bachs.deposits.set("ch_dep1", { id: "ch_dep1", amount: "10000.00", to: "9028057706" });
  assert.equal((await landed("ch_dep1")).status, 200);
  assert.equal((await landed("ch_dep1")).status, 200);
  const transfers = await prisma.incomingTransfer.findMany({ where: { shopId: shop.id } });
  assert.deepEqual(transfers.map((x) => [x.providerRef, x.amountKobo, x.senderName, x.invoiceId]), [["bachs:ch_dep1", 1_000_000n, "NGOZI EZE", sale.id]]);
  const confirmed = await prisma.invoice.findUnique({ where: { id: sale.id } });
  assert.ok(confirmed.transferConfirmedAt);
  assert.equal(bachs.seen.find((c) => c.path === "/v1/payments/ch_dep1").account, "acct_e2e");
  // Bachs says that money went to another number: ignored.
  bachs.deposits.set("ch_dep2", { id: "ch_dep2", amount: "10000.00", to: "9000000000" });
  await landed("ch_dep2");
  assert.equal(await prisma.incomingTransfer.count({ where: { shopId: shop.id } }), 1);
});
