const AppError = require("../../utils/AppError");

// Identity checks. KYC_PROVIDER=dojah uses Dojah (DOJAH_APP_ID, DOJAH_SECRET_KEY); without it,
// development uses a test provider and production says checks aren't available yet.
// Returns { found, firstName, lastName, businessName, providerRef }.

const DOJAH = "https://api.dojah.io";

const dojah = {
  name: "dojah",
  lookup: async ({ kind, number }) => {
    const path = kind === "BVN" ? `/api/v1/kyc/bvn/basic?bvn=${number}` : kind === "NIN" ? `/api/v1/kyc/nin?nin=${number}` : `/api/v1/kyc/cac/basic?rc_number=${encodeURIComponent(number)}`;
    let res;
    try {
      res = await fetch(`${DOJAH}${path}`, {
        headers: { AppId: process.env.DOJAH_APP_ID, Authorization: process.env.DOJAH_SECRET_KEY },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      console.error("dojah:", err.message);
      throw new AppError(502, "Couldn't reach the ID check service. Try again.");
    }
    if (res.status === 404 || res.status === 400) return { found: false };
    if (!res.ok) {
      console.error("dojah status", res.status);
      throw new AppError(502, "The ID check service had a problem. Try again.");
    }
    const e = (await res.json().catch(() => ({}))).entity ?? {};
    return {
      found: Boolean(e && Object.keys(e).length),
      firstName: e.first_name ?? e.firstname ?? null,
      lastName: e.last_name ?? e.surname ?? e.lastname ?? null,
      businessName: e.company_name ?? e.business_name ?? null,
      providerRef: e.reference ?? null,
    };
  },
};

// Dev only. 22222222222 is a real person named like the owner; anything else isn't found.
const test = {
  name: "test",
  lookup: async ({ kind, number, ownerName, shopName }) => {
    const ok = kind === "CAC" ? /^RC\d{4,}$/i.test(number) : number === "22222222222";
    if (!ok) return { found: false };
    const [firstName, ...rest] = (ownerName || "Test Owner").split(/\s+/);
    return { found: true, firstName, lastName: rest.join(" ") || "Owner", businessName: shopName, providerRef: `test_${number.slice(-4)}` };
  },
};

const kycProvider = () => {
  if (process.env.KYC_PROVIDER === "dojah" && process.env.DOJAH_APP_ID && process.env.DOJAH_SECRET_KEY) return dojah;
  if (process.env.NODE_ENV === "production") return null;
  return test;
};

module.exports = { kycProvider };
