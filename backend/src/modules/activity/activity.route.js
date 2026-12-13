const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { getShopAccess } = require("../access/access.service");
const { listActivity } = require("./activity.service");

const querySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  action: z.enum(["sale", "stock", "product", "staff", "shop", "approval", "day", "shift", "expense", "admin"]).optional(),
});

// Mounted at /api/shops/:shopId/activity (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/", validateRequest(querySchema, "query"), async (req, res) => {
  await getShopAccess(req.params.shopId, req.user.id, "activity.view");
  res.json(await listActivity(req.params.shopId, req.validatedQuery));
});

module.exports = router;
