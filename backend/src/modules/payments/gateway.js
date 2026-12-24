// The payment provider: Bachs when BACHS_SECRET_KEY is set, Paystack when only PAYSTACK_SECRET_KEY
// is (PAYMENT_PROVIDER=paystack picks it when both are), otherwise the test gateway in development.
// Production without a key has online payments switched off (never the test gateway).
const bachs = require("./bachs");
const paystack = require("./paystack");
const testGateway = require("./testGateway");

const isProd = () => process.env.NODE_ENV === "production";

const gateway = () => {
  const hasBachs = Boolean(process.env.BACHS_SECRET_KEY);
  const hasPaystack = Boolean(process.env.PAYSTACK_SECRET_KEY);
  if (hasBachs && !(hasPaystack && process.env.PAYMENT_PROVIDER === "paystack")) return bachs;
  if (hasPaystack) return paystack;
  if (isProd()) return null;
  return testGateway;
};

// Online payments can be used at all on this server.
const enabled = () => gateway() !== null;

// Afia's share of each online payment, in basis points of the amount (0 = none).
const feeBps = () => {
  const n = Number(process.env.AFIA_FEE_BPS || 0);
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : 0;
};

// A shop's payout account works only with the provider it was made with.
const payoutReady = (payout) => {
  const g = gateway();
  return Boolean(g && payout?.subaccountCode && payout.provider === g.name);
};

module.exports = { gateway, enabled, feeBps, payoutReady, isTest: () => gateway() === testGateway, testGateway };
