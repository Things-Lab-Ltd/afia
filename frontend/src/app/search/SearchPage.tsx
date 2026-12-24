"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Globe, LocateFixed, Map as MapIcon, MessageCircleQuestion, PackageCheck, SearchX, SlidersHorizontal, Store, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { RADIUS_OPTIONS } from "@/lib/config";
import { money, nairaToKobo } from "@/lib/format";
import { currentFix } from "@/lib/location";
import type { CatalogProduct, CatalogResults, Category } from "@/lib/types";
import { useCategories } from "@/lib/useCategories";
import ShopperHeader from "@/components/shopper/ShopperHeader";
import ProductCard from "@/components/shopper/ProductCard";
import ShopCard from "@/components/shopper/ShopCard";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Display";
import { MoneyInput, Select, Toggle } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Seller = "all" | "physical" | "online";
type Sort = "best" | "price_asc" | "price_desc" | "nearest";
// Everything here lives in the address, so results can be shared and Back works. The buyer's
// location never does: it stays on the page.
interface Filters {
  q: string;
  category: string;
  seller: Seller;
  // Naira, as typed.
  min: string;
  max: string;
  stock: boolean;
  verified: boolean;
  sort: Sort;
}

const NAIRA = /^\d{1,11}(\.\d{1,2})?$/;
const SELLERS: { value: Seller; label: string; hint: string; icon: typeof Store }[] = [
  { value: "all", label: "All", hint: "Shops and online stores", icon: PackageCheck },
  { value: "physical", label: "Walk in", hint: "Go and see it in person", icon: Store },
  { value: "online", label: "Online", hint: "Order and get it delivered", icon: Globe },
];
const SORTS: { value: Sort; label: string }[] = [
  { value: "best", label: "Best match" },
  { value: "price_asc", label: "Lowest price" },
  { value: "price_desc", label: "Highest price" },
  { value: "nearest", label: "Nearest" },
];

const readFilters = (sp: URLSearchParams): Filters => {
  const pick = <T extends string>(v: string | null, allowed: readonly T[], fallback: T) => (allowed.includes(v as T) ? (v as T) : fallback);
  const naira = (v: string | null) => (v && NAIRA.test(v) ? v : "");
  return {
    q: sp.get("q")?.trim() ?? "",
    category: sp.get("category") ?? "",
    seller: pick(sp.get("seller"), ["all", "physical", "online"] as const, "all"),
    min: naira(sp.get("min")),
    max: naira(sp.get("max")),
    stock: sp.get("stock") === "1",
    verified: sp.get("verified") === "1",
    sort: pick(sp.get("sort"), ["best", "price_asc", "price_desc", "nearest"] as const, "best"),
  };
};

const toAddress = (f: Filters) => {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.category) p.set("category", f.category);
  if (f.seller !== "all") p.set("seller", f.seller);
  if (f.min) p.set("min", f.min);
  if (f.max) p.set("max", f.max);
  if (f.stock) p.set("stock", "1");
  if (f.verified) p.set("verified", "1");
  if (f.sort !== "best") p.set("sort", f.sort);
  return `/search?${p}`;
};

type Here = { lat: number; lng: number } | null;
const apiQuery = (f: Filters, here: Here, radius: string, page: number) => {
  const p = new URLSearchParams({ page: String(page) });
  if (f.q) p.set("q", f.q);
  if (f.category) p.set("category", f.category);
  if (f.seller !== "all") p.set("seller", f.seller);
  if (f.min) p.set("minPrice", String(nairaToKobo(f.min)));
  if (f.max) p.set("maxPrice", String(nairaToKobo(f.max)));
  if (f.stock) p.set("inStock", "1");
  if (f.verified) p.set("verified", "1");
  // "Nearest" needs a location; until there is one, best match.
  if (f.sort !== "nearest" || here) p.set("sort", f.sort);
  if (here) {
    p.set("lat", String(here.lat));
    p.set("lng", String(here.lng));
    p.set("radius", radius);
  }
  return `/api/discover/products?${p}`;
};

