const express = require("express");
const subdomains = require("./subdomain.service");
const designs = require("./design.service");
const { designSchema } = require("./design");
const { listPublicProducts } = require("./shop.service");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth } = require("../../middleware/auth.middleware");
const upload = require("../../middleware/upload.middleware");
const { createShopSchema, updateShopSchema, closedSchema, staffRulesSchema } = require("./shop.schemas");
const controller = require("./shop.controller");
const productRoutes = require("../products/product.route");
const { router: salesRoutes } = require("../sales/sales.route");
const memberRoutes = require("../members/member.route");
const activityRoutes = require("../activity/activity.route");
const approvalRoutes = require("../approvals/approval.route");
const prefs = require("../notifications/preferences");
const dayCloseRoutes = require("../dayclose/dayclose.route");
const stockCountRoutes = require("../stockcount/stockcount.route");
const shiftRoutes = require("../shifts/shift.route");
const { shopRouter: deviceRoutes } = require("../devices/device.route");
const orderRoutes = require("../orders/order.route");
const promoRoutes = require("../promotions/promo.route");
const expenseRoutes = require("../expenses/expense.route");
const purchaseRoutes = require("../purchases/purchase.route");
const exportRoutes = require("../exports/export.route");

// Owner routes, mounted at /api/shops.
const router = express.Router();
router.use(requireAuth);

router.get("/", controller.list);
// Is a username free? For the new-shop form, before the shop exists.
router.get("/username/check", async (req, res) => {
  res.json(await subdomains.checkNewName(req.user.id, req.query.name));
});
router.post("/", validateRequest(createShopSchema), controller.create);
router.get("/:shopId", controller.get);
router.patch("/:shopId", validateRequest(updateShopSchema), controller.update);
router.delete("/:shopId", controller.remove);
router.post("/:shopId/logo", upload.single("image"), controller.uploadImage("logo"));
router.post("/:shopId/cover", upload.single("image"), controller.uploadImage("cover"));
router.post("/:shopId/front", upload.single("image"), controller.uploadImage("front"));
router.post("/:shopId/closed", validateRequest(closedSchema), controller.setClosed);
router.put("/:shopId/staff-rules", validateRequest(staffRulesSchema), controller.setStaffRules);
// Storefront look and sections.
router.get("/:shopId/design", async (req, res) => {
  res.json({ design: await designs.getDesign(req.params.shopId, req.user.id) });
});
router.put("/:shopId/design", validateRequest(designSchema), async (req, res) => {
  res.json({ design: await designs.setDesign(req.params.shopId, req.user, req.body) });
});
// Storefront address: <name>.afia.ng
router.get("/:shopId/subdomain/check", async (req, res) => {
  res.json(await subdomains.checkSubdomain(req.params.shopId, req.user.id, req.query.name));
});
router.put("/:shopId/subdomain", validateRequest(subdomains.subdomainSchema), async (req, res) => {
  res.json(await subdomains.setSubdomain(req.params.shopId, req.user, req.body));
});
// The signed-in person's own alert settings for this shop.
router.get("/:shopId/notification-settings", async (req, res) => {
  res.json({ settings: await prefs.getMyPreferences(req.params.shopId, req.user.id) });
});
router.put("/:shopId/notification-settings", validateRequest(prefs.preferenceSchema), async (req, res) => {
  res.json({ settings: await prefs.setMyPreferences(req.params.shopId, req.user.id, req.body) });
});
router.use("/:shopId/members", memberRoutes);
router.use("/:shopId/activity", activityRoutes);
router.use("/:shopId/approvals", approvalRoutes);
router.use("/:shopId", dayCloseRoutes);
router.use("/:shopId/stock-counts", stockCountRoutes);
router.use("/:shopId", shiftRoutes);
router.use("/:shopId", deviceRoutes);
// Storefront orders and delivery areas.
router.use(orderRoutes.shopRouter);
// Discount codes, flash sales, bundles, offers.
router.use(promoRoutes.shopRouter);
router.use(require("../questions/question.route").shopRouter);
router.use(require("../stats/stats.route").shopRouter);
router.use(require("../payments/payments.route").shopRouter);
router.use(require("../trust/trust.route").shopRouter);
router.use(require("../posts/post.route").shopRouter);
router.use(require("../reports/report.route").shopRouter);
router.use(require("../loyalty/loyalty.route").shopRouter);
router.use(require("../market/market.route").shopRouter);
router.use("/:shopId", expenseRoutes);
router.use("/:shopId", purchaseRoutes);
router.use("/:shopId/export", exportRoutes);
router.use("/:shopId/products", productRoutes);
router.use("/:shopId/collections", require("../products/collection.route"));
router.use("/:shopId", salesRoutes);

// Public routes, mounted at /api/public/shops.
const publicRouter = express.Router();
// Which shop a storefront host belongs to (used by the web app's proxy). Must come before /:slug.
publicRouter.get("/by-subdomain/:name", async (req, res) => {
  const found = await subdomains.resolveSubdomain(req.params.name);
  if (!found) return res.status(404).json({ message: "Store not found" });
  res.set("Cache-Control", "public, max-age=60");
  res.json(found);
});
publicRouter.get("/:slug", controller.getPublic);
publicRouter.use(orderRoutes.publicRouter);
publicRouter.use(promoRoutes.publicShopRouter);
publicRouter.get("/:slug/products", async (req, res) => {
  const { cursor, q, category, ids } = req.query;
  res.json(await listPublicProducts(req.params.slug, { cursor, q, category, ids }, req.get("user-agent")));
});

module.exports = { router, publicRouter };
