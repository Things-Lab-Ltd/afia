const express = require("express");
const { requireAuth, requirePersonalDevice } = require("../../middleware/auth.middleware");
const service = require("./buyer.service");
const stockAlerts = require("./stockAlert.service");
const carts = require("./cart.service");
const validateRequest = require("../../middleware/validateRequest");

// A signed-in buyer's own things: saved shops, wishlist, orders and receipts. Mounted on /api/me.
// Not on a shared shop phone: these belong to a person.
const router = express.Router();
router.use(requireAuth, requirePersonalDevice);

router.get("/saved", async (req, res) => {
  res.json(await service.savedIds(req.user.id));
});
router.get("/saved-shops", async (req, res) => {
  res.json({ shops: await service.listSavedShops(req.user.id) });
});
router.put("/saved-shops/:shopId", async (req, res) => {
  const follow = req.body?.follow;
  if (follow != null && typeof follow !== "boolean") return res.status(400).json({ message: "follow must be true or false" });
  res.json({ saved: await service.saveShop(req.user.id, req.params.shopId, follow) });
});
router.delete("/saved-shops/:shopId", async (req, res) => {
  await service.unsaveShop(req.user.id, req.params.shopId);
  res.status(204).end();
});
router.get("/wishlist", async (req, res) => {
  res.json({ items: await service.listWishlist(req.user.id) });
});
router.put("/wishlist/:productId", async (req, res) => {
  await service.addToWishlist(req.user.id, req.params.productId);
  res.status(204).end();
});
router.delete("/wishlist/:productId", async (req, res) => {
  await service.removeFromWishlist(req.user.id, req.params.productId);
  res.status(204).end();
});
// Carts kept with the account, one per shop (the phone sends a shop's whole cart when it changes).
router.get("/carts", async (req, res) => {
  res.json({ carts: await carts.listCarts(req.user.id) });
});
router.put("/carts/:shopId", validateRequest(carts.cartSchema), async (req, res) => {
  await carts.saveCart(req.user.id, req.params.shopId, req.body);
  res.status(204).end();
});
router.delete("/carts/:shopId", async (req, res) => {
  await carts.removeCart(req.user.id, req.params.shopId);
  res.status(204).end();
});
router.get("/orders", async (req, res) => {
  res.json(await service.orderHistory(req.user, typeof req.query.cursor === "string" ? req.query.cursor : null));
});

// Back-in-stock alerts. variantId in the query for one option of a product.
const variantOf = (req) => (typeof req.query.variantId === "string" && req.query.variantId) || null;
router.get("/stock-alerts/:productId", async (req, res) => {
  res.json({ watching: await stockAlerts.watching(req.user.id, req.params.productId) });
});
router.put("/stock-alerts/:productId", async (req, res) => {
  await stockAlerts.watch(req.user.id, req.params.productId, variantOf(req));
  res.status(204).end();
});
router.delete("/stock-alerts/:productId", async (req, res) => {
  await stockAlerts.unwatch(req.user.id, req.params.productId, variantOf(req));
  res.status(204).end();
});

module.exports = router;
