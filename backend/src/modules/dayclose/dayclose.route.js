const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./dayclose.service");

// Mounted at /api/shops/:shopId (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/day-close", validateRequest(service.dateQuerySchema, "query"), async (req, res) => {
  res.json(await service.getDay(req.params.shopId, req.user.id, req.validatedQuery));
});
router.post("/day-close", validateRequest(service.closeSchema), async (req, res) => {
  res.status(201).json({ close: await service.closeDay(req.params.shopId, req.user, req.body) });
});
router.get("/day-closes", validateRequest(service.historySchema, "query"), async (req, res) => {
  res.json(await service.listCloses(req.params.shopId, req.user.id, req.validatedQuery));
});

module.exports = router;
