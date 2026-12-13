"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EyeOff, Package, Plus, Search, Tag } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Product } from "@/lib/types";
import { ButtonLink } from "@/components/ui/Button";
import { Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import ExportButton from "@/components/seller/ExportButton";

const LOW_AT = 3;
const FILTERS = [
  { key: "all", label: "All" },
  { key: "in", label: "In stock" },
  { key: "low", label: "Low stock" },
  { key: "out", label: "Sold out" },
  { key: "hidden", label: "Hidden" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const matches = (p: Product, f: FilterKey) =>
  f === "all" ||
  (f === "in" && p.quantity > LOW_AT) ||
  (f === "low" && p.quantity > 0 && p.quantity <= LOW_AT) ||
  (f === "out" && p.quantity === 0) ||
  (f === "hidden" && !p.isActive);

export default function ProductsView() {
  const { shop, shopPath, can } = useSeller();
  const canEdit = can("product.edit");
  const params = useSearchParams();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Prices shown to buyers that haven't changed in 30 days.
  const [stale, setStale] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>((FILTERS.find((f) => f.key === params.get("filter"))?.key as FilterKey) ?? "all");

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<{ products: Product[] }>(shopPath("/products"), { auth: true })
      .then((d) => {
        if (cancelled) return;
        setProducts(d.products);
        const cutoff = Date.now() - 30 * 86_400_000;
        setStale(d.products.filter((p) => p.isActive && p.priceMode === "SHOWN" && p.priceUpdatedAt && new Date(p.priceUpdatedAt).getTime() < cutoff).length);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products ?? []).filter((p) => matches(p, filter) && (!q || p.name.toLowerCase().includes(q)));
  }, [products, filter, query]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, (products ?? []).filter((p) => matches(p, f.key)).length])), [products]);
  const stockValue = (products ?? []).reduce((sum, p) => sum + (p.priceKobo ?? 0) * p.quantity, 0);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight sm:text-3xl">Products</h1>
          <p className="text-sm text-stone-500">
            {products ? `${products.length} items · ${formatPrice(stockValue, "SHOWN")} in stock` : "Loading…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton what="products" />
          {canEdit && (
            <div className="hidden sm:block">
              <ButtonLink href="/dashboard/products/new" icon={<Plus className="size-4.5" />}>
                Add product
              </ButtonLink>
            </div>
          )}
        </div>
      </div>

      {canEdit && stale > 0 && (
        <Link href="/dashboard/products/prices" className="flex items-center gap-3 rounded-2xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
          <Tag className="size-5 text-amber-600" />
          <span className="flex-1"><span className="font-semibold">{stale} price{stale === 1 ? "" : "s"}</span> not updated in 30 days. Buyers see how old a price is.</span>
          <span className="font-semibold text-amber-700">Check</span>
        </Link>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-stone-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your products"
          className="h-12 w-full rounded-2xl bg-white pl-12 pr-4 text-[15px] shadow-soft ring-1 ring-stone-900/5 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition",
              filter === f.key ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-300"
            )}
          >
            {f.label}
            {products && <span className={cn("tabular", filter === f.key ? "text-white/60" : "text-stone-400")}>{counts[f.key]}</span>}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {!products ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package className="size-7" />}
            title={canEdit ? "Add your first product" : "No products yet"}
            body={canEdit ? "Snap a photo, set a price and quantity. Buyers will find it when they search." : "The shop owner hasn't added products yet."}
            action={canEdit ? <ButtonLink href="/dashboard/products/new" icon={<Plus className="size-4.5" />}>Add product</ButtonLink> : undefined}
          />
        </Card>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-stone-500">No products match.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((p) => (
            <li key={p.id}>
              <Link href={`/dashboard/products/${p.id}`} className="flex gap-3 rounded-3xl bg-white p-3 shadow-soft ring-1 ring-stone-900/5 transition hover:shadow-lift">
                <ProductThumb src={p.images[0]?.url} name={p.name} className={cn("size-20 shrink-0 rounded-2xl", !p.isActive && "opacity-50")} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className={cn("font-display text-lg font-bold tabular", p.priceMode === "CALL_FOR_PRICE" ? "text-stone-500" : "text-ink")}>
                    {formatPrice(p.priceKobo, p.priceMode)}
                  </p>
                  <div className="mt-auto flex items-center gap-2">
                    <StockPill quantity={p.quantity} />
                    {p.variants.some((v) => v.isActive !== false) && (
                      <span className="text-xs font-semibold text-stone-500">{p.variants.filter((v) => v.isActive !== false).length} variants</span>
                    )}
                    {!p.isActive && (
                      <span className="flex items-center gap-1 text-xs font-semibold text-stone-500">
                        <EyeOff className="size-3.5" /> Hidden
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <Link
          href="/dashboard/products/new"
          className="fixed bottom-24 right-4 z-20 flex h-14 items-center gap-2 rounded-full bg-ink px-5 font-semibold text-white shadow-float transition active:scale-95 sm:hidden"
        >
          <Plus className="size-5" /> Product
        </Link>
      )}
    </div>
  );
}

export function StockPill({ quantity }: { quantity: number }) {
  const tone =
    quantity === 0 ? "bg-red-50 text-red-700" : quantity <= LOW_AT ? "bg-marigold-50 text-marigold-700" : "bg-brand-50 text-brand-800";
  return (
    <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold tabular", tone)}>
      {quantity === 0 ? "Sold out" : `${quantity} in stock`}
    </span>
  );
}
