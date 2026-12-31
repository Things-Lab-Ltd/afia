const crypto = require("crypto");
const AppError = require("../../utils/AppError");
const { nairaString, koboFromNaira } = require("../../utils/money");

// Bachs (docs.bachs.io), over its REST API, set up as a Connect marketplace:
// - each shop gets a connected account that only receives money and pays it out (Afia answers for it);
// - the buyer pays Afia, and the checkout names the shop's account with its share (a destination
//   charge). Bachs moves the share at once and pays the shop out every evening;
// - Bachs's processing fee comes out of what Afia keeps, so Afia keeps back enough to cover it.
// Money is a decimal naira string at Bachs ("10000.00"); Afia keeps kobo everywhere else.

const TIMEOUT_MS = 15_000;
const secret = () => process.env.BACHS_SECRET_KEY;
const base = () => (process.env.BACHS_BASE_URL || (String(secret()).startsWith("sk_live_") ? "https://api.bachs.io" : "https://sandbox-api.bachs.io")).replace(/\/$/, "");

// Bachs takes its fee from Afia's part of each sale: at most 2% (cards; transfers and OPay are 1.5%),
// never more than ₦2,000. Afia keeps that back from the shop's share, as the shop paid Paystack's fee.
const RESERVE_BPS = () => {
  const n = Number(process.env.BACHS_FEE_RESERVE_BPS ?? 200);
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : 200;
};
const RESERVE_CAP_KOBO = 200_000;
const feeReserveKobo = (amountKobo) => Math.min(Math.ceil((amountKobo * RESERVE_BPS()) / 10_000), RESERVE_CAP_KOBO);

// The shop's share of a payment: the amount less Afia's own fee and the reserve for Bachs's fee.
const sellerShareKobo = (amountKobo, afiaFeeKobo = 0) => Math.max(0, amountKobo - afiaFeeKobo - feeReserveKobo(amountKobo));

