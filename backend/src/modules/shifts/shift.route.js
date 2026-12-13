const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./shift.service");

// Mounted at /api/shops/:shopId (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/shifts/me", async (req, res) => {
  res.json({ shift: await service.myShift(req.params.shopId, req.user.id) });
});
router.post("/shifts/clock-in", validateRequest(service.locationSchema), async (req, res) => {
  res.status(201).json({ shift: await service.clockIn(req.params.shopId, req.user, req.body) });
});
router.post("/shifts/clock-out", validateRequest(service.locationSchema), async (req, res) => {
  res.json({ shift: await service.clockOut(req.params.shopId, req.user, req.body) });
});
router.get("/shifts", validateRequest(service.shiftsQuerySchema, "query"), async (req, res) => {
  res.json(await service.listShifts(req.params.shopId, req.user.id, req.validatedQuery));
});

module.exports = router;
