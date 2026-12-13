const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./stockcount.service");

// Mounted at /api/shops/:shopId/stock-counts (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/", validateRequest(service.listCountsSchema, "query"), async (req, res) => {
  res.json(await service.listCounts(req.params.shopId, req.user.id, req.validatedQuery));
});
router.post("/", validateRequest(service.createCountSchema), async (req, res) => {
  res.status(201).json({ count: await service.createCount(req.params.shopId, req.user, req.body) });
});
router.get("/:countId", async (req, res) => {
  res.json({ count: await service.getCount(req.params.shopId, req.params.countId, req.user.id) });
});
router.post("/:countId/apply", async (req, res) => {
  res.json({ count: await service.decide(req.params.shopId, req.params.countId, req.user, "apply") });
});
router.post("/:countId/discard", async (req, res) => {
  res.json({ count: await service.decide(req.params.shopId, req.params.countId, req.user, "discard") });
});

module.exports = router;
