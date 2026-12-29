const { z } = require("zod");

// Up to ₦1,000,000,000 per item, in kobo. Stored as BIGINT.
const MAX_PRICE_KOBO = 1_000_000_000 * 100;
const MAX_VARIANTS = 100;

const price = z.number().int().positive("Price must be more than zero").max(MAX_PRICE_KOBO);
const cost = z.number().int().min(0, "Cost can't be negative").max(MAX_PRICE_KOBO);
const stockQty = z.number().int().min(0, "Quantity can't be negative").max(1_000_000);

const optionalDescription = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

// Bulk prices, e.g. [{ minQty: 6, priceKobo: 400000 }]. Sorted, one price per quantity.
const priceTiersSchema = z
  .array(z.object({ minQty: z.number().int().min(2, "Bulk price starts from 2 items").max(100_000), priceKobo: price }))
  .max(5, "Up to 5 bulk prices")
  .refine((tiers) => new Set(tiers.map((t) => t.minQty)).size === tiers.length, "Each bulk price needs a different quantity")
  .transform((tiers) => [...tiers].sort((a, b) => a.minQty - b.minQty))
  .refine(
    (tiers) => tiers.every((t, i) => i === 0 || t.priceKobo < tiers[i - 1].priceKobo),
    "Buying more should cost less per item"
  )
  .transform((tiers) => (tiers.length ? tiers : null))
  .nullable();

const optionName = z.string().trim().min(1).max(30);
const variantOptionsSchema = z
  .array(
    z.object({
      name: optionName,
      values: z.array(z.string().trim().min(1).max(30)).min(1).max(30),
    })
  )
  .max(3, "Up to 3 options, e.g. size, colour and style")
  .refine((opts) => new Set(opts.map((o) => o.name.toLowerCase())).size === opts.length, "Option names must be different")
  .transform((opts) => (opts.length ? opts : null))
  .nullable();

// Digits and letters as printed under the bars (EAN-13, UPC, Code 128...).
// Left out = unchanged; "" or null = remove it.
const barcode = z.preprocess(
  (v) => (typeof v === "string" && !v.trim() ? null : v),
  z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z.\-]{4,64}$/, "A barcode is 4 to 64 letters or digits")
    .nullable()
    .optional()
);

const variantSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(80),
  attributes: z.record(optionName, z.string().trim().max(30)).nullable().optional(),
  priceKobo: price.nullable().optional(),
  costKobo: cost.nullable().optional(),
  minPriceKobo: price.nullable().optional(),
  barcode,
  // Only used when the variant is new. Existing variants change stock through the stock endpoint.
  quantity: stockQty.optional(),
  isActive: z.boolean().default(true),
});

const variantsSchema = z
  .array(variantSchema)
  .max(MAX_VARIANTS, `Up to ${MAX_VARIANTS} variants`)
  .refine((vs) => new Set(vs.map((v) => v.name.toLowerCase())).size === vs.length, "Each variant needs a different name");

const productFields = {
  name: z.string().trim().min(2, "Product name is too short").max(120),
  categoryId: z.uuid().nullable().optional(),
  // The shop's own categories (buttons on its store page).
  collectionIds: z.array(z.uuid()).max(10, "Put a product in up to 10 categories").optional(),
  description: optionalDescription,
  priceMode: z.enum(["SHOWN", "CALL_FOR_PRICE"]).default("SHOWN"),
  priceKobo: price.nullable().optional(),
  costKobo: cost.nullable().optional(),
  // Lowest price staff may sell at without approval.
  minPriceKobo: price.nullable().optional(),
  priceTiers: priceTiersSchema.optional(),
  barcode,
  quantity: stockQty.default(0),
  isActive: z.boolean().default(true),
  // Buyers can send a price offer from the storefront.
  negotiable: z.boolean().default(false),
  variantOptions: variantOptionsSchema.optional(),
  variants: variantsSchema.optional(),
};

const tiersBelowPrice = (p) =>
  !p.priceTiers || p.priceKobo == null || p.priceTiers.every((t) => t.priceKobo < p.priceKobo);
const tierMessage = { message: "Bulk prices must be lower than the normal price", path: ["priceTiers"] };

// Call-for-price products have no price and no bulk prices.
const clearPriceIfCall = (p) => (p.priceMode === "CALL_FOR_PRICE" ? { ...p, priceKobo: null, priceTiers: null } : p);

const createProductSchema = z
  .object(productFields)
  .refine((p) => p.priceMode === "CALL_FOR_PRICE" || p.priceKobo != null, {
    message: "Enter a price, or choose \"Call for price\"",
    path: ["priceKobo"],
  })
  .refine(tiersBelowPrice, tierMessage)
  .transform(clearPriceIfCall);

// No defaults on update, so omitted fields stay as they are.
const updateProductSchema = z
  .object({
    ...productFields,
    priceMode: z.enum(["SHOWN", "CALL_FOR_PRICE"]),
    quantity: stockQty,
    isActive: z.boolean(),
    negotiable: z.boolean(),
  })
  .partial()
  .refine(tiersBelowPrice, tierMessage)
  .transform((p) => (p.priceMode === "CALL_FOR_PRICE" ? clearPriceIfCall(p) : p));

module.exports = { barcode, createProductSchema, updateProductSchema, priceTiersSchema, MAX_PRICE_KOBO };
