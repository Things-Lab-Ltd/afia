const prisma = require("../../config/prismaClient");

// Percent off a unit price (basis points), rounded to the kobo. Mirrored in the web app (lib/pricing.ts).
const percentOff = (unitKobo, bps) => (bps ? Math.round((unitKobo * (10_000 - bps)) / 10_000) : unitKobo);

// The best flash sale running now for each product: Map productId → { bps, endsAt }.
const activeFlash = async (shopId, productIds, db = prisma) => {
  if (!productIds.length) return new Map();
  const now = new Date();
  const rows = await db.flashSaleItem.findMany({
    where: { productId: { in: productIds }, sale: { shopId, startsAt: { lte: now }, endsAt: { gt: now } } },
    select: { productId: true, sale: { select: { percentBps: true, endsAt: true } } },
  });
  const best = new Map();
  for (const r of rows) {
    const cur = best.get(r.productId);
    if (!cur || r.sale.percentBps > cur.bps) best.set(r.productId, { bps: r.sale.percentBps, endsAt: r.sale.endsAt });
  }
  return best;
};

// What buyers see of each product right now: `sale: { percentBps, endsAt } | null` for the was/now
// price, and quantities less the stock kept aside for other buyers' orders (paying, reserved).
const withFlash = async (shopId, products) => {
  const ids = products.map((p) => p.id);
  const [flash, held] = await Promise.all([activeFlash(shopId, ids), require("../payments/holds").heldQuantities(prisma, ids)]);
  const free = (qty, k) => (typeof qty === "number" ? Math.max(0, qty - (held.get(k) ?? 0)) : qty);
  return products.map((p) => {
    const f = flash.get(p.id);
    const out = { ...p, sale: f ? { percentBps: f.bps, endsAt: f.endsAt } : null };
    if (held.size) {
      if (Array.isArray(p.variants) && p.variants.length) {
        out.variants = p.variants.map((v) => ({ ...v, quantity: free(v.quantity, `v:${v.id}`) }));
        const heldHere = p.variants.reduce((s, v) => s + (held.get(`v:${v.id}`) ?? 0), 0);
        out.quantity = typeof p.quantity === "number" ? Math.max(0, p.quantity - heldHere) : p.quantity;
      } else out.quantity = free(p.quantity, `p:${p.id}`);
    }
    return out;
  });
};

module.exports = { percentOff, activeFlash, withFlash };
