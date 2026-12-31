"use client";

import { useApi } from "@/lib/query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Camera, EyeOff, Package, Plus, Search, Tag } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Product } from "@/lib/types";
import { ButtonLink } from "@/components/ui/Button";
import { COL, Card, EmptyState, LIST, LIST_LINK, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import { cn } from "@/components/ui/cn";
import ExportButton from "@/components/seller/ExportButton";

const LOW_AT = 3;
const FILTERS = [
  { key: "all", label: "All" },
  { key: "in", label: "In stock" },
  { key: "low", label: "Low stock" },
  { key: "out", label: "Sold out" },
  { key: "hidden", label: "Hidden" },
  { key: "nophoto", label: "No photo" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const matches = (p: Product, f: FilterKey) =>
  f === "all" ||
  (f === "in" && p.quantity > LOW_AT) ||
  (f === "low" && p.quantity > 0 && p.quantity <= LOW_AT) ||
  (f === "out" && p.quantity === 0) ||
  (f === "hidden" && !p.isActive) ||
  (f === "nophoto" && p.images.length === 0);

export default function ProductsView() {
  const { shop, shopPath, can } = useSeller();
  const canEdit = can("product.edit");
  const params = useSearchParams();
  const productsQuery = useApi<{ products: Product[] }>(shop && shopPath("/products"));
  const products = productsQuery.data?.products ?? null;
  const error = productsQuery.error && !products ? errorMessage(productsQuery.error) : null;
  // Prices shown to buyers that haven't changed in 30 days.
  const [cutoff] = useState(() => Date.now() - 30 * 86_400_000);
  const stale = (products ?? []).filter((p) => p.isActive && p.priceMode === "SHOWN" && p.priceUpdatedAt && new Date(p.priceUpdatedAt).getTime() < cutoff).length;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>((FILTERS.find((f) => f.key === params.get("filter"))?.key as FilterKey) ?? "all");


  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products ?? []).filter((p) => matches(p, filter) && (!q || p.name.toLowerCase().includes(q)));
  }, [products, filter, query]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, (products ?? []).filter((p) => matches(p, f.key)).length])), [products]);
  const stockValue = (products ?? []).reduce((sum, p) => sum + (p.priceKobo ?? 0) * p.quantity, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{shop?.name}</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,7vw,2.8rem)] font-semibold leading-[1.08] tracking-tight text-ink">Products</h1>
          <p className="mt-1.5 text-sm text-stone-500 tabular">
            {products ? (
              <>
                {products.length === 1 ? "1 product" : `${products.length} products`} · <span className="font-semibold text-stone-700">{formatPrice(stockValue, "SHOWN")}</span> in stock at your prices
              </>
            ) : (
              "Loading…"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton what="products" />
          {canEdit && (
            <ButtonLink href="/dashboard/products/new" icon={<Plus className="size-4.5" />}>
              Add product
            </ButtonLink>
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

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80 lg:shrink-0">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-stone-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your products"
            aria-label="Search products"
            className="h-12 w-full rounded-2xl bg-white pl-12 pr-4 text-[15px] shadow-soft ring-1 ring-stone-900/5 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        {/* "No photo" only shows while some product lacks one. A dot marks the ones that need a look. */}
        <Pills
          value={filter}
          onChange={setFilter}
          options={FILTERS.filter((f) => f.key !== "nophoto" || counts.nophoto > 0 || filter === "nophoto").map((f) => ({
            value: f.key,
            label: (
              <>
                {(f.key === "low" || f.key === "out" || f.key === "nophoto") && products && counts[f.key] > 0 && <span className="size-2 rounded-full bg-marigold-400" aria-hidden />}
                {f.label}
              </>
            ),
            count: products ? counts[f.key] : undefined,
          }))}
        />
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {!products ? (
        <div className="space-y-2 rounded-3xl bg-white p-4 shadow-soft">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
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
        // One list: phones show price and notes under the name; laptop and PC give each its own column.
        <ul className={LIST}>
          {shown.map((p) => {
            const options = p.variants.filter((v) => v.isActive !== false).length;
            const group = p.collections?.map((c) => c.name).join(", ") || p.category?.name;
            const noPhoto = p.images.length === 0 && canEdit;
            return (
              <li key={p.id}>
                <Link href={`/dashboard/products/${p.id}`} className={cn(LIST_LINK, "md:gap-5")}>
                  <ProductThumb src={p.images[0]?.url} name={p.name} className={cn("size-14 shrink-0 rounded-2xl", !p.isActive && "opacity-50")} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-semibold leading-snug">{p.name}</p>
                    <p className={cn("text-sm tabular md:hidden", p.priceMode === "CALL_FOR_PRICE" ? "text-stone-400" : "text-stone-600")}>{formatPrice(p.priceKobo, p.priceMode)}</p>
                    {(options > 0 || !p.isActive || noPhoto) && (
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-semibold text-stone-500">
                        {noPhoto && (
                          <span className="flex items-center gap-1 text-marigold-700">
                            <Camera className="size-3.5" /> Add photo
                          </span>
                        )}
                        {options > 0 && <span className="xl:hidden">{options} options</span>}
                        {!p.isActive && (
                          <span className="flex items-center gap-1 xl:hidden">
                            <EyeOff className="size-3.5" /> Hidden
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                  <span className={cn("hidden w-44 truncate min-[100rem]:block", "shrink-0 text-sm text-stone-600", !group && "text-stone-300")}>{group || "No category"}</span>
                  <span className={cn("hidden w-24 xl:block", "shrink-0 text-sm text-stone-600", !options && "text-stone-300")}>{options ? `${options} options` : "One kind"}</span>
                  <span className="hidden w-20 xl:block shrink-0 text-sm text-stone-600">
                    {p.isActive ? "On sale" : (
                      <span className="flex items-center gap-1 text-stone-400">
                        <EyeOff className="size-3.5" /> Hidden
                      </span>
                    )}
                  </span>
                  <span className={cn(COL, "w-28 text-right font-semibold tabular text-ink", p.priceMode === "CALL_FOR_PRICE" && "font-normal text-stone-400")}>{formatPrice(p.priceKobo, p.priceMode)}</span>
                  <StockCount quantity={p.quantity} />
                </Link>
              </li>
            );
          })}
        </ul>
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

// The count is the biggest thing on the row. Low and sold out get the marigold tag.
function StockCount({ quantity }: { quantity: number }) {
  const low = quantity > 0 && quantity <= LOW_AT;
  return (
    <div className="flex w-14 shrink-0 flex-col items-end text-right">
      <span className={cn("font-display text-[2rem] font-semibold leading-none tracking-tight tabular", quantity === 0 ? "text-stone-300" : low ? "text-marigold-700" : "text-brand-950")}>
        {quantity}
      </span>
      {low ? (
        <span className="mt-1 rounded bg-marigold-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-brand-950">Low</span>
      ) : (
        <span className="mt-1 text-[11px] font-semibold text-stone-400">{quantity === 0 ? "sold out" : "in stock"}</span>
      )}
    </div>
  );
}
