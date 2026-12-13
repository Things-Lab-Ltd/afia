// The payment provider: Paystack when PAYSTACK_SECRET_KEY is set, otherwise the test gateway.
// Production without a key has online payments switched off (never the test gateway).
const paystack = require("./paystack");
const testGateway = require("./testGateway");

const isProd = () => process.env.NODE_ENV === "production";
const configured = () => Boolean(process.env.PAYSTACK_SECRET_KEY);

const gateway = () => {
  if (configured()) return paystack;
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

module.exports = { gateway, enabled, feeBps, isTest: () => gateway() === testGateway, testGateway };