const categoryName = (categories: Category[], slug: string) => {
  for (const c of categories) {
    if (c.slug === slug) return c.name;
    const child = c.children.find((x) => x.slug === slug);
    if (child) return child.name;
  }
  return slug;
};

export default function SearchPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const toast = useToast();
  const filters = useMemo(() => readFilters(new URLSearchParams(sp.toString())), [sp]);
  const categories = useCategories();
  const [here, setHere] = useState<Here>(null);
  const [radius, setRadius] = useState("all");
  const [locating, setLocating] = useState(false);
  // The first page for the search being shown, and any pages loaded after it with "Show more".
  // Each remembers which search it belongs to, so an older answer never shows for a newer search.
  const [first, setFirst] = useState<{ key: string; data?: CatalogResults; error?: string } | null>(null);
  const [extra, setExtra] = useState<{ key: string; products: CatalogProduct[]; page: number; hasMore: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchable = filters.q.length >= 2 || Boolean(filters.category);

  const update = useCallback((patch: Partial<Filters>) => router.replace(toAddress({ ...filters, ...patch }), { scroll: false }), [router, filters]);

  // First page whenever the search, filters or location change.
  const key = searchable ? apiQuery(filters, here, radius, 1) : null;
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api<CatalogResults>(key)
      .then((data) => !cancelled && setFirst({ key, data }))
      .catch((err) => {
        if (cancelled) return;
        setFirst({ key, error: errorMessage(err) });
        toast(errorMessage(err), "error");
      });
    return () => {
      cancelled = true;
    };
  }, [key, toast]);
  const current = key && first?.key === key ? first : null;
  const loading = Boolean(key) && !current;
  const data = current?.data ?? null;
  const error = current?.error ?? null;
  const more = key && extra?.key === key ? extra : null;
  const page = more?.page ?? 1;
  const hasMore = more ? more.hasMore : Boolean(data?.hasMore);

  useEffect(() => {
    document.title = filters.q ? `${filters.q} · Search · Afia` : "Search · Afia";
  }, [filters.q]);

  const loadMore = async () => {
    if (!key) return;
    setLoadingMore(true);
    try {
      const d = await api<CatalogResults>(apiQuery(filters, here, radius, page + 1));
      setExtra({ key, products: [...(more?.products ?? []), ...d.products], page: page + 1, hasMore: d.hasMore });
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const locate = async (thenSort?: Sort) => {
    setLocating(true);
    const fix = await currentFix();
    setLocating(false);
    if (fix.lat == null || fix.lng == null) {
      toast("We couldn't get your location. Allow location for this site in your browser, then try again.", "error");
      return;
    }
    setHere({ lat: fix.lat, lng: fix.lng });
    if (thenSort) update({ sort: thenSort });
  };

  const setSort = (sort: Sort) => (sort === "nearest" && !here ? locate("nearest") : update({ sort }));
  const clearFilters = () => {
    update({ category: filters.q ? "" : filters.category, seller: "all", min: "", max: "", stock: false, verified: false });
    setRadius("all");
  };

  // Shown as chips above the results, each with an ×.
  const active = [
    filters.q && filters.category && { label: categoryName(categories, filters.category), clear: () => update({ category: "" }) },
    (filters.min || filters.max) && {
      label: filters.min && filters.max ? `${money(nairaToKobo(filters.min))} to ${money(nairaToKobo(filters.max))}` : filters.min ? `From ${money(nairaToKobo(filters.min))}` : `Up to ${money(nairaToKobo(filters.max))}`,
      clear: () => update({ min: "", max: "" }),
    },
    filters.stock && { label: "In stock", clear: () => update({ stock: false }) },
    filters.verified && { label: "Verified shops", clear: () => update({ verified: false }) },
    here && radius !== "all" && { label: `Within ${RADIUS_OPTIONS.find((r) => r.value === radius)?.label}`, clear: () => setRadius("all") },
  ].filter(Boolean) as { label: string; clear: () => void }[];

  const products = data ? [...data.products, ...(more?.products ?? [])] : [];
  // The search words, set like the home page's headline: "Who sells / charger".
  const heading = filters.q ? filters.q : filters.category ? categoryName(categories, filters.category) : "Search";
  const counts = data
    ? [`${data.total} ${data.total === 1 ? "product" : "products"}`, data.shops.length ? `${data.shops.length} ${data.shops.length === 1 ? "shop" : "shops"}` : null].filter(Boolean).join(" · ")
    : "";

  const panel = (
    <FilterPanel
      filters={filters}
      update={update}
      categories={categories}
      here={here}
      radius={radius}
      setRadius={setRadius}
      locating={locating}
      locate={() => locate()}
      onClear={active.length ? clearFilters : undefined}
    />
  );

  return (
    <div className="min-h-dvh">
      <ShopperHeader query={filters.q} />

      <div className="mx-auto max-w-7xl px-3 pb-16 pt-5 sm:px-4 lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-8 lg:pt-8">
        {/* Desktop filters */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 border-r border-stone-200/80 pr-6 pt-2">{panel}</div>
        </aside>

        <main className="min-w-0">
          {!searchable ? (
            <EmptyResults title="What are you looking for?" body="Type a product or a shop name in the search box above." />
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-stone-500">{filters.q ? "Who sells" : "Browse"}</p>
                <h1 className="mt-1 inline-block max-w-full break-words border-b-[5px] border-marigold-400 pb-1 font-display text-[clamp(2.4rem,7vw,4rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink">
                  {heading}
                </h1>
                <p className="mt-3 text-sm text-stone-500" aria-live="polite">
                  {loading ? "Looking through the shops…" : counts}
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                {/* Walk in or order online: the main choice, so it sits above the results. */}
                <div role="radiogroup" aria-label="Seller" className="flex w-full rounded-full bg-white p-1 shadow-soft ring-1 ring-stone-900/5 sm:w-auto">
                  {SELLERS.map((x) => {
                    const on = filters.seller === x.value;
                    return (
                      <button
                        key={x.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => update({ seller: x.value })}
                        className={cn("flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold transition sm:flex-none", on ? "bg-brand-700 text-white shadow-soft" : "text-stone-600 hover:text-ink")}
                      >
                        <x.icon className="size-4" /> {x.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setSheetOpen(true)}
                    className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold shadow-soft ring-1 ring-stone-900/5 sm:flex-none lg:hidden"
                  >
                    <SlidersHorizontal className="size-4" /> Filters
                    {active.length > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-brand-700 text-[11px] text-white">{active.length}</span>}
                  </button>
                  <label className="sr-only" htmlFor="sort">
                    Sort by
                  </label>
                  <Select id="sort" value={filters.sort === "nearest" && !here ? "best" : filters.sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-11 flex-1 py-0 text-sm font-semibold sm:w-44 sm:flex-none">
                    {SORTS.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </Select>
                  {filters.q && (
                    <Link
                      href={`/explore?q=${encodeURIComponent(filters.q)}`}
                      className="hidden h-11 items-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold text-brand-800 shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50 sm:flex"
                    >
                      <MapIcon className="size-4" /> Map
                    </Link>
                  )}
                </div>
              </div>

              {active.length > 0 && (
                <div className="no-scrollbar -mx-3 mt-4 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0">
                  {active.map((a) => (
                    <button key={a.label} type="button" onClick={a.clear} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-brand-50 pl-3.5 pr-2.5 text-sm font-semibold text-brand-800 ring-1 ring-brand-100 hover:bg-brand-100">
                      {a.label} <X className="size-3.5" aria-label="Remove" />
                    </button>
                  ))}
                  <button type="button" onClick={clearFilters} className="h-9 shrink-0 px-2 text-sm font-semibold text-stone-500 hover:text-ink">
                    Clear all
                  </button>
                </div>
              )}

              {error && !loading && <p className="mt-5 rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}

              {loading ? (
                <GridSkeleton />
              ) : data && data.total + data.shops.length === 0 ? (
                <EmptyResults
                  title={filters.q ? `Nothing found for “${filters.q}”` : "Nothing here yet"}
                  body={active.length ? "Try removing some filters, or search with different words." : "Check the spelling or try different words. You can also ask shops if anyone has it."}
                  actions={
                    <>
                      {active.length > 0 && (
                        <Button variant="secondary" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      )}
                      {filters.q && (
                        <Link
                          href={`/account/market?ask=${encodeURIComponent(filters.q)}`}
                          className="inline-flex h-11 items-center gap-2 rounded-2xl bg-brand-700 px-4.5 text-[15px] font-semibold text-white hover:bg-brand-800"
                        >
                          <MessageCircleQuestion className="size-4.5" /> Ask shops who has it
                        </Link>
                      )}
                    </>
                  }
                />
              ) : data ? (
                <>
                  {data.shops.length > 0 && (
                    <section className="mt-6">
                      <h2 className="text-lg font-bold">Shops that have it</h2>
                      <div className="no-scrollbar -mx-3 mt-3 flex gap-3 overflow-x-auto px-3 pb-2 sm:mx-0 sm:px-0">
                        {data.shops.map((s) => (
                          <ShopCard key={s.id} shop={s} />
                        ))}
                      </div>
                    </section>
                  )}

                  {products.length > 0 && (
                    <section className="mt-6">
                      {data.shops.length > 0 && <h2 className="text-lg font-bold">Products</h2>}
                      <div className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4", data.shops.length > 0 && "mt-3")}>
                        {products.map((p) => (
                          <ProductCard key={p.id} product={p} />
                        ))}
                      </div>
                      {hasMore && (
                        <div className="mt-8 flex justify-center">
                          <Button variant="secondary" size="lg" loading={loadingMore} onClick={loadMore}>
                            Show more
                          </Button>
                        </div>
                      )}
                    </section>
                  )}

                  {data.related.length > 0 && (
                    <section className="mt-12">
                      <h2 className="text-xl font-bold sm:text-2xl">You may also like</h2>
                      <p className="mt-1 text-sm text-stone-500">Similar items from shops on Afia</p>
                      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
                        {data.related.map((p) => (
                          <ProductCard key={p.id} product={p} />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              ) : null}
            </>
          )}
        </main>
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filters"
        footer={
          <Button size="lg" className="w-full" onClick={() => setSheetOpen(false)}>
            {loading ? "Searching…" : `Show ${data?.total ?? 0} ${data?.total === 1 ? "product" : "products"}`}
          </Button>
        }
      >
        {panel}
      </Sheet>
    </div>
  );
}

function FilterPanel({
  filters,
  update,
  categories,
  here,
  radius,
  setRadius,
  locating,
  locate,
  onClear,
}: {
  filters: Filters;
  update: (patch: Partial<Filters>) => void;
  categories: Category[];
  here: Here;
  radius: string;
  setRadius: (r: string) => void;
  locating: boolean;
  locate: () => void;
  onClear?: () => void;
}) {
  const toast = useToast();
  const [min, setMin] = useState(filters.min);
  const [max, setMax] = useState(filters.max);
  const [priceError, setPriceError] = useState<string | null>(null);
  // Prices changed from outside the boxes (a chip removed, Back): show them.
  const [shown, setShown] = useState({ min: filters.min, max: filters.max });
  if (shown.min !== filters.min || shown.max !== filters.max) {
    setShown({ min: filters.min, max: filters.max });
    setMin(filters.min);
    setMax(filters.max);
  }

  const applyPrice = (e: React.FormEvent) => {
    e.preventDefault();
    const lo = min.replace(/[,\s₦]/g, "");
    const hi = max.replace(/[,\s₦]/g, "");
    const problem =
      (lo && !NAIRA.test(lo)) || (hi && !NAIRA.test(hi))
        ? "Enter prices as numbers, like 5000 or 2500.50."
        : lo && hi && nairaToKobo(lo) > nairaToKobo(hi)
          ? "The lowest price can't be more than the highest."
          : null;
    setPriceError(problem);
    if (problem) return toast(problem, "error");
    update({ min: lo, max: hi });
  };

  return (
    <div className="divide-y divide-stone-200/80 [&>*]:py-5 [&>*:first-child]:pt-0">
      <FilterGroup title="Price">
        <form onSubmit={applyPrice} className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <MoneyInput value={min} onChange={(e) => setMin(e.target.value)} placeholder="Lowest" aria-label="Lowest price in naira" aria-invalid={Boolean(priceError)} className="h-11 py-0" />
            <MoneyInput value={max} onChange={(e) => setMax(e.target.value)} placeholder="Highest" aria-label="Highest price in naira" aria-invalid={Boolean(priceError)} className="h-11 py-0" />
          </div>
          {priceError && <p className="text-sm text-red-700">{priceError}</p>}
          <Button type="submit" variant="soft" size="sm" className="w-full">
            Apply price
          </Button>
        </form>
      </FilterGroup>

      <FilterGroup title="Show only">
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <PackageCheck className="size-4 text-brand-700" /> In stock
            </span>
            <Toggle checked={filters.stock} onChange={(v) => update({ stock: v })} label="In stock only" />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <BadgeCheck className="size-4 text-brand-700" /> Verified shops
            </span>
            <Toggle checked={filters.verified} onChange={(v) => update({ verified: v })} label="Verified shops only" />
          </label>
        </div>
      </FilterGroup>

      <FilterGroup title="Category">
        <Select value={filters.category} onChange={(e) => update({ category: e.target.value })} aria-label="Category" className="h-11 py-0 text-sm">
          {/* Without a search, browsing needs a category: the empty choice is only a prompt then. */}
          <option value="" disabled={!filters.q}>
            {filters.q ? "All categories" : "Choose a category"}
          </option>
          {categories.map((c) => [
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>,
            ...c.children.map((ch) => (
              <option key={ch.id} value={ch.slug}>
                {" "}
                {ch.name}
              </option>
            )),
          ])}
        </Select>
      </FilterGroup>

      <FilterGroup title="Distance">
        {here ? (
          <>
            <Select value={radius} onChange={(e) => setRadius(e.target.value)} aria-label="Distance" className="h-11 py-0 text-sm">
              {RADIUS_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.value === "all" ? "Anywhere" : `Within ${r.label}`}
                </option>
              ))}
            </Select>
            <p className="mt-2 text-xs text-stone-500">For walk-in shops. Online stores deliver, so they always show.</p>
          </>
        ) : (
          <button type="button" onClick={locate} disabled={locating} className="flex w-full items-center gap-3 rounded-2xl bg-brand-50 p-3 text-left disabled:opacity-60">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-brand-700">
              <LocateFixed className={cn("size-4.5", locating && "animate-pulse")} />
            </span>
            <span className="text-sm">
              <span className="block font-semibold text-brand-800">{locating ? "Finding you…" : "Use my location"}</span>
              <span className="text-brand-700/80">See how far each shop is</span>
            </span>
          </button>
        )}
      </FilterGroup>

      {onClear && (
        <Button variant="ghost" className="w-full" onClick={onClear}>
          Clear all filters
        </Button>
      )}
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-stone-400">{title}</h3>
      {children}
    </section>
  );
}

function EmptyResults({ title, body, actions }: { title: string; body: string; actions?: React.ReactNode }) {
  return (
    <div className="mt-8 flex flex-col items-center rounded-[28px] bg-white px-6 py-14 text-center shadow-soft ring-1 ring-stone-900/5">
      <span className="flex size-16 items-center justify-center rounded-3xl bg-brand-50 text-brand-700">
        <SearchX className="size-7" />
      </span>
      <h2 className="mt-4 text-xl font-bold text-balance">{title}</h2>
      <p className="mt-1.5 max-w-sm text-stone-600 text-balance">{body}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-3xl bg-white ring-1 ring-stone-900/5">
          <Skeleton className="aspect-square rounded-none" />
          <div className="space-y-2 p-4">
            <Skeleton className="h-4 w-4/5 rounded-lg" />
            <Skeleton className="h-5 w-1/2 rounded-lg" />
            <Skeleton className="h-10 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}
