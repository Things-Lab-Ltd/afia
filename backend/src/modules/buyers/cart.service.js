const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");

// A signed-in buyer's carts, one per shop, kept so they follow the buyer to any phone and store link.
// The phone keeps its own copy (lib/cart.ts) and sends the whole cart for a shop when it changes.
// Only ids and quantities are kept: prices and stock are read fresh, and orders are priced by the server.

const MAX_CARTS = 30;
const MAX_LINES = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The same line shapes the order form takes (orders/order.schemas.js).
const lineSchema = z.union([
  z
    .object({
      productId: z.uuid(),
      variantId: z.uuid().optional(),
      quantity: z.number().int().min(1).max(999),
      offerToken: z.string().regex(/^[0-9a-f]{32}$/).optional(),
    })
    .strict(),
  z.object({ bundleId: z.uuid(), quantity: z.number().int().min(1).max(999) }).strict(),
]);

const cartSchema = z
  .object({ lines: z.array(lineSchema).max(MAX_LINES, `Up to ${MAX_LINES} different items per order`) })
  .strict();

const shopCard = { id: true, name: true, slug: true, subdomain: true, logoUrl: true, type: true, status: true };

const listCarts = async (userId) => {
  const rows = await prisma.savedCart.findMany({
    where: { userId, shop: { status: { not: "SUSPENDED" } } },
    orderBy: { updatedAt: "desc" },
    take: MAX_CARTS,
    select: { lines: true, updatedAt: true, shop: { select: shopCard } },
  });
  return rows.map(({ shop, lines, updatedAt }) => ({ shop, lines, updatedAt }));
};

// Replaces this shop's cart. An empty cart is removed.
const saveCart = async (userId, shopId, { lines }) => {
  if (!lines.length) return removeCart(userId, shopId);
  const shop = UUID.test(shopId) ? await prisma.shop.findUnique({ where: { id: shopId }, select: { status: true } }) : null;
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  const where = { userId_shopId: { userId, shopId } };
  const existing = await prisma.savedCart.findUnique({ where, select: { userId: true } });
  if (!existing && (await prisma.savedCart.count({ where: { userId } })) >= MAX_CARTS) {
    throw new AppError(400, `You have carts at ${MAX_CARTS} shops. Check out or empty one to start another.`);
  }
  await prisma.savedCart.upsert({ where, create: { userId, shopId, lines }, update: { lines } });
};

const removeCart = (userId, shopId) => prisma.savedCart.deleteMany({ where: { userId, shopId: String(shopId) } });

module.exports = { cartSchema, listCarts, saveCart, removeCart, MAX_CARTS };
