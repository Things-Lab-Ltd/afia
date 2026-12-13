const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");
const service = require("./loyalty.service");

const settingsSchema = z
  .object({
    // null turns the stamp card off.
    every: z.number().int().min(2, "At least 2 purchases").max(50).nullable(),
    rewardBps: z.number().int().min(100, "At least 1% off").max(10_000).nullable().optional(),
    minKobo: z.number().int().min(0).max(MAX_PRICE_KOBO).default(0),
    birthdayMessage: z.string().trim().max(500).nullable().optional(),
  })
  .refine((s) => s.every == null || s.rewardBps, { message: "Choose the reward", path: ["rewardBps"] });

const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const birthdaySchema = z
  .object({ birthMonth: z.number().int().min(1).max(12).nullable(), birthDay: z.number().int().min(1).max(31).nullable() })
  .refine((b) => (b.birthMonth == null) === (b.birthDay == null), { message: "Choose both the day and the month", path: ["birthDay"] })
  .refine((b) => b.birthMonth == null || b.birthDay <= DAYS_IN[b.birthMonth - 1], { message: "That month doesn't have that day", path: ["birthDay"] });

const shopRouter = express.Router();
shopRouter.get("/:shopId/loyalty", async (req, res) => {
  res.json({ loyalty: await service.getSettings(req.params.shopId, req.user.id) });
});
shopRouter.put("/:shopId/loyalty", validateRequest(settingsSchema), async (req, res) => {
  res.json({ loyalty: await service.saveSettings(req.params.shopId, req.user, req.body) });
});
shopRouter.get("/:shopId/birthdays", async (req, res) => {
  res.json({ birthdays: await service.upcomingBirthdays(req.params.shopId, req.user.id) });
});
shopRouter.get("/:shopId/customers/:customerId/card", async (req, res) => {
  res.json(await service.customerCard(req.params.shopId, req.user.id, req.params.customerId));
});
shopRouter.put("/:shopId/customers/:customerId/birthday", validateRequest(birthdaySchema), async (req, res) => {
  res.json(await service.setBirthday(req.params.shopId, req.user, req.params.customerId, req.body));
});

module.exports = { shopRouter };
