const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { ownerReport } = require("./ownerReport.service");
const { overviewSchema, reportOverview } = require("./overview.service");

const periodSchema = z.object({ period: z.enum(["day", "week"]).default("day") });

// /api/shops/:shopId/owner-report?period=day|week
const shopRouter = express.Router();
shopRouter.get("/:shopId/owner-report", validateRequest(periodSchema, "query"), async (req, res) => {
  res.json({ report: await ownerReport(req.params.shopId, req.user.id, req.validatedQuery.period) });
});

// /api/shops/:shopId/reports/overview?from=YYYY-MM-DD&to=YYYY-MM-DD: the data behind the report charts.
shopRouter.get("/:shopId/reports/overview", validateRequest(overviewSchema, "query"), async (req, res) => {
  res.json(await reportOverview(req.params.shopId, req.user.id, req.validatedQuery));
});

module.exports = { shopRouter };
