// Paid-plan switch. Everything is free at launch, so every check says yes.
// When a paid plan is introduced, list the paid features here and decide per shop (e.g. shop.plan === "PRO").
const PAID_FEATURES = new Set([]);

// Launch: every shop counts as paid. Later: (shop) => shop?.plan === "PRO".
// eslint-disable-next-line no-unused-vars
const shopHasPaidPlan = (shop) => true;

const canUseFeature = (feature, shop) => !PAID_FEATURES.has(feature) || shopHasPaidPlan(shop);

// Express guard for routes that may become paid. Reads req.shopAccess when present.
const requireFeature = (feature) => (req, res, next) => {
  if (canUseFeature(feature, req.shopAccess?.shop)) return next();
  return res.status(402).json({ message: "This feature is part of a paid plan", feature });
};

module.exports = { PAID_FEATURES, canUseFeature, requireFeature };
