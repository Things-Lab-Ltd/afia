const crypto = require("crypto");
const { parsePaystackEvent } = require("./paystack");

// Stands in for the payment provider in development (no keys). The buyer lands on our own "test
// payment" page and chooses pay or fail. Refused in production: see gateway.js.
// Its webhooks have Paystack's shape, signed with a dev-only secret.
const results = new Map();
const sign = (rawBody) => crypto.createHmac("sha512", "afia-test-webhook").update(rawBody).digest("hex");

module.exports = {
  name: "test",
  listBanks: async () => [
    { code: "058", name: "GTBank (test)" },
    { code: "044", name: "Access Bank (test)" },
    { code: "999", name: "Test Bank" },
  ],
  resolveAccount: async (accountNumber) => (accountNumber === "0000000000" ? null : "TEST ACCOUNT HOLDER"),
  savePayout: async ({ code }) => code || `ACCT_test_${crypto.randomBytes(6).toString("hex")}`,
  initialize: async ({ reference, returnUrl }) => ({
    authorizationUrl: `${returnUrl.split("/pay/")[0]}/pay/test/${encodeURIComponent(reference)}`,
    providerRef: null,
    sellerShareKobo: null,
  }),
  setResult: (reference, status, amountKobo) => results.set(reference, { status, amountKobo }),
  verify: async ({ reference }) => {
    const r = results.get(reference);
    return { status: r?.status ?? "PENDING", amountKobo: r?.amountKobo ?? 0, channel: "test", paidAt: r?.status === "SUCCESS" ? new Date() : null, chargeId: null };
  },
  refund: async () => ({ providerRef: `rf_test_${crypto.randomBytes(4).toString("hex")}`, status: "PROCESSED" }),
  createDedicatedAccount: async () => ({
    customerCode: `CUS_test_${crypto.randomBytes(6).toString("hex")}`,
    accountNumber: `99${String(crypto.randomInt(0, 1e8)).padStart(8, "0")}`,
    accountName: "AFIA/TEST SHOP",
    bankName: "Test Bank",
    active: true,
  }),
  verifySignature: (rawBody, header) => header("x-paystack-signature") === sign(rawBody),
  parseEvent: parsePaystackEvent,
  sign,
};
