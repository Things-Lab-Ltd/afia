const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { nairaString, koboFromNaira } = require("../src/utils/money");
const bachs = require("../src/modules/payments/bachs");

// Bachs's API is faked: each test lists the responses, and we look at what was sent.
let calls;
let replies;
const realFetch = global.fetch;
const env = { ...process.env };

beforeEach(() => {
  calls = [];
  replies = [];
  process.env.BACHS_SECRET_KEY = "sk_sandbox_test";
  process.env.BACHS_WEBHOOK_SECRET = "whsec_test";
  delete process.env.BACHS_BASE_URL;
  delete process.env.BACHS_FEE_RESERVE_BPS;
  global.fetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const r = replies.shift() ?? { status: 200, body: {} };
    return { ok: r.status < 400, status: r.status, json: async () => r.body };
  };
});
afterEach(() => {
  global.fetch = realFetch;
  process.env = { ...env };
});

test("naira strings and kobo convert exactly", () => {
  assert.equal(nairaString(1_000_000), "10000.00");
  assert.equal(nairaString(1_050_050), "10500.50");
  assert.equal(nairaString(5), "0.05");
  assert.equal(koboFromNaira("10000.00"), 1_000_000);
  assert.equal(koboFromNaira("10500.5"), 1_050_050);
  assert.equal(koboFromNaira("29"), 2_900);
  assert.throws(() => koboFromNaira("1,000"));
  assert.throws(() => koboFromNaira("1.005"));
});

test("the shop's share keeps back Afia's fee and enough for Bachs's (2%, at most ₦2,000)", () => {
  assert.equal(bachs.sellerShareKobo(1_000_000), 980_000); // ₦10,000 → ₦200 kept back
  assert.equal(bachs.sellerShareKobo(1_000_000, 50_000), 930_000); // and Afia's ₦500
  assert.equal(bachs.sellerShareKobo(50_000_000), 49_800_000); // ₦500,000: capped at ₦2,000
  process.env.BACHS_FEE_RESERVE_BPS = "150";
  assert.equal(bachs.sellerShareKobo(1_000_000), 985_000);
});

