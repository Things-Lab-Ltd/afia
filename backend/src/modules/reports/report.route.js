const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { ownerReport } = require("./ownerReport.service");

const periodSchema = z.object({ period: z.enum(["day", "week"]).default("day") });

// /api/shops/:shopId/owner-report?period=day|week
const shopRouter = express.Router();
shopRouter.get("/:shopId/owner-report", validateRequest(periodSchema, "query"), async (req, res) => {
  res.json({ report: await ownerReport(req.params.shopId, req.user.id, req.validatedQuery.period) });
});

module.exports = { shopRouter };
