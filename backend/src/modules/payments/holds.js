// Stock kept aside for orders (paying online, pay small small, reserved in store).
// Available to a new storefront order = stock − what other live holds keep aside.

const key = (productId, variantId) => (variantId ? `v:${variantId}` : `p:${productId}`);

// Map "p:<productId>" / "v:<variantId>" → quantity held by live holds (optionally not this invoice's).
const heldQuantities = async (db, productIds, excludeInvoiceId = null) => {
  if (!productIds.length) return new Map();
  const rows = await db.stockHold.groupBy({
    by: ["productId", "variantId"],
    where: { productId: { in: productIds }, expiresAt: { gt: new Date() }, ...(excludeInvoiceId && { invoiceId: { not: excludeInvoiceId } }) },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [key(r.productId, r.variantId), r._sum.quantity ?? 0]));
};

// One hold per stock item (product, or option of a product).
const createHoldsInTx = async (tx, invoiceId, items, expiresAt) => {
  const merged = new Map();
  for (const i of items) {
    const k = key(i.productId, i.variantId);
    const cur = merged.get(k) ?? { productId: i.productId, variantId: i.variantId ?? null, quantity: 0 };
    cur.quantity += i.quantity;
    merged.set(k, cur);
  }
  await tx.stockHold.createMany({ data: [...merged.values()].map((h) => ({ ...h, invoiceId, expiresAt })) });
};

const releaseHoldsInTx = (tx, invoiceId) => tx.stockHold.deleteMany({ where: { invoiceId } });
const extendHoldsInTx = (tx, invoiceId, expiresAt) => tx.stockHold.updateMany({ where: { invoiceId }, data: { expiresAt } });

// Locks the products in a stable order, so concurrent checkouts for the same items queue up.
const lockProductsInTx = async (tx, productIds) => {
  for (const id of [...new Set(productIds)].sort()) await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;
};

module.exports = { key, heldQuantities, createHoldsInTx, releaseHoldsInTx, extendHoldsInTx, lockProductsInTx };
