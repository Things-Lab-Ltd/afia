const { z } = require("zod");
const { ACCENTS } = require("../shops/design");

const planSchema = z.object({
  active: z.boolean(),
  mode: z.enum(["FIXED", "ROTATE"]),
  productIds: z.array(z.uuid()).max(30).default([]),
  minuteOfDay: z.number().int().min(0).max(1439),
  days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day").max(7),
  captionTemplate: z.string().trim().min(1, "Write a caption").max(500),
  accent: z.enum(ACCENTS).nullish(),
});
const addSchema = z.object({ productId: z.uuid().optional(), accent: z.enum(ACCENTS).optional() });
const updateSchema = z
  .object({ caption: z.string().trim().min(1, "Write a caption").max(1000).optional(), accent: z.enum(ACCENTS).optional(), keepAccent: z.boolean().optional() })
  .refine((b) => b.caption || b.accent || b.keepAccent === false, "Nothing to change");
const productSchema = z.object({ productId: z.uuid().optional() });

module.exports = { planSchema, addSchema, updateSchema, productSchema };
