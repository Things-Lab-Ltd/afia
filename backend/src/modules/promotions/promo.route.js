const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const s = require("./promo.schemas");
const service = require("./promo.service");

// Mounted on /api/shops (signed in). Needs promo.manage (owner, manager).
const shopRouter = express.Router();
shopRouter.get("/:shopId/discount-codes", async (req, res) => {
  res.json({ codes: await service.listCodes(req.params.shopId, req.user.id) });
});
shopRouter.post("/:shopId/discount-codes", validateRequest(s.codeSchema), async (req, res) => {
  res.status(201).json({ code: await service.createCode(req.params.shopId, req.user, req.body) });
});
shopRouter.patch("/:shopId/discount-codes/:codeId", validateRequest(s.codeUpdateSchema), async (req, res) => {
  res.json({ code: await service.updateCode(req.params.shopId, req.params.codeId, req.user, req.body) });
});
shopRouter.delete("/:shopId/discount-codes/:codeId", async (req, res) => {
  res.json({ code: await service.removeCode(req.params.shopId, req.params.codeId, req.user) });
});
// How many follow the shop (numbers only), and when they can next be told about a sale.
shopRouter.get("/:shopId/followers", async (req, res) => {
  res.json(await require("../buyers/followers.service").shopFollowers(req.params.shopId, req.user.id));
});
shopRouter.get("/:shopId/flash-sales", async (req, res) => {
  res.json({ sales: await service.listFlashSales(req.params.shopId, req.user.id) });
});
shopRouter.post("/:shopId/flash-sales", validateRequest(s.flashSchema), async (req, res) => {
  res.status(201).json({ sale: await service.createFlashSale(req.params.shopId, req.user, req.body) });
});
shopRouter.delete("/:shopId/flash-sales/:saleId", async (req, res) => {
  await service.endFlashSale(req.params.shopId, req.params.saleId, req.user);
  res.status(204).end();
});
shopRouter.get("/:shopId/bundles", async (req, res) => {
  res.json({ bundles: await service.listBundles(req.params.shopId, req.user.id) });
});
shopRouter.post("/:shopId/bundles", validateRequest(s.bundleSchema), async (req, res) => {
  res.status(201).json({ bundle: await service.createBundle(req.params.shopId, req.user, req.body) });
});
shopRouter.patch("/:shopId/bundles/:bundleId", async (req, res) => {
  if (typeof req.body?.isActive !== "boolean") return res.status(400).json({ message: "Send isActive" });
  res.json({ bundle: await service.setBundleActive(req.params.shopId, req.params.bundleId, req.user, req.body.isActive) });
});
shopRouter.get("/:shopId/offers", async (req, res) => {
  const status = ["PENDING", "ACCEPTED", "DECLINED", "USED"].includes(req.query.status) ? req.query.status : undefined;
  res.json({ offers: await service.listOffers(req.params.shopId, req.user.id, status) });
});
shopRouter.post("/:shopId/offers/:offerId/decide", validateRequest(s.decideOfferSchema), async (req, res) => {
  res.json({ offer: await service.decideOffer(req.params.shopId, req.params.offerId, req.user, req.body) });
});

// Mounted on /api/public/shops (buyers).
const publicShopRouter = express.Router();
publicShopRouter.post("/:slug/discounts/check", async (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code.slice(0, 20) : "";
  res.json({ discount: await service.checkCodePublic(req.params.slug, code, req.ip) });
});

// Mounted on /api/public (buyers).
const publicRouter = express.Router();
publicRouter.post("/products/:productId/offers", validateRequest(s.offerSchema), async (req, res) => {
  res.status(201).json({ offer: await service.makeOffer(req.params.productId, req.body, req.ip) });
});
publicRouter.get("/offers/:token", async (req, res) => {
  res.json({ offer: await service.getOfferPublic(req.params.token) });
});

module.exports = { shopRouter, publicShopRouter, publicRouter };
