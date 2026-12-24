const crypto = require("crypto");
const AppError = require("../../utils/AppError");

// Paystack, over its REST API. Every call has a timeout; errors become a 502 the buyer can retry.
const BASE = "https://api.paystack.co";
const TIMEOUT_MS = 15_000;

const secret = () => process.env.PAYSTACK_SECRET_KEY;

const call = async (method, path, body) => {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${secret()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`paystack ${method} ${path}:`, err.message);
    throw new AppError(502, "Couldn't reach the payment service. Try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status === false) {
    console.error(`paystack ${method} ${path} ${res.status}:`, json.message);
    // Paystack's messages are meant for merchants; pass on only the safe, useful ones.
    throw new AppError(res.status >= 500 ? 502 : 400, res.status >= 500 ? "The payment service had a problem. Try again." : json.message || "The payment service refused that");
  }
  return json.data;
};

// What a Paystack delivery means for Afia, in the shape checkout.handleWebhook understands.
// (The development test gateway sends the same shapes.)
const parsePaystackEvent = (event) => {
  const data = event?.data ?? {};
  if (event?.event === "charge.success" && data.reference) {
    // Money into a shop's own account number arrives as a charge with no attempt of ours behind it.
    return { kind: "payment", reference: String(data.reference), providerRef: null, deposit: data.channel === "dedicated_nuban" ? data : null };
  }
  if (event?.event === "dedicatedaccount.assign.success") return { kind: "accountAssigned", data };
  if ((event?.event === "refund.processed" || event?.event === "refund.failed") && data.id != null) {
    return { kind: "refund", providerRef: String(data.id), status: event.event === "refund.processed" ? "PROCESSED" : "FAILED" };
  }
  return null;
};

module.exports = {
  name: "paystack",
  parsePaystackEvent,

  listBanks: async () => (await call("GET", "/bank?country=nigeria&perPage=200")).map((b) => ({ code: b.code, name: b.name })),

  resolveAccount: async (accountNumber, bankCode) =>
    (await call("GET", `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`)).account_name,

  // Creates the shop's subaccount the first time, or points it at a new bank. Returns its code.
  savePayout: async ({ code, shopName, bankCode, accountNumber, percentage }) => {
    if (code) {
      await call("PUT", `/subaccount/${encodeURIComponent(code)}`, { business_name: shopName, settlement_bank: bankCode, account_number: accountNumber });
      return code;
    }
    return (await call("POST", "/subaccount", { business_name: shopName, settlement_bank: bankCode, account_number: accountNumber, percentage_charge: percentage })).subaccount_code;
  },

  // Starts a payment. The shop's subaccount receives it; Afia's share (if any) is taken by Paystack.
  initialize: async ({ reference, amountKobo, email, payoutCode, feeKobo, returnUrl, metadata }) => {
    const data = await call("POST", "/transaction/initialize", {
      reference,
      amount: amountKobo,
      email,
      subaccount: payoutCode,
      bearer: "subaccount",
      ...(feeKobo > 0 && { transaction_charge: feeKobo }),
      callback_url: returnUrl,
      metadata,
    });
    return { authorizationUrl: data.authorization_url, providerRef: null, sellerShareKobo: null };
  },

  // The truth about a payment, straight from Paystack.
  verify: async ({ reference }) => {
    const d = await call("GET", `/transaction/verify/${encodeURIComponent(reference)}`);
    return { status: d.status === "success" ? "SUCCESS" : d.status === "failed" ? "FAILED" : d.status === "abandoned" ? "ABANDONED" : "PENDING", amountKobo: d.amount, channel: d.channel, paidAt: d.paid_at ? new Date(d.paid_at) : null, chargeId: null };
  },

  refund: async ({ reference, amountKobo }) => {
    const d = await call("POST", "/refund", { transaction: reference, amount: amountKobo });
    return { providerRef: String(d.id ?? ""), status: d.status === "processed" ? "PROCESSED" : "PENDING" };
  },

  // A shop's own account number: a Paystack customer for the shop, then a dedicated account.
  createDedicatedAccount: async ({ email, firstName, lastName, phone, subaccount }) => {
    const customer = await call("POST", "/customer", { email, first_name: firstName, last_name: lastName, phone });
    const dva = await call("POST", "/dedicated_account", { customer: customer.customer_code, preferred_bank: process.env.PAYSTACK_DVA_BANK || "wema-bank", subaccount });
    return {
      customerCode: customer.customer_code,
      accountNumber: dva?.account_number ?? null,
      accountName: dva?.account_name ?? null,
      bankName: dva?.bank?.name ?? null,
      active: Boolean(dva?.active),
    };
  },

  // Webhooks are signed with the secret key (HMAC SHA-512 of the raw body).
  verifySignature: (rawBody, header) => {
    const signature = header("x-paystack-signature");
    if (!signature || !rawBody) return false;
    const expected = crypto.createHmac("sha512", secret()).update(rawBody).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },

  parseEvent: parsePaystackEvent,
};
