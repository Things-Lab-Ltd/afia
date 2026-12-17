"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Expand, LocateFixed, Loader2, MapPin, Search, SearchX, Store, UserRound, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CategoryIcon, SHORT_NAMES } from "@/lib/categoryIcons";
import { RADIUS_OPTIONS } from "@/lib/config";
import { densestGroup } from "@/lib/densest";
import { formatPrice } from "@/lib/format";
import type { PinShop } from "@/components/ShopMap";
import type { Category, MapShop, SearchProduct } from "@/lib/types";
import PlaceDetails from "@/components/PlaceDetails";
import ProductResult from "@/components/ProductResult";
import ShopResult from "@/components/ShopResult";
import { Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";

// MapLibre needs the browser, so the map never renders on the server.
const ShopMap = dynamic(() => import("@/components/ShopMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-[#f4f1ea]" />,
});

type Bbox = [number, number, number, number];
type Results = { products: SearchProduct[]; shops: MapShop[] };

const PANEL = 420;

export default function Explore() {
  const { user } = useAuth();
  // The landing page links here with ?q= (its search box) or ?category= (its category chips).
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q")?.trim() ?? "";
  const startSearching = initialQuery.length >= 2;
  const [mapShops, setMapShops] = useState<MapShop[]>([]);
  const [nearby, setNearby] = useState<MapShop[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [buyer, setBuyer] = useState<{ lat: number; lng: number } | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(searchParams.get("category") ?? "");
  const [radius, setRadius] = useState("5");
  const [results, setResults] = useState<Results | null>(null);
  const [searching, setSearching] = useState(startSearching);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<MapShop | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [frame, setFrame] = useState<{ points: { lat: number; lng: number }[] } | null>(null);
  // After a search: how many of the shops the map zoomed in on, and where.
  const [framed, setFramed] = useState<{ count: number; total: number; area: string | null } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [locateSignal, setLocateSignal] = useState(0);
  const [isDesktop, setIsDesktop] = useState(false);
  const bboxTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    api<{ categories: Category[] }>("/api/categories")
      .then((d) => setCategories(d.categories))
      .catch(() => {});
  }, []);

  const locationParams = useCallback(() => {
    const params = new URLSearchParams();
    if (buyer) {
      params.set("lat", String(buyer.lat));
      params.set("lng", String(buyer.lng));
      params.set("radius", radius);
    }
    if (category) params.set("category", category);
    return params;
  }, [buyer, radius, category]);

  // Nearest shops for the list whenever location or filters change.
  useEffect(() => {
    api<{ shops: MapShop[] }>(`/api/discover/nearby?${locationParams()}`)
      .then((d) => setNearby(d.shops))
      .catch(() => setNearby([]));
  }, [locationParams]);

  const onBoundsChange = useCallback(
    (bbox: Bbox) => {
      clearTimeout(bboxTimer.current);
      bboxTimer.current = setTimeout(() => {
        const params = new URLSearchParams({ bbox: bbox.map((n) => n.toFixed(5)).join(",") });
        if (category) params.set("category", category);
        api<{ shops: MapShop[] }>(`/api/discover/map?${params}`)
          .then((d) => setMapShops(d.shops))
          .catch(() => {});
      }, 250);
    },
    [category]
  );

  // A new object per submit, so searching the same words again still refetches.
  const [submitted, setSubmitted] = useState<{ term: string } | null>(startSearching ? { term: initialQuery } : null);

  useEffect(() => {
    if (!submitted) return;
    let cancelled = false;
    const params = locationParams();
    params.set("q", submitted.term);
    api<Results>(`/api/discover/search?${params}`)
      .then((data) => {
        if (cancelled) return;
        setResults(data);
        setError(null);
        // Phones keep the map in view so the shopper sees where the shops are; the list is a tap away.
        setSheetOpen(false);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setSearching(false));
    return () => {
      cancelled = true;
    };
  }, [submitted, locationParams]);

  const runSearch = (term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) return setError("Type at least 2 letters to search.");
    setSelected(null);
    setSearching(true);
    setSubmitted({ term: trimmed });
  };

  const clearSearch = () => {
    setFramed(null);
    setQuery("");
    setSubmitted(null);
    setResults(null);
    setError(null);
  };

  const onLocate = useCallback((lat: number, lng: number) => setBuyer({ lat, lng }), []);

  // While searching, the map shows only shops with matches (one pin per shop).
  // Product matches put their price on the shop's pin (the first match, with "+2" for more).
  const shownOnMap = useMemo<PinShop[]>(() => {
    if (!results) return mapShops;
    const byId = new Map<string, PinShop>(results.shops.map((s) => [s.id, s]));
    const counts = new Map<string, number>();
    for (const p of results.products) {
      counts.set(p.shopId, (counts.get(p.shopId) ?? 0) + 1);
      const known = byId.get(p.shopId);
      if (!known) {
        byId.set(p.shopId, {
          id: p.shopId, name: p.shopName, slug: p.shopSlug, latitude: p.latitude, longitude: p.longitude,
          status: p.shopStatus, logoUrl: null, area: p.area, categorySlug: null, distanceM: p.distanceM,
          hint: formatPrice(p.priceKobo, p.priceMode),
        });
      } else if (!known.hint) byId.set(p.shopId, { ...known, hint: formatPrice(p.priceKobo, p.priceMode) });
    }
    for (const [id, n] of counts) {
      const shop = byId.get(id);
      if (shop?.hint && n > 1) byId.set(id, { ...shop, hint: `${shop.hint} +${n - 1}` });
    }
    return [...byId.values()];
  }, [results, mapShops]);

  // New results: zoom to where most of the shops that have it are, not wherever the map was.
  const [framedFor, setFramedFor] = useState<Results | null>(null);
  if (results !== framedFor) {
    setFramedFor(results);
    if (results && shownOnMap.length > 0) {
      const places = shownOnMap.map((s) => ({ lat: s.latitude, lng: s.longitude, area: s.area }));
      const group = densestGroup(places, 1500, buyer);
      const areas = new Map<string, number>();
      for (const g of group) if (g.area) areas.set(g.area, (areas.get(g.area) ?? 0) + 1);
      const area = [...areas].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      setFrame({ points: group });
      setFramed({ count: group.length, total: places.length, area });
    } else setFramed(null);
  }

  const showAll = () => {
    setFrame({ points: shownOnMap.map((s) => ({ lat: s.latitude, lng: s.longitude })) });
    setFramed((f) => f && { ...f, count: f.total });
  };

  const select = useCallback((shop: MapShop) => {
    setSelected(shop);
    setFocus({ lat: shop.latitude, lng: shop.longitude });
  }, []);

  const onSelectSlug = useCallback(
    (slug: string) => {
      const known = [...shownOnMap, ...(nearby ?? [])];
      const fromNearby = nearby?.find((s) => s.slug === slug);
      const shop = fromNearby ?? known.find((s) => s.slug === slug);
      if (shop) select(shop);
    },
    [shownOnMap, nearby, select]
  );

  const padding = isDesktop ? { top: 40, bottom: 40, left: PANEL + 40, right: 40 } : { top: 140, bottom: selected ? 360 : 160, left: 24, right: 24 };

  const title = results
    ? `${results.products.length + results.shops.length} results for “${submitted?.term}”`
    : buyer
      ? "Shops near you"
      : "Shops in Enugu";

  const list = (
    <div className="px-2 pb-6">
      {error && <p className="mx-2 mb-2 rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {searching ? (
        <ListSkeleton />
      ) : results ? (
        results.products.length + results.shops.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <SearchX className="size-10 text-stone-300" />
            <p className="mt-3 font-semibold">Nothing found{buyer && radius !== "all" ? " nearby" : ""}</p>
            <p className="mt-1 text-sm text-stone-500">{buyer && radius !== "all" ? "Try a wider distance or different words." : "Try different words or another category."}</p>
            {buyer && radius !== "all" && (
              <button type="button" onClick={() => setRadius("all")} className="mt-4 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
                Search all of Enugu
              </button>
            )}
            <Link
              href={`/account/market?${new URLSearchParams({ ask: query.trim(), ...(buyer && { lat: String(buyer.lat), lng: String(buyer.lng) }) })}`}
              className="mt-3 rounded-full bg-white px-4 py-2 text-sm font-semibold text-brand-800 ring-1 ring-brand-200"
            >
              Ask shops who has it
            </Link>
          </div>
        ) : (
          <>
            {results.shops.length > 0 && (
              <>
                <SectionLabel>Shops</SectionLabel>
                {results.shops.map((s) => <ShopResult key={s.id} shop={s} onSelect={select} active={selected?.id === s.id} />)}
              </>
            )}
            {results.products.length > 0 && <SectionLabel>Products</SectionLabel>}
            {results.products.map((p) => <ProductResult key={p.id} product={p} />)}
          </>
        )
      ) : nearby == null ? (
        <ListSkeleton />
      ) : nearby.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <Store className="size-10 text-stone-300" />
          <p className="mt-3 font-semibold">No shops here yet</p>
          <p className="mt-1 text-sm text-stone-500">Try another category, or move the map.</p>
        </div>
      ) : (
        nearby.map((s) => <ShopResult key={s.id} shop={s} onSelect={select} active={selected?.id === s.id} />)
      )}
    </div>
  );

  const searchBar = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        runSearch(query);
      }}
      className="flex h-13 items-center gap-1 rounded-full bg-white pl-1.5 pr-1.5 shadow-lift ring-1 ring-stone-900/5"
    >
      {results ? (
        <button type="button" onClick={clearSearch} className="flex size-10 shrink-0 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100" aria-label="Back">
          <ArrowLeft className="size-5" />
        </button>
      ) : (
        <Link href="/" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white" aria-label="Afia home">
          <MapPin className="size-5" />
        </Link>
      )}
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value && results) clearSearch();
        }}
        placeholder="Search shops and products"
        enterKeyHint="search"
        className="h-full min-w-0 flex-1 bg-transparent px-2 text-[15px] outline-none placeholder:text-stone-400 [&::-webkit-search-cancel-button]:hidden"
        aria-label="Search"
      />
      {searching ? (
        <Loader2 className="mx-2.5 size-5 animate-spin text-brand-700" />
      ) : query ? (
        <button type="button" onClick={clearSearch} className="flex size-10 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100" aria-label="Clear">
          <X className="size-5" />
        </button>
      ) : (
        <button type="submit" className="flex size-10 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100" aria-label="Search">
          <Search className="size-5" />
        </button>
      )}
      <Link
        href={user ? "/account" : "/login?next=%2Faccount"}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200"
        aria-label={user ? "My account" : "Sign in"}
        title={user ? "My orders, saved shops and business" : "Sign in to save shops, or to sell"}
      >
        <UserRound className="size-5" />
      </Link>
    </form>
  );

  const chips = (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {buyer && (
        <label className="relative flex shrink-0 items-center">
          <select
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
            className="h-9 appearance-none rounded-full bg-ink pl-3.5 pr-8 text-sm font-semibold text-white shadow-soft outline-none"
            aria-label="Distance"
          >
            {RADIUS_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.value === "all" ? "All Enugu" : `Within ${r.label}`}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 text-xs text-white/70">▾</span>
        </label>
      )}
      {categories.map((c) => {
        const active = category === c.slug;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setSelected(null);
              setCategory(active ? "" : c.slug);
            }}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold shadow-soft ring-1 transition",
              active ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-stone-700 ring-stone-900/5 hover:bg-stone-50"
            )}
          >
            <CategoryIcon slug={c.slug} className="size-4" />
            {SHORT_NAMES[c.slug] ?? c.name}
            {active && <X className="size-3.5 opacity-80" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#f4f1ea]">
      <div className="absolute inset-0">
        <ShopMap
          shops={shownOnMap}
          selectedSlug={selected?.slug}
          onBoundsChange={onBoundsChange}
          onSelectShop={onSelectSlug}
          onMapClick={() => {
            setSelected(null);
            setSheetOpen(false);
          }}
          onLocate={onLocate}
          locateSignal={locateSignal}
          focus={focus}
          frame={frame}
          padding={padding}
        />
      </div>

      {/* Desktop side panel */}
      <aside className="absolute inset-y-3 left-3 z-10 hidden w-[400px] flex-col overflow-hidden rounded-[28px] bg-white shadow-float lg:flex">
        <div className="space-y-3 border-b border-stone-100 p-4">
          {searchBar}
          {chips}
        </div>
        <div className="flex-1 overflow-y-auto">
          {selected ? (
            <div className="p-5">
              <PlaceDetails shop={selected} onClose={() => setSelected(null)} />
            </div>
          ) : (
            <>
              <p className="px-5 pb-1 pt-4 text-sm font-bold text-stone-500">{title}</p>
              {!buyer && !results && <LocateHint onLocate={() => setLocateSignal((n) => n + 1)} />}
              {list}
            </>
          )}
        </div>
      </aside>

      {/* After a search: where the map zoomed to, and a way to see every shop that has it. */}
      {framed && !selected && (
        <div className="pointer-events-none absolute inset-x-0 top-[124px] z-10 flex justify-center px-3 lg:left-[412px] lg:top-5">
          <div className="pointer-events-auto flex max-w-full animate-fade-in items-center gap-1 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lift">
            <span className="min-w-0 truncate">
              {framed.count === framed.total
                ? `${framed.total} ${framed.total === 1 ? "shop has" : "shops have"} it`
                : `${framed.count} of ${framed.total} shops are ${framed.area ? `around ${framed.area}` : "here"}`}
            </span>
            {framed.count < framed.total ? (
              <button type="button" onClick={showAll} className="ml-1 flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-semibold hover:bg-white/25">
                <Expand className="size-3.5" /> See all
              </button>
            ) : (
              <span className="w-2.5" />
            )}
          </div>
        </div>
      )}

      {/* Phone: floating search + chips */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 space-y-2.5 bg-gradient-to-b from-white/70 to-transparent p-3 pb-6 lg:hidden">
        <div className="pointer-events-auto">{searchBar}</div>
        <div className="pointer-events-auto">{chips}</div>
      </div>

      {/* Locate me */}
      <button
        type="button"
        onClick={() => setLocateSignal((n) => n + 1)}
        className={cn(
          "absolute right-3 z-10 flex size-12 items-center justify-center rounded-full bg-white text-brand-700 shadow-lift transition-[bottom] duration-300 hover:bg-stone-50 lg:bottom-32 lg:right-4",
          selected ? "bottom-[calc(min(62dvh,440px)+12px)]" : sheetOpen ? "bottom-[calc(62dvh+12px)]" : "bottom-[156px]"
        )}
        aria-label="Show my location"
      >
        <LocateFixed className={cn("size-5", buyer && "fill-brand-100")} />
      </button>

      {/* Phone: place card or results sheet */}
      {selected ? (
        <section className="pb-safe-5 absolute inset-x-0 bottom-0 z-20 max-h-[min(62dvh,440px)] animate-sheet-up overflow-y-auto rounded-t-[28px] bg-white px-5 pt-3 shadow-float lg:hidden">
          <span className="mx-auto mb-3 block h-1 w-10 rounded-full bg-stone-200" />
          <PlaceDetails shop={selected} onClose={() => setSelected(null)} />
        </section>
      ) : (
        <section
          className={cn(
            "pb-safe absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[28px] bg-white shadow-float transition-[height] duration-300 ease-out lg:hidden",
            sheetOpen ? "h-[62dvh]" : "h-36"
          )}
        >
          <button type="button" onClick={() => setSheetOpen((o) => !o)} className="flex shrink-0 flex-col items-center px-5 pb-1 pt-2.5" aria-expanded={sheetOpen}>
            <span className="h-1 w-10 rounded-full bg-stone-200" />
            <span className="mt-2.5 w-full text-left text-base font-bold">{title}</span>
            {!sheetOpen && (
              <span className="w-full text-left text-sm text-stone-500">
                {results ? "Tap to see them" : nearby ? `${nearby.length} shops · tap to see the list` : "Loading…"}
              </span>
            )}
          </button>
          {sheetOpen && <div className="min-h-0 flex-1 overflow-y-auto">{list}</div>}
          {!sheetOpen && !buyer && !results && (
            <div className="px-5">
              <button type="button" onClick={() => setLocateSignal((n) => n + 1)} className="text-sm font-semibold text-brand-700">
                Turn on location for what&apos;s closest →
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="px-3 pb-1 pt-3 text-xs font-bold uppercase tracking-wider text-stone-400">{children}</h3>;
}

function ListSkeleton() {
  return (
    <div className="space-y-2 p-2">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-12 rounded-2xl" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-2/3 rounded-lg" />
            <Skeleton className="h-3 w-1/2 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

function LocateHint({ onLocate }: { onLocate: () => void }) {
  return (
    <button type="button" onClick={onLocate} className="mx-4 mb-2 mt-2 flex w-[calc(100%-2rem)] items-center gap-3 rounded-2xl bg-brand-50 p-3 text-left">
      <span className="flex size-10 items-center justify-center rounded-full bg-white text-brand-700">
        <LocateFixed className="size-5" />
      </span>
      <span className="text-sm">
        <span className="block font-semibold text-brand-800">See what&apos;s closest to you</span>
        <span className="text-brand-700/80">Turn on location</span>
      </span>
    </button>
  );
}
