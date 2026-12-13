// Unit price for a sale line.
// - A variant with its own price always sells at that price.
// - Otherwise the product price applies, lowered by the best bulk tier the quantity reaches.
// totalQty is how many of this product (all variants together) are on the invoice, so
// "6 pairs in mixed sizes" still gets the 6+ price.
const tierPrice = (tiers, totalQty) => {
  if (!Array.isArray(tiers)) return null;
  let best = null;
  for (const t of tiers) {
    if (totalQty >= t.minQty && (best === null || t.minQty > best.minQty)) best = t;
  }
  return best ? best.priceKobo : null;
};

const unitPriceFor = ({ productPriceKobo, variantPriceKobo = null, tiers = null, totalQty = 1 }) => {
  if (variantPriceKobo != null) return Number(variantPriceKobo);
  if (productPriceKobo == null) return null;
  return tierPrice(tiers, totalQty) ?? Number(productPriceKobo);
};

module.exports = { tierPrice, unitPriceFor };
