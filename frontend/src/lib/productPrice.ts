import { formatPrice, money } from "./format";
import { percentOff } from "./pricing";
import type { PriceMode, PriceTier } from "./types";

type Priced = {
  priceKobo: number | null;
  priceMode: PriceMode;
  priceTiers?: PriceTier[] | null;
  variants?: { priceKobo: number | null }[];
  sale?: { percentBps: number; endsAt: string } | null;
};

// "₦45,000", or "From ₦40,000" when variants are priced differently.
export const priceLabel = (p: Priced) => {
  if (p.priceMode === "CALL_FOR_PRICE" || p.priceKobo == null) return formatPrice(p.priceKobo, p.priceMode);
  const prices = [p.priceKobo, ...(p.variants ?? []).map((v) => v.priceKobo).filter((k): k is number => k != null)];
  const min = percentOff(Math.min(...prices), p.sale?.percentBps);
  return prices.some((k) => k !== prices[0]) ? `From ${money(min)}` : money(min);
};

// The price before a flash sale ("₦50,000", shown struck through), or null when there's no sale.
export const wasLabel = (p: Priced) => {
  if (!p.sale || p.priceMode === "CALL_FOR_PRICE" || p.priceKobo == null) return null;
  return money(Math.min(p.priceKobo, ...(p.variants ?? []).map((v) => v.priceKobo).filter((k): k is number => k != null)));
};

// "20% off" for a running flash sale.
export const saleBadge = (p: Priced) => (p.sale && p.priceMode !== "CALL_FOR_PRICE" ? `${p.sale.percentBps / 100}% off` : null);

// "₦40,000 each for 6+" for the best bulk deal.
export const bulkLabel = (p: Priced) => {
  if (p.priceMode === "CALL_FOR_PRICE" || !p.priceTiers?.length) return null;
  const first = p.priceTiers[0];
  return `${money(first.priceKobo)} each for ${first.minQty}+`;
};
