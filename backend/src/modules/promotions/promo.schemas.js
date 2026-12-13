const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");

const MAX_KOBO = 1_000_000_000_00; // ₦1bn
const bps = z.number().int().min(100, "At least 1%").max(9000, "At most 90%");
const kobo = z.number().int().min(1).max(MAX_KOBO);
const when = z.coerce.date();

const codeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,20}$/, "Use 3 to 20 letters and numbers, like EASTER10"),
    kind: z.enum(["PERCENT", "AMOUNT"]),
    percentBps: bps.optional(),
    amountKobo: kobo.optional(),
    minSubtotalKobo: z.number().int().min(0).max(MAX_KOBO).default(0),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
    startsAt: when.nullable().default(null),
    endsAt: when.nullable().default(null),
  })
  .strict()
  .refine((c) => (c.kind === "PERCENT" ? c.percentBps != null && c.amountKobo == null : c.amountKobo != null && c.percentBps == null), {
    message: "Give a percent or an amount",
    path: ["kind"],
  })
  .refine((c) => !c.startsAt || !c.endsAt || c.endsAt > c.startsAt, { message: "The end must be after the start", path: ["endsAt"] });

const codeUpdateSchema = z
  .object({ isActive: z.boolean(), maxUses: z.number().int().min(1).max(1_000_000).nullable(), endsAt: when.nullable() })
  .partial()
  .strict();

const flashSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    percentBps: bps,
    startsAt: when,
    endsAt: when,
    productIds: z.array(z.uuid()).min(1, "Pick at least one product").max(200),
  })
  .strict()
  .refine((f) => f.endsAt > f.startsAt, { message: "The end must be after the start", path: ["endsAt"] })
  .refine((f) => f.endsAt.getTime() - f.startsAt.getTime() <= 31 * 86_400_000, { message: "A flash sale can run up to 31 days", path: ["endsAt"] });

const bundleSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).optional(),
    priceKobo: kobo,
    items: z
      .array(z.object({ productId: z.uuid(), variantId: z.uuid().optional(), quantity: z.number().int().min(1).max(99) }).strict())
      .min(2, "A bundle has at least two items")
      .max(10),
  })
  .strict();

const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeNigerianPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a Nigerian phone number, like 0803 123 4567" });
    return n ?? z.NEVER;
  });

const offerSchema = z
  .object({
    variantId: z.uuid().optional(),
    quantity: z.number().int().min(1).max(999),
    // Per item.
    amountKobo: kobo,
    buyer: z.object({ name: z.string().trim().min(2).max(80), phone }).strict(),
    message: z.string().trim().max(300).optional(),
  })
  .strict();

const decideOfferSchema = z
  .object({ accept: z.boolean(), counterKobo: kobo.optional() })
  .strict()
  .refine((d) => d.accept || d.counterKobo == null, { message: "A counter-offer is an acceptance at your price", path: ["counterKobo"] });

module.exports = { codeSchema, codeUpdateSchema, flashSchema, bundleSchema, offerSchema, decideOfferSchema };
