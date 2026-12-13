import type { PriceTier } from "./types";

// Mirrors the server (backend/src/utils/pricing.js) so totals on screen match the saved invoice.
// A variant with its own price sells at that price; otherwise the product price, lowered by the best bulk
// tier the product's total quantity on the sale reaches (mixed sizes/colours count together).
export const tierFor = (tiers: PriceTier[] | null | undefined, totalQty: number) => {
  let best: PriceTier | null = null;
  for (const t of tiers ?? []) if (totalQty >= t.minQty && (!best || t.minQty > best.minQty)) best = t;
  return best;
};

// Percent off (basis points), rounded to the kobo, as the server does (promotions/flash.js).
export const percentOff = (unitKobo: number, bps: number | null | undefined) => (bps ? Math.round((unitKobo * (10_000 - bps)) / 10_000) : unitKobo);

export const unitPriceFor = ({
  productPriceKobo,
  variantPriceKobo = null,
  tiers,
  totalQty,
}: {
  productPriceKobo: number | null;
  variantPriceKobo?: number | null;
  tiers?: PriceTier[] | null;
  totalQty: number;
}) => {
  if (variantPriceKobo != null) return variantPriceKobo;
  if (productPriceKobo == null) return null;
  return tierFor(tiers, totalQty)?.priceKobo ?? productPriceKobo;
};
