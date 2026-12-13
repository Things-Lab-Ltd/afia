const { can } = require("../access/permissions");

const variantSelect = {
  id: true,
  name: true,
  attributes: true,
  priceKobo: true,
  quantity: true,
  position: true,
  isActive: true,
};

// What buyers see of a product. No cost prices, no hidden variants.
const publicProductSelect = {
  id: true,
  name: true,
  description: true,
  priceKobo: true,
  priceMode: true,
  priceTiers: true,
  // "Price updated 3 days ago" on the product page.
  priceUpdatedAt: true,
  quantity: true,
  variantOptions: true,
  negotiable: true,
  images: { orderBy: { position: "asc" }, select: { url: true } },
  variants: { where: { isActive: true }, orderBy: { position: "asc" }, select: variantSelect },
};

const serializePublicProduct = (product) => {
  const out = { ...product };
  if (out.priceMode === "CALL_FOR_PRICE") {
    out.priceTiers = null;
    if (out.variants) out.variants = out.variants.map((v) => ({ ...v, priceKobo: null }));
  }
  if (out.variants) out.variants = out.variants.map(({ isActive, position, ...v }) => v);
  return out;
};

// Cost and minimum prices are for owners and managers. Staff who saw the minimum would sell at it.
const HIDDEN_FROM_STAFF = ["costKobo", "minPriceKobo"];
const strip = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => !HIDDEN_FROM_STAFF.includes(k)));

const serializeForRole = (product, role) => {
  if (can(role, "product.cost")) return product;
  const rest = strip(product);
  if (rest.variants) rest.variants = rest.variants.map(strip);
  return rest;
};

module.exports = { publicProductSelect, serializePublicProduct, serializeForRole, variantSelect };
