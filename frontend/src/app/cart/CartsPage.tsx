"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Cloud, ShoppingBag, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { signInToSave } from "@/lib/buyer";
import { type Cart, cartCount, clearCart, useAllCarts } from "@/lib/cart";
import type { PublicProductSummary } from "@/lib/types";
import ShopperHeader from "@/components/shopper/ShopperHeader";
import { Avatar, ProductThumb } from "@/components/ui/Display";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

// Every cart the buyer has, one per shop. Each shop takes its own order, so each checks out on its own.
export default function CartsPage() {
  const carts = useAllCarts();
  const { user, loading, onShopPhone } = useAuth();
  const total = carts.reduce((n, c) => n + cartCount(c), 0);

  return (
    <div className="min-h-dvh">
      <ShopperHeader />
      <main className="mx-auto max-w-3xl px-3 pb-16 pt-6 sm:px-4 sm:pt-10">
        <h1 className="text-3xl font-bold">Your cart</h1>
        <p className="mt-1 text-stone-500">
          {carts.length
            ? `${total} ${total === 1 ? "item" : "items"} from ${carts.length} ${carts.length === 1 ? "shop" : "shops"}. Each shop takes its own order.`
            : "Nothing in your cart yet."}
        </p>

        {!loading && !user && !onShopPhone && carts.length > 0 && (
          <div className="mt-5 flex flex-col gap-3 rounded-3xl bg-brand-800 p-4 text-white sm:flex-row sm:items-center sm:p-5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-marigold-400 text-brand-900">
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
            <ButtonLink href="/" className="mt-6">
              Start shopping
            </ButtonLink>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {carts.map((c) => (
              <ShopCart key={c.shopId} cart={c} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const SHOWN = 4;

function ShopCart({ cart }: { cart: Cart }) {
  const toast = useToast();
  const ids = [...new Set(cart.lines.flatMap((l) => (l.productId ? [l.productId] : [])))].sort().join(",");
  const [fetched, setFetched] = useState<{ ids: string; map: Map<string, PublicProductSummary> } | null>(null);
  const count = cartCount(cart);
  const name = cart.name ?? cart.slug;

  // Pictures and names only: the shop's own cart shows current prices and the exact total.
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
  // The last pictures fetched still do while a quantity changes.
  const products = fetched?.map;

  const items = cart.lines.flatMap((l) => (l.productId && products?.get(l.productId) ? [products.get(l.productId)!] : []));
  const remove = () => {
    clearCart(cart.shopId);
    toast(`Removed your cart at ${name}`);
  };

  return (
    <article className="rounded-3xl bg-white p-4 shadow-soft ring-1 ring-stone-900/5 sm:p-5">
      <div className="flex items-center gap-3">
        <Avatar name={name} className="size-11 text-base" />
        <div className="min-w-0 flex-1">
          <Link href={`/s/${cart.slug}`} className="block truncate font-bold hover:text-brand-800">
            {name}
          </Link>
          <p className="text-sm text-stone-500">
            {count} {count === 1 ? "item" : "items"}
          </p>
        </div>
        <button type="button" onClick={remove} className="flex size-10 items-center justify-center rounded-full text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label={`Remove your cart at ${name}`}>
          <Trash2 className="size-4.5" />
        </button>
      </div>

      {items.length > 0 && (
        <div className="mt-4 flex items-center gap-2">
          {items.slice(0, SHOWN).map((p) => (
            <ProductThumb key={p.id} src={p.images[0]?.url} name={p.name} className="size-16 shrink-0 rounded-2xl" />
          ))}
          {items.length > SHOWN && <span className="flex size-16 items-center justify-center rounded-2xl bg-stone-100 text-sm font-bold text-stone-600">+{items.length - SHOWN}</span>}
          {items.length === 1 && <p className="ml-2 line-clamp-2 min-w-0 text-sm font-semibold">{items[0].name}</p>}
        </div>
      )}

      <ButtonLink href={`/s/${cart.slug}/cart`} className="mt-4 w-full">
        See total and check out <ArrowRight className="size-4" />
      </ButtonLink>
    </article>
  );
}
