const { z } = require("zod");

const planSchema = z.object({
  active: z.boolean(),
  mode: z.enum(["FIXED", "ROTATE"]),
  productIds: z.array(z.uuid()).max(30).default([]),
  minuteOfDay: z.number().int().min(0).max(1439),
  days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day").max(7),
  captionTemplate: z.string().trim().min(1, "Write a caption").max(500),
});
const captionSchema = z.object({ caption: z.string().trim().min(1).max(1000) });
const reshuffleSchema = z.object({ productId: z.uuid().optional() });

module.exports = { planSchema, captionSchema, reshuffleSchema };
