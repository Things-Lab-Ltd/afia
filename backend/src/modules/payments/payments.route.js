const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { requirePersonalDevice } = require("../../middleware/auth.middleware");
const s = require("./payments.schemas");
const setup = require("./setup.service");
const checkout = require("./checkout.service");
const transfers = require("./transfers.service");

// Mounted on /api/shops (signed in). Owner only (shop.edit), never from a shared shop phone.
const shopRouter = express.Router();
shopRouter.get("/:shopId/payments", async (req, res) => {
  res.json(await setup.paymentSettings(req.params.shopId, req.user.id));
});
shopRouter.get("/:shopId/payments/banks", async (req, res) => {
  res.json({ banks: await setup.listBanks() });
});
shopRouter.put("/:shopId/payments/payout", requirePersonalDevice, validateRequest(s.payoutSchema), async (req, res) => {
  res.json({ payout: await setup.setPayout(req.params.shopId, req.user, req.body) });
});
shopRouter.post("/:shopId/payments/verify", requirePersonalDevice, validateRequest(s.kycSchema), async (req, res) => {
  res.json({ check: await setup.verifyIdentity(req.params.shopId, req.user, req.body) });
});
shopRouter.patch("/:shopId/payments/options", requirePersonalDevice, validateRequest(s.optionsSchema), async (req, res) => {
  res.json(await setup.setPaymentOptions(req.params.shopId, req.user, req.body));
});
shopRouter.post("/:shopId/payments/account", requirePersonalDevice, validateRequest(s.accountNumberSchema), async (req, res) => {
  res.status(201).json({ account: await transfers.createAccount(req.params.shopId, req.user, req.body) });
});
shopRouter.get("/:shopId/transfers", async (req, res) => {
  res.json(await transfers.listUnmatched(req.params.shopId, req.user.id));
});
shopRouter.post("/:shopId/transfers/:transferId/match", validateRequest(s.matchSchema), async (req, res) => {
  res.json(await transfers.matchTransfer(req.params.shopId, req.params.transferId, req.body.invoiceId, req.user));
});

// Mounted on /api/public/payments (no sign-in: the reference / order link is the key).
const publicRouter = express.Router();
publicRouter.get("/:reference", async (req, res) => {
  res.json({ payment: await checkout.paymentStatus(req.params.reference) });
});
publicRouter.post("/orders/:token", validateRequest(s.payOrderSchema), async (req, res) => {
  res.status(201).json({ payment: await checkout.payOrder(req.params.token, req.body.amountKobo) });
});
// Development only (404 when a payment provider is set up, or in production).
publicRouter.post("/test/:reference", validateRequest(s.testResultSchema), async (req, res) => {
  res.json({ payment: await checkout.completeTestPayment(req.params.reference, req.body.success) });
});

// The payment provider calls this. Needs the raw body for the signature, so it's mounted before express.json.
const webhook = async (req, res) => {
  try {
    await checkout.handleWebhook(req.body, (name) => req.get(name));
    res.status(200).json({ ok: true });
  } catch (err) {
    const status = err.statusCode ?? err.status ?? 500;
    if (status >= 500) console.error("payment webhook:", err);
    // A 5xx makes the provider try again later; anything else won't get better by retrying.
    res.status(status >= 500 ? 500 : status).json({ error: status >= 500 ? "Try again" : err.message });
  }
};

module.exports = { shopRouter, publicRouter, webhook };
