"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Cloud, ShoppingBag, Store, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { signInToSave } from "@/lib/buyer";
import { type Cart, cartCount, clearCart, useAllCarts } from "@/lib/cart";
import type { PublicProductSummary } from "@/lib/types";
import ShopperHeader from "@/components/shopper/ShopperHeader";
import { Avatar, ProductThumb, Skeleton } from "@/components/ui/Display";
import { money } from "@/lib/format";
import { percentOff, unitPriceFor } from "@/lib/pricing";
import { cn } from "@/components/ui/cn";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import AccountLink from "@/components/shopper/AccountLink";

// Every cart the buyer has, one per shop. Each shop takes its own order, so each checks out on its own.
export default function CartsPage() {
  const carts = useAllCarts();
  const { user, loading, onShopPhone } = useAuth();
  const total = carts.reduce((n, c) => n + cartCount(c), 0);

  return (
    <div className="min-h-dvh">
      <ShopperHeader />
      <main className="mx-auto max-w-2xl px-3 pb-16 pt-6 sm:px-4 sm:pt-10">
        <h1 className="inline-block border-b-[5px] border-marigold-400 pb-1 font-display text-[clamp(2.4rem,7vw,3.6rem)] font-bold leading-[0.95] tracking-[-0.03em] text-brand-950 [font-stretch:80%]">
          Your cart
        </h1>
        <p className="mt-3 text-stone-600">
          {carts.length
            ? `${total} ${total === 1 ? "item" : "items"} from ${carts.length} ${carts.length === 1 ? "shop" : "shops"}. ${carts.length > 1 ? "Each shop takes its own order, so you check out with each one." : ""}`
            : "Nothing in your cart yet."}
        </p>

        {!loading && !user && !onShopPhone && carts.length > 0 && (
          <div className="mt-6 flex flex-col gap-3 rounded-3xl bg-brand-900 p-4 text-white sm:flex-row sm:items-center sm:p-5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-marigold-400 text-brand-950">
              <Cloud className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">Your cart is only on this phone</p>
              <p className="text-sm text-brand-100">Sign up free to keep it on any phone and follow shops you like.</p>
            </div>
            <Button variant="secondary" onClick={signInToSave} className="w-full sm:w-auto">
              Sign up free
            </Button>
          </div>
        )}

        {carts.length === 0 ? (
          <div className="mt-8 flex flex-col items-center rounded-[28px] bg-white px-6 py-14 text-center shadow-soft ring-1 ring-stone-900/5">
            <span className="flex size-16 items-center justify-center rounded-3xl bg-brand-50 text-brand-700">
              <ShoppingBag className="size-7" />
            </span>
            <h2 className="mt-4 text-xl font-bold">Your cart is empty</h2>
            <p className="mt-1.5 max-w-sm text-balance text-stone-600">Search for what you need and add it from any shop on Afia.</p>
            <ButtonLink href="/#search" className="mt-6">
              Find something
            </ButtonLink>
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {carts.map((c) => (
              <ShopReceipt key={c.shopId} cart={c} />
            ))}
          </div>
        )}
        <p className="mt-10 text-center text-sm text-stone-600">
          <AccountLink />
        </p>
      </main>
    </div>
  );
}

// The price of each line, worked out the way the shop's own cart does (lib/pricing). Lines whose price
// needs more than the product (an agreed offer, a bundle, "call for price") are left to the shop's cart,
// and then so is the subtotal: an amount is shown only when it's exact.
const priceLines = (cart: Cart, products: Map<string, PublicProductSummary>) => {
  const qtyByProduct = new Map<string, number>();
  for (const l of cart.lines) if (l.productId) qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) ?? 0) + l.quantity);
  const simple = cart.lines.every((l) => !l.bundleId && !l.offerToken);
  const lines = cart.lines.map((l, i) => {
    const p = l.productId ? products.get(l.productId) : undefined;
    const variant = p && l.variantId ? p.variants.find((v) => v.id === l.variantId) : null;
    const name = l.bundleId ? "Bundle" : p ? (variant ? `${p.name} (${variant.name})` : p.name) : "No longer available";
    const unit =
      simple && p && p.priceMode !== "CALL_FOR_PRICE" && (!l.variantId || variant)
        ? (() => {
            const base = unitPriceFor({ productPriceKobo: p.priceKobo, variantPriceKobo: variant?.priceKobo ?? null, tiers: p.priceTiers, totalQty: qtyByProduct.get(p.id)! });
            return base == null ? null : percentOff(base, p.sale?.percentBps);
          })()
        : null;
    return { key: `${i}:${l.productId ?? l.bundleId}:${l.variantId ?? ""}`, name, quantity: l.quantity, image: p?.images[0]?.url ?? null, unit, gone: !l.bundleId && !p };
  });
  const subtotal = lines.every((l) => l.unit != null) ? lines.reduce((s, l) => s + l.unit! * l.quantity, 0) : null;
  return { lines, subtotal };
};

