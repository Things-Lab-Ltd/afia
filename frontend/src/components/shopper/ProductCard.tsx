"use client";

import Link from "next/link";
import { BadgeCheck, Globe, MapPin, ShoppingBag, Store } from "lucide-react";
import { addToCart } from "@/lib/cart";
import { formatDistance, money } from "@/lib/format";
import type { CatalogProduct } from "@/lib/types";
import { ProductThumb } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import StallTag, { stallText } from "./StallTag";

// One product in the search results: add it to that shop's cart, or go to the shop.
export default function ProductCard({ product: p }: { product: CatalogProduct }) {
  const toast = useToast();
  const href = `/p/${p.id}`;
  const shopHref = `/s/${p.shop.slug}`;
  const askPrice = p.priceMode === "CALL_FOR_PRICE" || p.priceKobo == null;
  const soldOut = p.quantity <= 0;

  const add = () => {
    try {
      addToCart(p.shop, { productId: p.id, quantity: 1 }, p.quantity);
      toast(`Added to your cart at ${p.shop.name}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't add that to your cart", "error");
    }
  };

  // What the main button does depends on the item: some need a choice or a word with the seller first.
  const action = soldOut
    ? { label: "Out of stock" }
    : askPrice
      ? { label: "Ask for price", href }
      : p.hasVariants
        ? { label: "Choose options", href }
        : !p.shop.acceptsOrders
          ? { label: "See details", href }
          : { label: "Add to cart", onClick: add };
  const main = "flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition active:scale-[0.98]";

  const stall = p.shop.type === "PHYSICAL" ? stallText(p.shop) : null;

  return (
    <article className="group flex flex-col rounded-[26px] bg-white p-1.5 shadow-soft ring-1 ring-stone-900/5 transition hover:shadow-lift">
      <Link href={href} className="relative block aspect-square overflow-hidden rounded-[20px] bg-stone-100">
        <ProductThumb src={p.imageUrl} name={p.name} className="size-full transition duration-300 group-hover:scale-[1.03]" />
        {p.sale && (
          <span className="absolute left-2 top-2 rounded-full bg-marigold-400 px-2.5 py-1 text-xs font-bold text-brand-950 shadow-soft">
            {p.sale.percentBps / 100}% off
          </span>
        )}
        {p.distanceM != null && (
          <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-soft">
            <MapPin className="size-3.5 text-brand-700" /> {formatDistance(p.distanceM)}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col px-2.5 pb-2.5 pt-3 sm:px-3">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p className={cn("font-display text-xl font-semibold tabular leading-tight tracking-tight", askPrice && "text-base text-stone-500")}>
            {askPrice ? "Call for price" : `${p.priceVaries ? "From " : ""}${money(p.priceKobo!)}`}
          </p>
          {p.wasKobo != null && <p className="text-sm text-stone-400 line-through tabular">{money(p.wasKobo)}</p>}
        </div>
        <Link href={href} className="mt-0.5 line-clamp-2 min-h-[2.5rem] text-sm leading-5 text-stone-700 hover:text-brand-800 sm:text-[15px]">
          {p.name}
        </Link>
        <Link href={shopHref} className="mt-2 flex min-w-0 items-center gap-1 text-xs font-semibold text-ink hover:text-brand-800 sm:text-sm">
          <span className="truncate">{p.shop.name}</span>
          {p.shop.status === "VERIFIED" && <BadgeCheck className="size-3.5 shrink-0 text-brand-600" aria-label="Verified shop" />}
        </Link>
        <div className="mt-1.5 min-w-0">
          {p.shop.type === "ONLINE" ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-[3px] text-[11px] font-bold text-brand-800">
              <Globe className="size-3" /> Online · delivers
            </span>
          ) : stall ? (
            <StallTag size="sm">{stall}</StallTag>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-500">
              <MapPin className="size-3" /> Walk-in shop
            </span>
          )}
        </div>
        {!soldOut && p.quantity <= 3 && <p className="mt-1.5 text-xs font-semibold text-marigold-700">Only {p.quantity} left</p>}

        <div className="mt-auto flex gap-2 pt-3">
          {action.onClick ? (
            <button type="button" onClick={action.onClick} className={cn(main, "bg-brand-700 text-white hover:bg-brand-800")}>
              <ShoppingBag className="hidden size-4 shrink-0 sm:block" />
              <span className="truncate">{action.label}</span>
            </button>
          ) : action.href ? (
            <Link href={action.href} className={cn(main, "bg-brand-50 text-brand-800 hover:bg-brand-100")}>
              <span className="truncate">{action.label}</span>
            </Link>
          ) : (
            <span className={cn(main, "bg-stone-100 text-stone-500")}>{action.label}</span>
          )}
          <Link
            href={shopHref}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-stone-700 ring-1 ring-inset ring-stone-200 transition hover:bg-stone-50"
            aria-label={`Visit ${p.shop.name}`}
            title="Visit store"
          >
            <Store className="size-4.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}
