const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { placeOrderSchema, orderStatusSchema, orderingSchema } = require("./order.schemas");
const service = require("./order.service");

// Mounted on /api/shops (signed in).
const shopRouter = express.Router();
shopRouter.post("/:shopId/orders/:invoiceId/status", validateRequest(orderStatusSchema), async (req, res) => {
  res.json({ invoice: await service.setOrderStatus(req.params.shopId, req.params.invoiceId, req.user, req.body) });
});
shopRouter.get("/:shopId/ordering", async (req, res) => {
  res.json(await service.getOrdering(req.params.shopId, req.user.id));
});
shopRouter.put("/:shopId/ordering", validateRequest(orderingSchema), async (req, res) => {
  res.json(await service.setOrdering(req.params.shopId, req.user, req.body));
});

// Mounted on /api/public/shops (no sign-in: buyers).
const publicRouter = express.Router();
publicRouter.post("/:slug/orders", validateRequest(placeOrderSchema), async (req, res) => {
  // payment: { reference, authorizationUrl } when the buyer pays online next.
  res.status(201).json(await service.placeOrder(req.params.slug, req.body, req.ip));
});

module.exports = { shopRouter, publicRouter };