test("sandbox or live from the key", async () => {
  replies.push({ status: 200, body: { banks: [{ code: "058", name: "GTBank" }] } });
  assert.deepEqual(await bachs.listBanks(), [{ code: "058", name: "GTBank" }]);
  assert.match(calls[0].url, /^https:\/\/sandbox-api\.bachs\.io\/v1\/reference\/banks\?country=NG$/);
  process.env.BACHS_SECRET_KEY = "sk_live_x";
  replies.push({ status: 200, body: { banks: [] } });
  await bachs.listBanks();
  assert.match(calls[1].url, /^https:\/\/api\.bachs\.io\//);
});

test("an account number the bank doesn't know resolves to nothing", async () => {
  replies.push({ status: 200, body: { resolved: false, account_name: null, message: "Not found" } });
  assert.equal(await bachs.resolveAccount("0123456789", "058"), null);
  replies.push({ status: 200, body: { resolved: true, account_name: "ADA OKAFOR" } });
  assert.equal(await bachs.resolveAccount("0123456789", "058"), "ADA OKAFOR");
  assert.deepEqual(calls[1].body, { account_number: "0123456789", bank_code: "058", country: "NG" });
});

test("a checkout names the shop's account and its share, as Afia (no X-Account-Id)", async () => {
  replies.push({ status: 201, body: { checkout_id: "chk_1", checkout_url: "https://checkout.bachs.io/c/x", status: "open" } });
  const r = await bachs.initialize({
    reference: "afia_abc",
    amountKobo: 1_000_000,
    email: "2348031234567@buyers.afia.ng",
    name: "Ngozi",
    payoutCode: "acct_shop",
    feeKobo: 0,
    returnUrl: "https://afia.ng/pay/return",
    cancelUrl: "https://afia.ng/pay/return?reference=afia_abc",
    metadata: { invoiceId: "inv1" },
  });
  assert.deepEqual(r, { authorizationUrl: "https://checkout.bachs.io/c/x", providerRef: "chk_1", sellerShareKobo: 980_000 });
  const c = calls[0];
  assert.equal(c.method, "POST");
  assert.match(c.url, /\/v1\/checkout-sessions$/);
  assert.equal(c.headers["X-Account-Id"], undefined);
  assert.equal(c.headers["Idempotency-Key"], "afia_abc");
  assert.equal(c.headers.Authorization, "Bearer sk_sandbox_test");
  assert.deepEqual(c.body.pricing, { currency: "NGN", amount: "10000.00" });
  assert.deepEqual(c.body.transfer_data, { destination: "acct_shop", amount: "9800.00" });
  assert.equal(c.body.reference, "afia_abc");
  assert.equal(c.body.expires_in_minutes, 30);
});

test("verify reads the checkout: paid, given up, or still open", async () => {
  replies.push({
    status: 200,
    body: { checkout_id: "chk_1", status: "completed", payment_status: "succeeded", amount: "10000.00", currency: "NGN", payment_method: null, completed_at: "2026-12-24T10:00:00.000Z", charge: { payment_id: "ch_9", status: "succeeded", amount: "10000.00", amount_paid: "10000.00", currency: "NGN", payment_method: "NGN_BANK_TRANSFER" } },
  });
  assert.deepEqual(await bachs.verify({ reference: "afia_abc", providerRef: "chk_1" }), {
    status: "SUCCESS",
    amountKobo: 1_000_000,
    channel: "bank_transfer",
    paidAt: new Date("2026-12-24T10:00:00.000Z"),
    chargeId: "ch_9",
  });
  replies.push({ status: 200, body: { checkout_id: "chk_2", status: "expired", payment_status: null, amount: "10000.00", currency: "NGN", charge: null } });
  assert.equal((await bachs.verify({ providerRef: "chk_2" })).status, "ABANDONED");
  replies.push({ status: 200, body: { checkout_id: "chk_3", status: "open", payment_status: "processing", amount: "10000.00", currency: "NGN", charge: null } });
  assert.equal((await bachs.verify({ providerRef: "chk_3" })).status, "PENDING");
  // Paid in another currency: counts as nothing, so the amount check refuses it.
  replies.push({ status: 200, body: { checkout_id: "chk_4", status: "completed", payment_status: "succeeded", amount: "10.00", currency: "USD", charge: { payment_id: "ch_1", status: "succeeded", amount: "10.00", currency: "USD" } } });
  assert.equal((await bachs.verify({ providerRef: "chk_4" })).amountKobo, 0);
  // No checkout id yet: nothing to ask.
  const n = calls.length;
  assert.equal((await bachs.verify({ reference: "afia_x", providerRef: null })).status, "PENDING");
  assert.equal(calls.length, n);
});

test("a refund takes the shop's part back first, then refunds the charge", async () => {
  replies.push({ status: 201, body: { id: "tr_1", status: "paid" } });
  replies.push({ status: 201, body: { refund_id: "rfnd_1", status: "processing" } });
  const r = await bachs.refund({ refundId: "r1", chargeId: "ch_9", amountKobo: 500_000, paymentKobo: 1_000_000, sellerShareKobo: 980_000, payoutCode: "acct_shop" });
  assert.deepEqual(r, { providerRef: "rfnd_1", status: "PENDING" });
  assert.match(calls[0].url, /\/v1\/transfers$/);
  assert.equal(calls[0].headers["X-Account-Id"], "acct_shop");
  assert.deepEqual(calls[0].body, { destination: "self", amount: "4900.00", currency: "NGN", description: "Refund r1" });
  assert.match(calls[1].url, /\/v1\/refunds$/);
  assert.equal(calls[1].headers["X-Account-Id"], undefined);
  assert.equal(calls[1].body.charge_id, "ch_9");
  assert.equal(calls[1].body.amount, "5000.00");
});

test("a refund the shop's balance can't cover sends nothing to the buyer", async () => {
  replies.push({ status: 400, body: { error_code: "INSUFFICIENT_BALANCE", detail: "Insufficient balance" } });
  await assert.rejects(bachs.refund({ refundId: "r2", chargeId: "ch_9", amountKobo: 1_000_000, paymentKobo: 1_000_000, sellerShareKobo: 980_000, payoutCode: "acct_shop" }));
  assert.equal(calls.length, 1);
});

test("first payout setup opens the shop's account, pays it out daily and saves the bank", async () => {
  await assert.rejects(bachs.savePayout({ code: null, shopId: "s1", shopName: "Ada Fabrics", owner: { name: "Ada Okafor", email: null }, bankCode: "058", accountNumber: "0000000001" }), /email/);
  assert.equal(calls.length, 0);
  replies.push({ status: 201, body: { id: "acct_new" } }, { status: 200, body: {} }, { status: 201, body: { id: "pd_1" } }, { status: 200, body: {} });
  const code = await bachs.savePayout({ code: null, shopId: "s1", shopName: "Ada Fabrics", owner: { name: "Ada Okafor", email: "ada@example.com" }, bankCode: "058", accountNumber: "0000000001" });
  assert.equal(code, "acct_new");
  assert.deepEqual(calls.map((c) => `${c.method} ${new URL(c.url).pathname} ${c.headers["X-Account-Id"] ?? "-"}`), [
    "POST /v1/accounts -",
    "POST /v1/balance_settings acct_new",
    "POST /v1/payouts/destinations acct_new",
    "PATCH /v1/payouts/destinations/pd_1 acct_new",
  ]);
  assert.deepEqual(calls[0].body.capabilities, { payouts: { requested: true } });
  assert.deepEqual(calls[0].body.responsibilities, { losses: { collector: "platform" } });
  assert.equal(calls[0].body.first_name, "Ada");
  assert.equal(calls[0].body.last_name, "Okafor");
  assert.deepEqual(calls[2].body, { type: "bank_account", currency: "NGN", bank_code: "058", account_number: "0000000001" });
  assert.deepEqual(calls[3].body, { is_default: true });
});

test("changing the bank later only adds it and makes it the default", async () => {
  replies.push({ status: 201, body: { id: "pd_2" } }, { status: 200, body: {} });
  assert.equal(await bachs.savePayout({ code: "acct_old", shopId: "s1", shopName: "Ada Fabrics", owner: {}, bankCode: "044", accountNumber: "0000000002" }), "acct_old");
  assert.deepEqual(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`), ["POST /v1/payouts/destinations", "PATCH /v1/payouts/destinations/pd_2"]);
});

test("Bachs errors: a refusal says why; our key or setup failing doesn't leak", async () => {
  replies.push({ status: 400, body: { error_code: "VALIDATION_ERROR", detail: "Amount too small" } });
  await assert.rejects(bachs.listBanks(), (e) => e.status === 400 && e.message === "Amount too small");
  replies.push({ status: 401, body: { error_code: "UNAUTHORIZED", detail: "Invalid API key" } });
  await assert.rejects(bachs.listBanks(), (e) => e.status === 502 && !/key/i.test(e.message));
});

const sign = (body, t = Math.floor(Date.now() / 1000), key = "whsec_test") => ({ t, sig: crypto.createHmac("sha256", key).update(`${t}.${body}`).digest("hex") });
const headers = (h) => (name) => h[name.toLowerCase()];

test("webhook signatures: V2 (any v1 during a rotation), the older pair, and nothing stale or forged", () => {
  const body = JSON.stringify({ id: "evt_1", type: "collection.succeeded", data: {} });
  const raw = Buffer.from(body);
  const { t, sig } = sign(body);
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-signature-v2": `t=${t},v1=${sig}` })), true);
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-signature-v2": `t=${t},v1=${"0".repeat(64)},v1=${sig}` })), true);
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-timestamp": String(t), "x-bachs-signature": sig })), true);
  assert.equal(bachs.verifySignature(Buffer.from(body + " "), headers({ "x-bachs-signature-v2": `t=${t},v1=${sig}` })), false);
  const old = sign(body, t - 600);
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-signature-v2": `t=${old.t},v1=${old.sig}` })), false);
  const forged = sign(body, t, "someone-else");
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-signature-v2": `t=${t},v1=${forged.sig}` })), false);
  assert.equal(bachs.verifySignature(raw, headers({})), false);
  delete process.env.BACHS_WEBHOOK_SECRET;
  assert.equal(bachs.verifySignature(raw, headers({ "x-bachs-signature-v2": `t=${t},v1=${sig}` })), false);
});

test("webhook events Afia acts on", () => {
  assert.deepEqual(bachs.parseEvent({ type: "collection.succeeded", data: { reference: "afia_abc", checkout_id: "chk_1" } }), { kind: "payment", reference: "afia_abc", providerRef: "chk_1" });
  assert.deepEqual(bachs.parseEvent({ type: "checkout.expired", data: { reference: null, checkout_id: "chk_1" } }), { kind: "payment", reference: null, providerRef: "chk_1" });
  assert.deepEqual(bachs.parseEvent({ type: "refund.paid", data: { refund_id: "rfnd_1" } }), { kind: "refund", providerRef: "rfnd_1", status: "PROCESSED" });
  assert.deepEqual(bachs.parseEvent({ type: "refund.failed", data: { refund_id: "rfnd_1" } }), { kind: "refund", providerRef: "rfnd_1", status: "FAILED" });
  // A deposit with no checkout of ours, and events Afia doesn't use.
  assert.equal(bachs.parseEvent({ type: "collection.succeeded", data: { reference: null, checkout_id: null } }), null);
  assert.equal(bachs.parseEvent({ type: "payout.paid", data: {} }), null);
});

test("which provider runs: Bachs when its key is set, Paystack only when asked for", () => {
  const { gateway } = require("../src/modules/payments/gateway");
  process.env.PAYSTACK_SECRET_KEY = "sk_test_p";
  assert.equal(gateway().name, "bachs");
  process.env.PAYMENT_PROVIDER = "paystack";
  assert.equal(gateway().name, "paystack");
  delete process.env.BACHS_SECRET_KEY;
  delete process.env.PAYMENT_PROVIDER;
  assert.equal(gateway().name, "paystack");
  delete process.env.PAYSTACK_SECRET_KEY;
  process.env.NODE_ENV = "development";
  assert.equal(gateway().name, "test");
  process.env.NODE_ENV = "production";
  assert.equal(gateway(), null);
});