// allow: statuses handed back as { status, json } instead of thrown (e.g. 403 "not switched on yet").
const call = async (method, path, { body, account, idempotencyKey, allow = [] } = {}) => {
  let res;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secret()}`,
        Accept: "application/json",
        ...(body && { "Content-Type": "application/json" }),
        // Acting as a shop's connected account (its balance, its payout banks).
        ...(account && { "X-Account-Id": account }),
        ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`bachs ${method} ${path}:`, err.message);
    throw new AppError(502, "Couldn't reach the payment service. Try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (allow.includes(res.status)) return { status: res.status, json };
  if (!res.ok) {
    console.error(`bachs ${method} ${path} ${res.status}:`, json.error_code, json.detail);
    if (res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 409 || res.status === 429) {
      // Our key, our setup, or a busy moment: nothing the seller or buyer can fix by retyping.
      throw new AppError(502, "The payment service had a problem. Try again.");
    }
    const err = new AppError(400, typeof json.detail === "string" ? json.detail : "The payment service refused that");
    err.providerCode = json.error_code;
    throw err;
  }
  return json;
};

const CHANNELS = { CARD: "card", NGN_CARD: "card", NGN_BANK_TRANSFER: "bank_transfer", NGN_OPAY: "opay" };
// How the buyer paid. Bachs names it on the charge (NGN_CARD, NGN_BANK_TRANSFER, ...).
const channelOf = (m) => (m ? (CHANNELS[m] ?? String(m).toLowerCase()) : null);

// The shop's own account number (a Bachs virtual account on the shop's connected account). Money
// sent to it lands in the shop's balance and goes out with the evening payout like any other sale.
const readVirtualAccount = async (account) => {
  const r = await call("POST", "/v1/virtual-accounts", { account, idempotencyKey: `afia-va-${account}`, body: { currency: "NGN" }, allow: [403] });
  // 403: the capability isn't active yet (Bachs is still checking the BVN). capability.updated says when.
  if (r.status === 403) return { customerCode: account, accountNumber: null, accountName: null, bankName: null, active: false };
  return { customerCode: account, accountNumber: r.account_number ?? null, accountName: r.account_name ?? null, bankName: r.bank_name ?? null, active: r.status === "active" };
};

// Bachs's verdict on the BVN, when it gives one straight away.
const BVN_REFUSED = {
  verification_failed_id_number_match: "Our payment partner couldn't find that BVN. Check the 11 digits and try again.",
  verification_failed_name_match: "The name on that BVN doesn't match the shop owner's name. Use the owner's own BVN.",
  identity_check_failed: "Our payment partner couldn't confirm that BVN. Check it and try again.",
};
const bvnRefusal = (account) => {
  for (const e of account?.requirements?.errors ?? []) if (String(e.field ?? e.requirement ?? "").includes("bvn") || BVN_REFUSED[e.code]) return BVN_REFUSED[e.code] ?? "Our payment partner couldn't confirm that BVN. Check it and try again.";
  return null;
};

module.exports = {
  name: "bachs",
  sellerShareKobo,
  feeReserveKobo,

  listBanks: async () => ((await call("GET", "/v1/reference/banks?country=NG")).banks ?? []).map((b) => ({ code: String(b.code), name: String(b.name).replace(/&amp;/g, "&") })),

  // The holder's name as the bank gives it, or null when the bank doesn't know the number.
  resolveAccount: async (accountNumber, bankCode) => {
    const r = await call("POST", "/v1/misc/bank-accounts/resolve", { body: { account_number: accountNumber, bank_code: bankCode, country: "NG" } });
    return r.resolved ? r.account_name ?? null : null;
  },

  // Opens the shop's connected account the first time (payouts only, paid out every evening), then
  // makes this bank the one it's paid to. Returns the account id to keep.
  savePayout: async ({ code, shopId, shopName, owner, bankCode, accountNumber }) => {
    let account = code;
    if (!account) {
      if (!owner.email) throw new AppError(400, "Add your email first (Store → Login & security). Our payment partner sends your payout notices there.");
      const [firstName, ...rest] = (owner.name || shopName).trim().split(/\s+/);
      const created = await call("POST", "/v1/accounts", {
        idempotencyKey: `afia-shop-${shopId}`,
        body: {
          contact_email: owner.email,
          display_name: shopName.slice(0, 100),
          first_name: firstName,
          last_name: rest.join(" ") || firstName,
          country: "NG",
          entity_type: "individual",
          capabilities: { payouts: { requested: true } },
          responsibilities: { losses: { collector: "platform" } },
          dashboard: "none",
        },
      });
      account = created.id;
      // Everything that settled that day goes to the shop's bank at 5pm Lagos time.
      await call("POST", "/v1/balance_settings", {
        account,
        body: { schedule_by_currency: { NGN: { interval: "daily", anchor_hour_utc: 16 } } },
      });
    }
    const dest = await call("POST", "/v1/payouts/destinations", {
      account,
      idempotencyKey: `afia-dest-${shopId}-${bankCode}-${accountNumber}`,
      body: { type: "bank_account", currency: "NGN", bank_code: bankCode, account_number: accountNumber },
    });
    await call("PATCH", `/v1/payouts/destinations/${encodeURIComponent(dest.id)}`, { account, body: { is_default: true } });
    return account;
  },

  // Asks for the shop's account number: the owner's BVN goes to Bachs (Afia doesn't keep it) with
  // the request for the capability, then the number is made at once or once Bachs has checked it.
  // resume: the BVN was sent before; only ask for the number again.
  createDedicatedAccount: async ({ subaccount, firstName, lastName, bvn, resume }) => {
    if (!resume) {
      const updated = await call("POST", `/v1/accounts/${encodeURIComponent(subaccount)}`, {
        body: {
          capabilities: { ngn_virtual_accounts: { requested: true } },
          fields: { persons: [{ first_name: firstName, last_name: lastName, bvn, relationship: { representative: true } }] },
        },
      });
      const refused = bvnRefusal(updated);
      if (refused) throw new AppError(400, refused, { bvn: refused }, "BVN_REFUSED");
    }
    return readVirtualAccount(subaccount);
  },
  readVirtualAccount,

  // A deposit into a shop's number, read back from Bachs (the webhook is only a hint). Null when it
  // isn't a settled naira deposit into that number.
  readDeposit: async ({ chargeId, account, accountNumber }) => {
    let r = await call("GET", `/v1/payments/${encodeURIComponent(chargeId)}`, { account, allow: [404] });
    if (r.status === 404) r = await call("GET", `/v1/payments/${encodeURIComponent(chargeId)}`, { allow: [404] });
    if (r.status === 404) return null;
    const bt = r.payment_method_details?.bank_transfer ?? {};
    if (String(r.status).toLowerCase() !== "succeeded" || r.currency !== "NGN") return null;
    if (accountNumber && bt.virtual_account?.account_number && String(bt.virtual_account.account_number) !== String(accountNumber)) return null;
    return {
      amountKobo: koboFromNaira(r.amount),
      paidAt: r.completed_at ? new Date(r.completed_at) : null,
      senderName: bt.sender_name ?? null,
      senderBank: bt.sender_bank ?? null,
      narration: bt.narration ?? r.narration ?? null,
    };
  },

  // Starts a payment on Bachs's hosted checkout. The shop's account gets its share when it settles.
  initialize: async ({ reference, amountKobo, email, name, payoutCode, feeKobo, returnUrl, cancelUrl, metadata }) => {
    const share = sellerShareKobo(amountKobo, feeKobo);
    const data = await call("POST", "/v1/checkout-sessions", {
      idempotencyKey: reference,
      body: {
        pricing: { currency: "NGN", amount: nairaString(amountKobo) },
        transfer_data: { destination: payoutCode, amount: nairaString(share) },
        reference,
        ...(email && { customer: { email, ...(name && { name: String(name).slice(0, 100) }) } }),
        success_url: returnUrl,
        cancel_url: cancelUrl,
        expires_in_minutes: 30,
        metadata,
      },
    });
    return { authorizationUrl: data.checkout_url, providerRef: data.checkout_id, sellerShareKobo: share };
  },

  // The truth about a payment, straight from Bachs, by its checkout.
  verify: async ({ providerRef }) => {
    if (!providerRef) return { status: "PENDING", amountKobo: 0, channel: null, paidAt: null, chargeId: null };
    const d = await call("GET", `/v1/checkout-sessions/${encodeURIComponent(providerRef)}`);
    const charge = d.charge ?? null;
    const paid = d.status === "completed" || d.payment_status === "succeeded" || ["succeeded", "accepted", "overpaid"].includes(charge?.status);
    const status = paid
      ? "SUCCESS"
      : d.status === "expired" || d.status === "cancelled"
        ? "ABANDONED"
        : d.payment_status === "failed" || charge?.status === "failed"
          ? "FAILED"
          : "PENDING";
    // Only naira counts; anything else reads as nothing paid, so the amount check refuses it.
    const amount = paid && (charge?.currency ?? d.currency) === "NGN" ? koboFromNaira(charge?.amount_paid ?? charge?.amount ?? d.amount) : 0;
    return {
      status,
      amountKobo: amount,
      channel: channelOf(charge?.payment_method ?? d.payment_method),
      paidAt: d.completed_at ? new Date(d.completed_at) : null,
      chargeId: charge?.payment_id ?? null,
    };
  },

  // Gives a buyer their money back. The buyer paid Afia, so Bachs takes the refund from Afia's
  // balance: first take the shop's part of it back from the shop's account (it can't be once it's
  // paid out; then nothing is sent and Afia sorts it out by hand).
  refund: async ({ refundId, chargeId, amountKobo, paymentKobo, sellerShareKobo: share, payoutCode }) => {
    if (!chargeId) throw new AppError(400, "This payment has no charge to refund");
    const takeBack = share && paymentKobo ? Math.floor((Number(share) * amountKobo) / Number(paymentKobo)) : 0;
    if (takeBack > 0 && payoutCode) {
      await call("POST", "/v1/transfers", {
        account: payoutCode,
        idempotencyKey: `afia-takeback-${refundId}`,
        body: { destination: "self", amount: nairaString(takeBack), currency: "NGN", description: `Refund ${refundId}` },
      });
    }
    const r = await call("POST", "/v1/refunds", {
      idempotencyKey: `afia-refund-${refundId}`,
      body: { charge_id: chargeId, reference: `afia-refund-${refundId}`, amount: nairaString(amountKobo), reason: "Refund from Afia" },
    });
    return { providerRef: String(r.refund_id ?? ""), status: r.status === "success" || r.status === "succeeded" ? "PROCESSED" : r.status === "failed" ? "FAILED" : "PENDING" };
  },

  // Webhooks are signed per endpoint: HMAC SHA-256 of "{timestamp}.{raw body}", in
  // X-Bachs-Signature-V2 ("t=...,v1=...,v1=..." while a secret rotates) or the older pair of headers.
  verifySignature: (rawBody, header) => {
    const key = process.env.BACHS_WEBHOOK_SECRET;
    if (!key || !rawBody) return false;
    let timestamp = null;
    let signatures = [];
    const v2 = header("x-bachs-signature-v2");
    if (v2) {
      for (const part of String(v2).split(",")) {
        const [k, v] = part.split("=", 2).map((x) => x?.trim());
        if (k === "t") timestamp = v;
        if (k === "v1" && v) signatures.push(v);
      }
    } else {
      timestamp = header("x-bachs-timestamp");
      if (header("x-bachs-signature")) signatures = [String(header("x-bachs-signature"))];
    }
    const t = Number(timestamp);
    if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300 || !signatures.length) return false;
    const expected = Buffer.from(crypto.createHmac("sha256", key).update(`${timestamp}.`).update(rawBody).digest("hex"));
    return signatures.some((s) => {
      const b = Buffer.from(s);
      return b.length === expected.length && crypto.timingSafeEqual(b, expected);
    });
  },

  // What a delivery means for Afia, in the shape checkout.handleWebhook understands.
  parseEvent: (event) => {
    const data = event?.data ?? {};
    // Money into a shop's account number: a collection with no checkout, into a permanent number.
    const va = data.payment_method_details?.bank_transfer?.virtual_account;
    const deposit = event?.type === "collection.succeeded" && !data.checkout_id && data.charge_id && va?.account_number && va.type !== "one_time";
    switch (deposit ? "collection.succeeded:deposit" : event?.type) {
      case "checkout.completed":
      case "checkout.expired":
      case "collection.succeeded":
      case "collection.failed":
      case "collection.underpaid":
        if (!data.reference && !data.checkout_id) return null;
        return { kind: "payment", reference: data.reference ? String(data.reference) : null, providerRef: data.checkout_id ? String(data.checkout_id) : null };
      case "collection.succeeded:deposit": {
        const bt = data.payment_method_details?.bank_transfer ?? {};
        return {
          kind: "deposit",
          deposit: {
            provider: "bachs",
            chargeId: String(data.charge_id),
            account: String(event.account ?? event.organization_id ?? ""),
            accountNumber: String(bt.virtual_account.account_number),
          },
        };
      }
      case "capability.updated":
        // Still the old name in this event ("virtual_accounts"); the new one too, for when it's fixed.
        if (!["virtual_accounts", "ngn_virtual_accounts"].includes(data.capability)) return null;
        return { kind: "accountCapability", account: String(data.account ?? event.account ?? event.organization_id ?? ""), status: String(data.status ?? "") };
      case "refund.paid":
      case "refund.failed":
        return data.refund_id ? { kind: "refund", providerRef: String(data.refund_id), status: event.type === "refund.paid" ? "PROCESSED" : "FAILED" } : null;
      default:
        return null;
    }
  },
};
