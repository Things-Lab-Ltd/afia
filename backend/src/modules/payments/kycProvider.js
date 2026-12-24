const AppError = require("../../utils/AppError");

// Identity checks. KYC_PROVIDER=dojah uses Dojah (DOJAH_APP_ID, DOJAH_SECRET_KEY, and DOJAH_BASE_URL for
// the sandbox); without it, development uses a test provider and production says checks aren't available.
// Checked against docs.dojah.io (December 2026):
//   NIN  GET /api/v1/kyc/nin?nin=            -> entity.first_name / last_name
//   BVN  GET /api/v1/kyc/bvn?bvn=&first_name=&last_name=   (BVN Validate; Dojah no longer sells BVN
//        lookups to direct integrations) -> entity.first_name.status / entity.last_name.status
//   CAC  GET /api/v1/kyc/cac/basic?rc_number=&company_type=  -> entity.company_name
// Not found is 404, or 400 for an unknown BVN. Headers: AppId, and Authorization with the raw secret key.
//
// lookup({ kind, number, companyType, firstName, lastName }) returns one of:
//   { found: false }
//   { found: true, firstName, lastName, providerRef }   (NIN: Afia compares the names itself)
//   { found: true, nameMatched, providerRef }          (BVN: Dojah compares, nothing else comes back)
//   { found: true, businessName, providerRef }         (CAC)

const base = () => (process.env.DOJAH_BASE_URL || "https://api.dojah.io").replace(/\/+$/, "");

const call = async (path, params) => {
  let res;
  try {
    res = await fetch(`${base()}${path}?${new URLSearchParams(params)}`, {
      headers: { AppId: process.env.DOJAH_APP_ID, Authorization: process.env.DOJAH_SECRET_KEY },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.error("[kyc] dojah unreachable:", err.message);
    throw new AppError(502, "Couldn't reach the ID check service. Try again.");
  }
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) {
    // Never log the response body: it can hold someone's personal details.
    if (res.status === 401) console.error("[kyc] dojah rejected our keys (401): check DOJAH_APP_ID and DOJAH_SECRET_KEY");
    else if (res.status === 402) console.error("[kyc] dojah wallet is empty (402): fund it to keep ID checks working");
    else console.error("[kyc] dojah status", res.status);
    if (res.status === 424) throw new AppError(502, "The official ID records aren't answering right now. Try again in a few minutes.");
    throw new AppError(502, "The ID check service had a problem. Try again later.");
  }
  const entity = (await res.json().catch(() => ({}))).entity;
  return entity && typeof entity === "object" && Object.keys(entity).length ? entity : null;
};

const dojah = {
  name: "dojah",
  lookup: async ({ kind, number, companyType, firstName, lastName }) => {
    if (kind === "NIN") {
      const e = await call("/api/v1/kyc/nin", { nin: number });
      return e ? { found: true, firstName: e.first_name ?? null, lastName: e.last_name ?? null, providerRef: e.reference ?? null } : { found: false };
    }
    if (kind === "BVN") {
      const e = await call("/api/v1/kyc/bvn", { bvn: number, first_name: firstName, last_name: lastName });
      if (!e || e.bvn?.status === false) return { found: false };
      return { found: true, nameMatched: e.first_name?.status === true && e.last_name?.status === true, providerRef: e.reference ?? null };
    }
    const e = await call("/api/v1/kyc/cac/basic", { rc_number: number, company_type: companyType });
    return e?.company_name ? { found: true, businessName: e.company_name, providerRef: e.reference ?? null } : { found: false };
  },
};

// Dev only, using Dojah's own sandbox numbers: NIN 70123456789 or 22222222222 and BVN 22222222222 are a
// person named like the owner; CAC 1261103 or 14320749 is a business. Anything else isn't found.
const test = {
  name: "test",
  lookup: async ({ kind, number, firstName, lastName, shopName }) => {
    if (kind === "CAC") return ["1261103", "14320749"].includes(number) ? { found: true, businessName: shopName, providerRef: `test_${number.slice(-4)}` } : { found: false };
    if (!(number === "22222222222" || (kind === "NIN" && number === "70123456789"))) return { found: false };
    if (kind === "BVN") return { found: true, nameMatched: true, providerRef: `test_${number.slice(-4)}` };
    return { found: true, firstName, lastName, providerRef: `test_${number.slice(-4)}` };
  },
};

// null: no partner, so sellers ask and Afia verifies them by hand. KYC_PROVIDER=manual forces that
// (e.g. to try the hand-check flow in development).
const kycProvider = () => {
  if (process.env.KYC_PROVIDER === "manual") return null;
  if (process.env.KYC_PROVIDER === "dojah" && process.env.DOJAH_APP_ID && process.env.DOJAH_SECRET_KEY) return dojah;
  if (process.env.NODE_ENV === "production") return null;
  return test;
};

module.exports = { kycProvider };
