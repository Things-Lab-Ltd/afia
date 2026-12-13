const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");

const kobo = z.number().int().min(0).max(MAX_PRICE_KOBO);
const method = z.enum(["CASH", "TRANSFER", "POS", "OTHER"]);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const phone = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value) return null;
    const p = normalizeNigerianPhone(value);
    if (!p) {
      ctx.addIssue({ code: "custom", message: "Enter a valid Nigerian mobile number" });
      return z.NEVER;
    }
    return p;
  });

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Enter the supplier's name").max(80),
  phone,
  note: z.string().trim().max(300).optional().nullable(),
});

const createPurchaseSchema = z.object({
  // An existing supplier, a new one, or none (bought from the open market).
  supplier: z.union([z.object({ id: z.uuid() }), supplierSchema.pick({ name: true, phone: true })]).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        variantId: z.uuid().optional(),
        quantity: z.number().int().min(1).max(1_000_000),
        unitCostKobo: kobo,
      })
    )
    .min(1, "Add at least one item")
    .max(100)
    .refine((ls) => new Set(ls.map((l) => `${l.productId}:${l.variantId ?? ""}`)).size === ls.length, "Each product appears once"),
  // Paid now (in full or part). Leave out when bought on credit.
  paid: z.object({ amountKobo: kobo.min(1), method }).optional(),
  // Make each item's cost price what was just paid, so profit reports stay right.
  updateCost: z.boolean().default(true),
  note: z.string().trim().max(300).optional(),
  date: ymd.optional(),
});

const supplierPaymentSchema = z.object({
  amountKobo: kobo.min(1, "Enter how much you paid"),
  method,
  note: z.string().trim().max(200).optional(),
});

const listPurchasesSchema = z.object({
  supplierId: z.uuid().optional(),
  owing: z
    .enum(["1", "true"])
    .optional()
    .transform((v) => Boolean(v)),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

module.exports = { supplierSchema, createPurchaseSchema, supplierPaymentSchema, listPurchasesSchema };
