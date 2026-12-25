const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { limit } = require("../../utils/rateLimit");
const service = require("./telemetry.service");

const id = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const batchSchema = z
  .object({
    visitorId: id,
    sessionId: id,
    newSession: z.boolean().optional(),
    platform: z.enum(["web", "app"]).optional(),
    // Seconds the page was open and in use since the last batch.
    seconds: z.number().min(0).max(300).optional(),
    events: z
      .array(
        z
          .object({
            name: z.string().regex(/^[a-z][a-z0-9_.]{1,40}$/),
            path: z.string().max(300).optional(),
            shopId: z.string().max(40).optional(),
            props: z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.null()])).optional(),
          })
          .strict()
      )
      .max(40)
      .default([]),
  })
  .strict();

// /api/public/telemetry: usage from the app (page views, clicks, time in app, errors). No sign-in
// needed; a signed-in browser also sends its token so the visit is tied to the account.
const router = express.Router();
router.post("/", validateRequest(batchSchema), async (req, res) => {
  await limit(`telemetry:ip:${req.ip}`, 600, 10 * 60_000, "Too many");
  await service.recordClient(req, req.body);
  res.status(204).end();
});

module.exports = router;
