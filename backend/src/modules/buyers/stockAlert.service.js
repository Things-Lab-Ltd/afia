const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { notify } = require("../notifications/notification.service");

const MAX_ALERTS = 200;
const BATCH = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "Tell me when it's back" on a sold-out product (or one option of it).
const watch = async (userId, productId, variantId = null) => {
  if (!UUID.test(String(productId)) || (variantId && !UUID.test(String(variantId)))) throw new AppError(404, "Product not found");
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { isActive: true, quantity: true, shop: { select: { status: true } }, variants: { where: { isActive: true }, select: { id: true, quantity: true } } },
  });
  if (!product || !product.isActive || product.shop.status === "SUSPENDED") throw new AppError(404, "Product not found");
  const variant = variantId ? product.variants.find((v) => v.id === variantId) : null;
  if (variantId && !variant) throw new AppError(400, "That option isn't available");
  if (!variantId && product.variants.length) throw new AppError(400, "Choose which one (size, colour…) first");
  if ((variant ? variant.quantity : product.quantity) > 0) throw new AppError(400, "It's in stock now");
  const variantKey = variantId ?? "";
  const existing = await prisma.stockAlert.findUnique({ where: { userId_productId_variantKey: { userId, productId, variantKey } } });
  if (existing) return null;
  if ((await prisma.stockAlert.count({ where: { userId } })) >= MAX_ALERTS) throw new AppError(400, `You can wait for up to ${MAX_ALERTS} items`);
  await prisma.stockAlert.create({ data: { userId, productId, variantId, variantKey } }).catch((err) => {
    if (err.code !== "P2002") throw err;
  });
  return null;
};

const unwatch = (userId, productId, variantId = null) =>
  prisma.stockAlert.deleteMany({ where: { userId, productId: String(productId), variantKey: variantId ? String(variantId) : "" } });

// Which options of this product the buyer is waiting for ("" = the product itself).
const watching = async (userId, productId) => {
  if (!UUID.test(String(productId))) return [];
  const rows = await prisma.stockAlert.findMany({ where: { userId, productId }, select: { variantKey: true } });
  return rows.map((r) => r.variantKey);
};

// Worker: sends one batch of alerts the trigger marked ready. Still in stock → notify and delete;
// sold out again or hidden → wait for the next restock. Returns how many it handled.
const runStockAlertsOnce = () =>
  prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw`
        SELECT a."id", a."userId", a."productId", a."variantId",
               p."name", p."isActive" AS "productActive", p."quantity" AS "productQty", s."status" AS "shopStatus",
               v."name" AS "variantName", v."isActive" AS "variantActive", v."quantity" AS "variantQty"
        FROM "StockAlert" a
        JOIN "Product" p ON p."id" = a."productId"
        JOIN "Shop" s ON s."id" = p."shopId"
        LEFT JOIN "ProductVariant" v ON v."id" = a."variantId"
        WHERE a."readyAt" IS NOT NULL
        ORDER BY a."readyAt"
        LIMIT ${BATCH}
        FOR UPDATE OF a SKIP LOCKED`;
      if (!rows.length) return 0;
      const send = new Map();
      const notYet = [];
      for (const r of rows) {
        const inStock = r.variantId ? r.variantActive && r.variantQty > 0 : r.productQty > 0;
        if (!r.productActive || r.shopStatus === "SUSPENDED" || !inStock) {
          notYet.push(r.id);
          continue;
        }
        const key = `${r.productId}:${r.variantId ?? ""}`;
        if (!send.has(key)) send.set(key, { ...r, userIds: [], ids: [] });
        send.get(key).userIds.push(r.userId);
        send.get(key).ids.push(r.id);
      }
      for (const item of send.values()) {
        const name = item.variantId ? `${item.name} (${item.variantName})` : item.name;
        await notify(tx, { userIds: item.userIds, type: "stock.back", title: "Back in stock", body: `${name} is available again`, url: `/p/${item.productId}` });
        await tx.stockAlert.deleteMany({ where: { id: { in: item.ids } } });
      }
      if (notYet.length) await tx.stockAlert.updateMany({ where: { id: { in: notYet } }, data: { readyAt: null } });
      return rows.length;
    },
    { timeout: 30_000 }
  );

module.exports = { watch, unwatch, watching, runStockAlertsOnce };
