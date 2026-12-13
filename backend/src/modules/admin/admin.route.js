const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requireAdmin } = require("../../middleware/auth.middleware");
const service = require("./admin.service");
const { mapSearchInsights } = require("../stats/stats.service");
const { daysSchema } = require("../stats/stats.route");

const listSchema = z.object({
  status: z.enum(["UNVERIFIED", "VERIFIED", "SUSPENDED"]).optional(),
  type: z.enum(["PHYSICAL", "ONLINE"]).optional(),
  q: z.string().trim().max(80).optional(),
  queue: z
    .enum(["1", "true"])
    .optional()
    .transform((v) => Boolean(v)),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason the owner will see").max(300) });

// Afia team only. Mounted at /api/admin.
const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get("/stats", async (req, res) => {
  res.json(await service.getStats());
});
// What people search for on the map, and what they don't find (missing shops to sign up).
router.get("/searches", validateRequest(daysSchema, "query"), async (req, res) => {
  res.json(await mapSearchInsights(req.validatedQuery.days));
});
router.get("/shops", validateRequest(listSchema, "query"), async (req, res) => {
  res.json(await service.listShops(req.validatedQuery));
});
router.get("/shops/:shopId", async (req, res) => {
  res.json({ shop: await service.getShop(req.params.shopId) });
});
router.post("/shops/:shopId/verify", async (req, res) => {
  res.json({ shop: await service.applyAction(req.params.shopId, req.user, "verify") });
});
router.post("/shops/:shopId/unsuspend", async (req, res) => {
  res.json({ shop: await service.applyAction(req.params.shopId, req.user, "unsuspend") });
});
for (const action of ["reject", "suspend"]) {
  router.post(`/shops/:shopId/${action}`, validateRequest(reasonSchema), async (req, res) => {
    res.json({ shop: await service.applyAction(req.params.shopId, req.user, action, req.body.reason) });
  });
}

router.get("/kyc", async (req, res) => {
  res.json({ shops: await service.pendingKyc() });
});
// Seller ID checks Afia decides by hand (e.g. an ID seen on a suspended shop).
router.post("/shops/:shopId/kyc", validateRequest(require("../payments/payments.schemas").adminKycSchema), async (req, res) => {
  res.json({ shop: await require("../payments/setup.service").adminDecideKyc(req.params.shopId, req.user, req.body) });
});

router.use(require("../trust/trust.route").adminRouter);

module.exports = router;
