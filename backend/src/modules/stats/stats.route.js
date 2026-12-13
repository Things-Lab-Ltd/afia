const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./stats.service");

const eventsSchema = z
  .object({
    events: z
      .array(z.object({ kind: z.string().max(20), shopId: z.string().max(40), productId: z.string().max(40).optional(), code: z.string().max(16).optional() }).strict())
      .min(1)
      .max(20),
  })
  .strict();
const daysSchema = z.object({ days: z.enum(["7", "30", "90"]).default("7").transform(Number) });

// /api/public/events: views and taps from storefronts and product pages (no sign-in).
const publicRouter = express.Router();
publicRouter.post("/", validateRequest(eventsSchema), async (req, res) => {
  await service.recordEvents(req.body.events, { ip: req.ip, ua: req.get("user-agent") });
  res.status(204).end();
});

// /api/shops/:shopId/insights (reports.view)
const shopRouter = express.Router();
// Searches near the shop (reports.view).
shopRouter.get("/:shopId/demand", async (req, res) => {
  res.json(await require("./demand.service").nearbyDemand(req.params.shopId, req.user.id));
});
shopRouter.get("/:shopId/insights", validateRequest(daysSchema, "query"), async (req, res) => {
  res.json(await service.shopInsights(req.params.shopId, req.user.id, req.validatedQuery.days));
});

module.exports = { publicRouter, shopRouter, daysSchema };
