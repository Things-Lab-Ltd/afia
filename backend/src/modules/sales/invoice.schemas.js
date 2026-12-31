const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");

const kobo = z.number().int().min(0).max(MAX_PRICE_KOBO);
const paymentMethod = z.enum(["CASH", "TRANSFER", "POS", "OTHER"]);

const optionalPhone = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value) return null;
    const phone = normalizeNigerianPhone(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Enter a valid Nigerian mobile number" });
      return z.NEVER;
    }
    return phone;
  });

// A line is either a product from stock (price defaults to the product's) or free text with a price.
const itemSchema = z
  .object({
    productId: z.uuid().optional(),
    // Required when the product has variants.
    variantId: z.uuid().optional(),
    description: z.string().trim().min(1).max(200).optional(),
    unitPriceKobo: kobo.optional(),
    quantity: z.number().int().min(1, "Quantity must be at least 1").max(100_000),
  })
  .refine((i) => i.productId || (i.description && i.unitPriceKobo !== undefined), {
    message: "Each item needs a product, or a description and price",
  });

const createInvoiceSchema = z
  .object({
  customer: z
    .object({
      id: z.uuid().optional(),
      name: z.string().trim().min(1).max(80).optional(),
      phone: optionalPhone,
      // So the receipt shows under My orders for a buyer with this (confirmed) email on Afia.
      email: z.preprocess(
        (v) => (typeof v === "string" && !v.trim() ? undefined : v),
        z.string().trim().toLowerCase().max(254).pipe(z.email({ error: "That email doesn't look right, like ada@gmail.com" })).optional()
      ),
    })
    .optional()
    .nullable(),
  items: z.array(itemSchema).min(1, "Add at least one item").max(50),
  discountKobo: kobo.default(0),
  deliveryKobo: kobo.default(0),
  note: z.string().trim().max(500).optional().nullable(),
  dueAt: z.coerce.date().optional().nullable(),
  // Set when the money has already been received: records the sale and issues a receipt at once.
  // toShopAccount: a transfer into the shop's Afia account number (confirms itself when it lands).
  paid: z.object({ method: paymentMethod, toShopAccount: z.boolean().default(false) }).optional(),
  // Sold on credit: the customer takes the goods now and pays later, maybe in parts.
  credit: z
    .object({ firstPayment: z.object({ amountKobo: kobo.min(1), method: paymentMethod }).optional() })
    .optional(),
  // Use the customer's loyalty reward on this sale (they must have earned it).
  loyalty: z.boolean().default(false),
  // Confirms the sale even if it takes more than is in stock.
  force: z.boolean().default(false),
  // Made by the app for each sale. Sending the same sale again (e.g. after being offline) is safe.
  clientRef: z.uuid().optional(),
  // When a sale recorded offline actually happened. Used only with clientRef, up to 72 hours back.
  soldAt: z.coerce.date().optional(),
})
  .refine((d) => !(d.paid && d.credit), { message: "A sale is either paid now or on credit, not both", path: ["credit"] })
  .refine((d) => !d.credit || d.customer?.id || d.customer?.name, {
    message: "Add the customer's name so you know who owes",
    path: ["customer"],
  });

// Part (or full) payment towards a credit sale.
const paymentSchema = z.object({
  amountKobo: kobo.min(1, "Enter how much they paid"),
  method: paymentMethod,
  note: z.string().trim().max(200).optional(),
});

const payInvoiceSchema = z.object({
  method: paymentMethod,
  toShopAccount: z.boolean().default(false),
  force: z.boolean().default(false),
});

const listInvoicesSchema = z.object({
  status: z.enum(["UNPAID", "PAID", "CANCELLED"]).optional(),
  q: z.string().trim().max(80).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unconfirmed: z
    .enum(["1", "true"])
    .optional()
    .transform((v) => Boolean(v)),
  // Storefront orders: all, still to deal with, or finished (paid/cancelled/completed).
  orders: z.enum(["all", "open", "done"]).optional(),
  // Credit sales not yet fully paid.
  owing: z
    .enum(["1", "true"])
    .optional()
    .transform((v) => Boolean(v)),
});

const stockSchema = z.object({
  change: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, "Change can't be zero"),
  reason: z.enum(["RESTOCK", "ADJUSTMENT"]),
  note: z.string().trim().max(200).optional(),
  // Required when the product has variants.
  variantId: z.uuid().optional(),
});

module.exports = { createInvoiceSchema, payInvoiceSchema, paymentSchema, listInvoicesSchema, stockSchema };
