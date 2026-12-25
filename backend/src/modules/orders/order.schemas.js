const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");

const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeNigerianPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a Nigerian phone number, like 0803 123 4567" });
    return n ?? z.NEVER;
  });

// What a buyer sends. Prices are never taken from here: the server prices every line itself.
const placeOrderSchema = z
  .object({
    items: z
      .array(
        z.union([
          z
            .object({
              productId: z.uuid(),
              variantId: z.uuid().optional(),
              quantity: z.number().int().min(1).max(999),
              // An accepted "Make an offer": this line is sold at the agreed price.
              offerToken: z.string().regex(/^[0-9a-f]{32}$/).optional(),
            })
            .strict(),
          z.object({ bundleId: z.uuid(), quantity: z.number().int().min(1).max(20) }).strict(),
        ])
      )
      .min(1, "Your cart is empty")
      .max(30, "Up to 30 different items per order")
      .refine((items) => items.filter((i) => i.offerToken).length <= 1, "One offer per order"),
    discountCode: z.string().trim().toUpperCase().max(20).optional(),
    buyer: z
      .object({
        name: z.string().trim().min(2, "Enter your name").max(80),
        phone,
        // Optional: where the payment receipt goes.
        email: z.union([z.literal(""), z.email("That email doesn't look right").max(254)]).optional(),
      })
      .strict(),
    fulfillment: z.enum(["PICKUP", "DELIVERY"]),
    zoneId: z.uuid().optional(),
    address: z.string().trim().max(300).optional(),
    note: z.string().trim().max(300).optional(),
    // Physical shops only: ask the seller to keep the items aside.
    reserve: z.boolean().default(false),
    // Pay the shop on delivery/pickup (default), pay now online, or pay small small (online, in parts).
    payment: z.enum(["ON_DELIVERY", "ONLINE", "LAYAWAY"]).default("ON_DELIVERY"),
    // The Daily Post link the buyer came from, if any (counted in the post's results).
    postCode: z.string().regex(/^[A-Za-z0-9_-]{6,16}$/).optional(),
    // Pay small small: the first payment, if more than the shop's minimum.
    depositKobo: z.number().int().min(100).max(1_000_000_000_00).optional(),
    // Made by the buyer's browser per checkout, so a double tap or retry places one order.
    clientRef: z.uuid(),
  })
  .strict()
  .refine((d) => d.fulfillment === "PICKUP" || (d.address && d.address.length >= 5), { message: "Enter the delivery address", path: ["address"] })
  .refine((d) => !d.reserve || d.fulfillment === "PICKUP", { message: "Only pickup orders can be reserved", path: ["reserve"] })
  .refine((d) => !d.reserve || d.payment === "ON_DELIVERY", { message: "Paid orders are kept for you anyway", path: ["reserve"] })
  .refine((d) => d.depositKobo == null || d.payment === "LAYAWAY", { message: "A first payment is for pay small small", path: ["depositKobo"] });

const orderStatusSchema = z.object({ status: z.enum(["CONFIRMED", "ON_THE_WAY", "READY_FOR_PICKUP", "COMPLETED"]) });

const orderingSchema = z
  .object({
    acceptsOrders: z.boolean(),
    zones: z
      .array(z.object({ name: z.string().trim().min(2).max(60), feeKobo: z.number().int().min(0).max(10_000_000) }))
      .max(30)
      .refine((zs) => new Set(zs.map((z) => z.name.toLowerCase())).size === zs.length, "Each delivery area needs a different name"),
  })
  .strict();

module.exports = { placeOrderSchema, orderStatusSchema, orderingSchema };
