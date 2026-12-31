const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { publicProductSelect, serializePublicProduct } = require("../products/product.serialize");
const { withFlash } = require("../promotions/flash");
const { logFollow, tellShop } = require("./followers.service");

const MAX_SAVED = 500;
const HISTORY_PAGE = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const shopCard = { id: true, name: true, slug: true, subdomain: true, logoUrl: true, type: true, area: true, status: true };

const liveShop = async (shopId) => {
  const shop = UUID.test(shopId) ? await prisma.shop.findUnique({ where: { id: shopId }, select: { id: true, status: true } }) : null;
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  return shop;
};

// What this buyer has saved, as ids, so pages can show filled hearts and "Following".
const savedIds = async (userId) => {
  const [shops, products] = await Promise.all([
    prisma.savedShop.findMany({ where: { userId }, select: { shopId: true, follow: true }, take: MAX_SAVED }),
    prisma.wishlistItem.findMany({ where: { userId }, select: { productId: true }, take: MAX_SAVED }),
  ]);
  return { shops: shops.map((s) => ({ id: s.shopId, follow: s.follow })), products: products.map((p) => p.productId) };
};

// Save a shop (and optionally follow it for flash-sale alerts).
const saveShop = async (userId, shopId, follow) => {
  await liveShop(shopId);
  const existing = await prisma.savedShop.findUnique({ where: { userId_shopId: { userId, shopId } } });
  if (!existing && (await prisma.savedShop.count({ where: { userId } })) >= MAX_SAVED) throw new AppError(400, `You can save up to ${MAX_SAVED} shops`);
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.savedShop.upsert({
      where: { userId_shopId: { userId, shopId } },
      create: { userId, shopId, follow: Boolean(follow) },
      update: follow == null ? {} : { follow },
      select: { shopId: true, follow: true },
    });
    if (follow) await logFollow(tx, shopId, userId);
    return row;
  });
  // Told now rather than left to the worker; if it fails, the worker does it. The follow stands.
  if (follow && !existing?.follow) await tellShop(shopId).catch((err) => console.error("follower news:", err.message));
  return saved;
};

const unsaveShop = (userId, shopId) => prisma.savedShop.deleteMany({ where: { userId, shopId: String(shopId) } });

const listSavedShops = async (userId) => {
  const rows = await prisma.savedShop.findMany({
    where: { userId, shop: { status: { not: "SUSPENDED" } } },
    orderBy: { createdAt: "desc" },
    take: MAX_SAVED,
    select: { follow: true, createdAt: true, shop: { select: shopCard } },
  });
  return rows.map(({ shop, follow, createdAt }) => ({ ...shop, follow, savedAt: createdAt }));
};

const addToWishlist = async (userId, productId) => {
  const product = UUID.test(productId)
    ? await prisma.product.findUnique({ where: { id: productId }, select: { id: true, isActive: true, shop: { select: { status: true } } } })
    : null;
  if (!product || !product.isActive || product.shop.status === "SUSPENDED") throw new AppError(404, "Product not found");
  const existing = await prisma.wishlistItem.findUnique({ where: { userId_productId: { userId, productId } } });
  if (existing) return null;
  if ((await prisma.wishlistItem.count({ where: { userId } })) >= MAX_SAVED) throw new AppError(400, `Your wishlist can hold up to ${MAX_SAVED} items`);
  await prisma.wishlistItem.create({ data: { userId, productId } }).catch((err) => {
    if (err.code !== "P2002") throw err;
  });
  return null;
};

const removeFromWishlist = (userId, productId) => prisma.wishlistItem.deleteMany({ where: { userId, productId: String(productId) } });

// Wishlist with current prices (flash sales included). Hidden products show as unavailable.
const listWishlist = async (userId) => {
  const rows = await prisma.wishlistItem.findMany({
    where: { userId, product: { shop: { status: { not: "SUSPENDED" } } } },
    orderBy: { createdAt: "desc" },
    take: MAX_SAVED,
    select: { product: { select: { ...publicProductSelect, isActive: true, shopId: true, shop: { select: shopCard } } } },
  });
  const byShop = new Map();
  for (const { product } of rows) {
    const { isActive, shop, shopId, ...rest } = product;
    if (!byShop.has(shopId)) byShop.set(shopId, []);
    byShop.get(shopId).push({ product: serializePublicProduct(rest), shop, available: isActive });
  }
  const out = [];
  for (const [shopId, items] of byShop) {
    const priced = await withFlash(shopId, items.map((i) => i.product));
    items.forEach((i, k) => out.push({ ...i, product: priced[k] }));
  }
  // Keep the newest-first order.
  const order = new Map(rows.map((r, k) => [r.product.id, k]));
  return out.sort((a, b) => order.get(a.product.id) - order.get(b.product.id));
};

const encode = (row) => Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString("base64url");
const decode = (cursor) => {
  const [at, id] = Buffer.from(String(cursor), "base64url").toString().split("|");
  const date = new Date(at);
  if (!id || !UUID.test(id) || Number.isNaN(date.getTime())) throw new AppError(400, "Bad page cursor");
  return { createdAt: date, id };
};

// Every sale and order made with this buyer's confirmed email or proven phone, newest first.
// Only contacts the account has PROVEN count (a confirmed email, or a phone from an SMS code):
// a typed-in contactPhone never does, or anyone could type a number and read a stranger's receipts.
// Links go to the shareable invoice / receipt page.
const orderHistory = async ({ id }, cursor) => {
  // The request's user carries only the basics; the contacts come from the account itself.
  const user = await prisma.user.findUnique({ where: { id }, select: { email: true, emailVerifiedAt: true, phone: true } });
  const mine = [
    ...(user.email && user.emailVerifiedAt ? [{ customerEmail: user.email }] : []),
    ...(user.phone ? [{ customerPhone: user.phone }] : []),
  ];
  // Nothing proven to match (never query a null contact).
  if (!mine.length) return { orders: [], nextCursor: null };
  const after = cursor ? decode(cursor) : null;
  const rows = await prisma.invoice.findMany({
    where: {
      status: { not: "CANCELLED" },
      AND: [{ OR: mine }, ...(after ? [{ OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }] : [])],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: HISTORY_PAGE + 1,
    select: {
      id: true,
      createdAt: true,
      number: true, invoiceRef: true,
      receiptNumber: true, receiptRef: true,
      status: true,
      source: true,
      orderStatus: true,
      fulfillment: true,
      totalKobo: true,
      paidAt: true,
      publicToken: true,
      _count: { select: { items: true } },
      shop: { select: { name: true, slug: true, subdomain: true, logoUrl: true } },
    },
  });
  const more = rows.length > HISTORY_PAGE;
  const page = more ? rows.slice(0, HISTORY_PAGE) : rows;
  return {
    orders: page.map(({ id, _count, ...r }) => ({ ...r, itemCount: _count.items })),
    nextCursor: more ? encode(page[page.length - 1]) : null,
  };
};

module.exports = { savedIds, saveShop, unsaveShop, listSavedShops, addToWishlist, removeFromWishlist, listWishlist, orderHistory };
