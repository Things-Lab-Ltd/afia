const AppError = require("../../utils/AppError");

// Identity checks through Prembly (IdentityPass). Set PREMBLY_API_KEY (the secret key: live_sk_… for
// real checks, test_sk_… for Prembly's sandbox) and checks run on their own. Without it, development
// uses a test provider and production sends each request to Afia to check by hand.
// Checked against docs.prembly.com (December 2026):
//   Host https://api.prembly.com for live and sandbox alike; the key decides which. Header X-API-Key.
//   NIN  POST /api/v1/verification/api/nin/          { number_nin }
//   BVN  POST /api/v1/verification/api/bvn_basic/    { number }
//   CAC  POST /api/v1/verification/api/cac_advance/  { rc_number, company_type: RC | BN | IT }
//   response_code "00" found, "01" no record, "02" source down, "04" wallet low, "05" bad request.
// The paths can be changed without a deploy (PREMBLY_NIN_PATH, PREMBLY_BVN_PATH, PREMBLY_CAC_PATH)
// in case Prembly moves them. The record sits in `data` (or nin_data / bvn_data on older versions)
// and names come back in more than one spelling, so they're read defensively.
//
// lookup({ kind, number, companyType }) returns one of:
//   { found: false }
//   { found: true, firstName, lastName, providerRef }   (NIN, BVN: Afia compares the names itself;
//                                                         both null when the record had no names)
//   { found: true, businessName, providerRef }         (CAC)

const base = () => (process.env.PREMBLY_BASE_URL || "https://api.prembly.com").replace(/\/+$/, "");
const PATHS = {
  NIN: () => process.env.PREMBLY_NIN_PATH || "/api/v1/verification/api/nin/",
  BVN: () => process.env.PREMBLY_BVN_PATH || "/api/v1/verification/api/bvn_basic/",
  CAC: () => process.env.PREMBLY_CAC_PATH || "/api/v1/verification/api/cac_advance/",
};
const CAC_TYPE = { COMPANY: "RC", BUSINESS_NAME: "BN", INCORPORATED_TRUSTEES: "IT" };

const unavailable = () => new AppError(502, "The official ID records aren't answering right now. Try again in a few minutes.");
const broken = () => new AppError(502, "The ID check service had a problem. Try again later.");

// One check. Returns the record, or null when there's no record for that number.
const call = async (kind, body) => {
  let res;
  try {
    res = await fetch(`${base()}${PATHS[kind]()}`, {
      method: "POST",
      headers: { "X-API-Key": process.env.PREMBLY_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.error("[kyc] prembly unreachable:", err.message);
    throw new AppError(502, "Couldn't reach the ID check service. Try again.");
  }
  // Never log the response body: it holds someone's personal details.
  const json = await res.json().catch(() => ({}));
  const code = json?.response_code != null ? String(json.response_code) : null;
  if (res.status === 401 || res.status === 403) {
    console.error(`[kyc] prembly refused our key (${res.status}): check PREMBLY_API_KEY, that the organisation is verified, and the IP whitelist`);
    throw broken();
  }
  if (code === "01" || res.status === 404) return null;
  if (code === "02") throw unavailable();
  if (code === "04") {
    console.error("[kyc] prembly wallet is low (04): fund it to keep ID checks working");
    throw broken();
  }
  if (code && code !== "00") {
    console.error(`[kyc] prembly ${kind} answered code ${code} (HTTP ${res.status})`);
    throw broken();
  }
  if (!res.ok) {
    console.error(`[kyc] prembly ${kind} HTTP ${res.status}`);
    throw res.status >= 500 ? unavailable() : broken();
  }
  if (json.status === false) return null;
  const data = [json.data, json.nin_data, json.bvn_data].find((d) => d && typeof d === "object" && Object.keys(d).length);
  if (!data) return null;
  return { data, ref: json.verification?.reference ?? json.reference_id ?? json.reference ?? null };
};

const pick = (o, keys) => {
  for (const k of keys) if (typeof o[k] === "string" && o[k].trim()) return o[k].trim();
  return null;
};

const prembly = {
  name: "prembly",
  lookup: async ({ kind, number, companyType }) => {
    if (kind === "CAC") {
      const r = await call("CAC", { rc_number: number, company_type: CAC_TYPE[companyType] ?? "RC" });
      const businessName = r && pick(r.data, ["company_name", "companyName", "name", "business_name"]);
      return businessName ? { found: true, businessName, providerRef: r.ref } : { found: false };
    }
    const r = await call(kind, kind === "NIN" ? { number_nin: number, number } : { number });
    if (!r) return { found: false };
    return {
      found: true,
      firstName: pick(r.data, ["firstname", "first_name", "firstName"]),
      lastName: pick(r.data, ["surname", "lastname", "last_name", "lastName"]),
      providerRef: r.ref,
    };
  },
};

// Dev only. NIN 70123456789 or 22222222222 and BVN 22222222222 are a person named like the owner;
// CAC 1261103 or 14320749 is a business. Anything else isn't found.
const test = {
  name: "test",
  lookup: async ({ kind, number, firstName, lastName, shopName }) => {
    if (kind === "CAC") return ["1261103", "14320749"].includes(number) ? { found: true, businessName: shopName, providerRef: `test_${number.slice(-4)}` } : { found: false };
    if (!(number === "22222222222" || (kind === "NIN" && number === "70123456789"))) return { found: false };
    return { found: true, firstName, lastName, providerRef: `test_${number.slice(-4)}` };
  },
};

// Prembly's sandbox key answers every number with the same sample person, so it must never decide
// real sellers: in production a test key is ignored and requests go to Afia by hand.
const sandboxKey = () => String(process.env.PREMBLY_API_KEY || "").startsWith("test_");

// null: no partner, so sellers ask and Afia verifies them by hand. KYC_PROVIDER=manual forces that
// (e.g. to try the hand-check flow in development).
let warned = false;
const kycProvider = () => {
  if (process.env.KYC_PROVIDER === "manual") return null;
  if (process.env.PREMBLY_API_KEY) {
    if (process.env.NODE_ENV === "production") {
      if (sandboxKey() && process.env.PREMBLY_ALLOW_SANDBOX !== "1") return null;
      // Automatic checks fingerprint each ID with their own secret; without it, Afia checks by hand.
      if (!process.env.KYC_HASH_SECRET) {
        if (!warned) console.error("[kyc] PREMBLY_API_KEY is set but KYC_HASH_SECRET isn't: ID checks stay manual until it is");
        warned = true;
        return null;
      }
    }
    return prembly;
  }
  if (process.env.NODE_ENV === "production") return null;
  return test;
};

module.exports = { kycProvider, sandboxKey };