function ShopReceipt({ cart }: { cart: Cart }) {
  const toast = useToast();
  const ids = [...new Set(cart.lines.flatMap((l) => (l.productId ? [l.productId] : [])))].sort().join(",");
  const [fetched, setFetched] = useState<{ ids: string; map: Map<string, PublicProductSummary> } | null>(null);
  const count = cartCount(cart);
  const name = cart.name ?? cart.slug;

  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    api<{ products: PublicProductSummary[] }>(`/api/public/shops/${encodeURIComponent(cart.slug)}/products?ids=${ids}`)
      .then((d) => !cancelled && setFetched({ ids, map: new Map(d.products.map((p) => [p.id, p])) }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cart.slug, ids]);
  // The last prices fetched still do while the cart changes; the shop's cart re-checks them.
  const priced = fetched || !ids ? priceLines(cart, fetched?.map ?? new Map()) : null;

  const remove = () => {
    clearCart(cart.shopId);
    toast(`Removed your cart at ${name}`);
  };

  return (
    <article className="relative rounded-[28px] bg-white shadow-soft ring-1 ring-stone-900/5">
      <div className="flex items-center gap-3 p-4 sm:p-5">
        <Avatar name={name} className="size-11 text-base" />
        <div className="min-w-0 flex-1">
          <Link href={`/s/${cart.slug}`} className="flex items-center gap-1 truncate font-bold hover:text-brand-800">
            <span className="truncate">{name}</span> <Store className="size-3.5 shrink-0 text-stone-400" />
          </Link>
          <p className="text-sm text-stone-500">
            {count} {count === 1 ? "item" : "items"}
          </p>
        </div>
        <button type="button" onClick={remove} className="flex size-10 items-center justify-center rounded-full text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label={`Remove your cart at ${name}`}>
          <Trash2 className="size-4.5" />
        </button>
      </div>

      <Perforation />

      <ul className="space-y-3 px-4 py-4 sm:px-5">
        {priced
          ? priced.lines.map((l) => (
              <li key={l.key} className="flex items-center gap-3">
                <ProductThumb src={l.image} name={l.name} className="size-12 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <p className={cn("line-clamp-2 text-sm font-semibold leading-5", l.gone && "text-stone-400")}>{l.name}</p>
                  <p className="text-xs text-stone-500 tabular">{l.unit != null ? `${l.quantity} × ${money(l.unit)}` : `Qty ${l.quantity} · price at checkout`}</p>
                </div>
                {l.unit != null && <p className="shrink-0 font-semibold tabular">{money(l.unit * l.quantity)}</p>}
              </li>
            ))
          : cart.lines.map((_, i) => (
              <li key={i} className="flex items-center gap-3">
                <Skeleton className="size-12 rounded-xl" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-3/5 rounded-md" />
                  <Skeleton className="h-3 w-1/3 rounded-md" />
                </div>
              </li>
            ))}
      </ul>

      <Perforation />

      <div className="p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-stone-600">Items</span>
          <span className="font-display text-2xl font-bold tabular tracking-tight">{priced?.subtotal != null ? money(priced.subtotal) : "At checkout"}</span>
        </div>
        <p className="mt-0.5 text-right text-xs text-stone-500">Delivery or pickup, and any discount code, on the next step</p>
        <ButtonLink href={`/s/${cart.slug}/cart`} className="mt-4 w-full">
          Check out at {name} <ArrowRight className="size-4" />
        </ButtonLink>
      </div>
    </article>
  );
}

// A torn-paper line across the card: dashes with a notch cut into each edge, like a market receipt.
function Perforation() {
  return (
    <div className="relative h-0" aria-hidden>
      <span className="absolute -left-3 -top-3 size-6 rounded-full bg-canvas shadow-[inset_-2px_0_2px_-1px_rgb(23_21_15/0.06)]" />
      <span className="absolute -right-3 -top-3 size-6 rounded-full bg-canvas shadow-[inset_2px_0_2px_-1px_rgb(23_21_15/0.06)]" />
      <span className="absolute inset-x-5 top-0 border-t-2 border-dashed border-stone-200" />
    </div>
  );
}
