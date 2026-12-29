"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, Clock, Loader2, MapPin, Megaphone, Navigation, Phone, Search, Share2, ShoppingBag, Store, Truck } from "lucide-react";
import { addToCart, cartCount, cartHref, useCart } from "@/lib/cart";
import { api } from "@/lib/api";
import { mainUrl } from "@/lib/config";
import StallTag, { stallText } from "@/components/shopper/StallTag";
import { directionsUrl, locationLine, telUrl, whatsappUrl, nearLandmark, money } from "@/lib/format";
import { hoursRows, isTemporarilyClosed, openNow } from "@/lib/hours";
import { bulkLabel, priceLabel, saleBadge, wasLabel } from "@/lib/productPrice";
import { designVars, socialUrl } from "@/lib/storeDesign";
import { track, useTrackShop } from "@/lib/track";
import type { PublicProductSummary, PublicShop, StoreLayout, StoreSectionType } from "@/lib/types";
import { WhatsAppGlyph } from "@/components/PlaceDetails";
import { ShopSaveButtons } from "@/components/store/SaveButtons";
import { ReportShop, TrustBadges } from "@/components/store/StoreTrust";
import StickyContact from "@/components/StickyContact";
import { ClosedBanner, OnlineBadge, VisitInStoreBadge } from "@/components/StoreBadges";
import { Avatar, ProductThumb, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import AccountLink from "@/components/shopper/AccountLink";

const MiniMap = dynamic(() => import("@/components/MiniMap"), { ssr: false, loading: () => <Skeleton className="h-40" /> });

const surface = "bg-[var(--st-surface)] rounded-[var(--st-radius)]";
const muted = "text-[var(--st-muted)]";
const heading = "[font-family:var(--st-head)] [font-weight:var(--st-head-weight)] [text-transform:var(--st-head-case)]";

// A themed storefront. `preview` is the design screen's phone preview: nothing navigates or loads more,
// and it sizes to its frame (container queries, not the screen width).
export default function StoreView({ shop, preview = false }: { shop: PublicShop; preview?: boolean }) {
  const toast = useToast();
  const { design } = shop;
  const physical = shop.type === "PHYSICAL" && shop.latitude != null && shop.longitude != null;
  const pin = physical ? { lat: shop.latitude!, lng: shop.longitude! } : null;
  const isOpen = physical ? openNow(shop.hours, shop.closedUntil) : null;
  const closed = physical && isTemporarilyClosed(shop.closedUntil);
  const message = `Hello ${shop.name}, I found your ${physical ? "shop" : "store"} on Afia.`;
  const filledHeader = design.theme === "bold";
  const [category, setCategory] = useState<string | null>(null);
  useTrackShop(preview ? null : shop.id);

  const share = async () => {
    if (preview) return;
    track("SHARE", shop.id);
    const url = window.location.href;
    if (navigator.share) await navigator.share({ title: shop.name, url }).catch(() => {});
    else {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    }
  };

  const visible = design.sections.filter((s) => s.visible);
  const has = (t: StoreSectionType) => visible.some((s) => s.type === t);
  const announcement = has("announcement") && design.announcement.text;

  const render = (type: StoreSectionType) => {
    switch (type) {
      case "featured":
        return shop.featured.length > 0 && (
          <section key={type}>
            <h2 className={`mb-3 text-xl ${heading}`}>{design.featured.title || "Featured"}</h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
              {shop.featured.map((p) => (
                <li key={p.id} className="w-40 shrink-0 snap-start @lg:w-48">
                  <ProductCard p={p} layout="grid" preview={preview} />
                </li>
              ))}
            </ul>
          </section>
        );
      case "bundles":
        return shop.bundles.length > 0 && (
          <section key={type}>
            <h2 className={`mb-3 text-xl ${heading}`}>Bundles</h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
              {shop.bundles.map((b) => (
                <li key={b.id} className={`${surface} flex w-64 shrink-0 snap-start flex-col p-4`}>
                  <div className="flex -space-x-3">
                    {b.items.slice(0, 4).map((i) => (
                      <ProductThumb key={`${i.productId}:${i.variantId ?? ""}`} src={i.image} name={i.name} className="size-14 rounded-xl ring-2 ring-[var(--st-surface)]" />
                    ))}
                  </div>
                  <p className="mt-3 font-semibold">{b.name}</p>
                  <p className={`line-clamp-2 text-sm ${muted}`}>{b.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
                  <p className="mt-2 flex items-baseline gap-2">
                    <span className="text-lg font-bold tabular">{money(b.priceKobo)}</span>
                    <s className={`text-sm tabular ${muted}`}>{money(b.separateKobo)}</s>
                  </p>
                  <button
                    type="button"
                    disabled={preview}
                    onClick={() => {
                      try {
                        addToCart(shop, { bundleId: b.id, quantity: 1 });
                        toast("Bundle added to cart");
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Couldn't add that");
                      }
                    }}
                    className="mt-3 h-10 rounded-full bg-[var(--st-accent)] text-sm font-semibold text-[var(--st-accent-ink)] disabled:opacity-90"
                  >
                    Add bundle · save {money(b.separateKobo - b.priceKobo)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      case "collections":
        return shop.collections.length > 0 && (
          <section key={type} aria-label="Categories">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {[{ id: null, name: "All" }, ...shop.collections].map((c) => {
                const on = category === c.id;
                return (
                  <button
                    key={c.id ?? "all"}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ring-1 ring-inset transition ${
                      on ? "bg-[var(--st-accent)] text-[var(--st-accent-ink)] ring-transparent" : "bg-[var(--st-surface)] ring-[var(--st-line)]"
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </section>
        );
      case "products":
        return <Products key={type} shop={shop} layout={design.layout} category={category} preview={preview} />;
      case "about": {
        const text = design.about.text || shop.description;
        return text && (
          <section key={type} className={`${surface} p-5`}>
            <h2 className={`mb-2 text-lg ${heading}`}>About us</h2>
            <p className="whitespace-pre-line">{text}</p>
          </section>
        );
      }
      case "delivery":
        return design.delivery.text && (
          <section key={type} className={`${surface} p-5`}>
            <h2 className={`mb-2 flex items-center gap-2 text-lg ${heading}`}>
              <Truck className="size-5" /> Delivery
            </h2>
            <p className="whitespace-pre-line">{design.delivery.text}</p>
          </section>
        );
      case "location":
        return pin && (
          <section key={type} className={`${surface} p-4`}>
            <h2 className={`mb-3 text-lg ${heading}`}>Visit the shop</h2>
            {preview ? (
              <div className={`flex h-32 items-center justify-center rounded-2xl bg-[var(--st-line)] text-sm ${muted}`}>
                <MapPin className="mr-1 size-4" /> Map
              </div>
            ) : (
              <MiniMap lat={pin.lat} lng={pin.lng} name={shop.name} href={directionsUrl(pin.lat, pin.lng)} />
            )}
            <div className="mt-3 flex gap-3 text-sm">
              <MapPin className="mt-0.5 size-4 shrink-0 text-[var(--st-accent)]" />
              <div>
                <p className="font-medium">{locationLine(shop) || "See the pin on the map"}</p>
                {shop.landmark && <p className={muted}>{nearLandmark(shop.landmark)}</p>}
              </div>
            </div>
            {shop.shopFrontUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.shopFrontUrl} alt={`${shop.name} shop front`} className="mt-3 aspect-[4/3] w-full rounded-2xl object-cover" loading="lazy" />
            )}
          </section>
        );
      case "hours":
        return physical && shop.hours && <Hours key={type} hours={shop.hours} />;
      case "socials": {
        const links = (["instagram", "tiktok", "facebook"] as const).filter((k) => design.socials[k]);
        return links.length > 0 && (
          <section key={type} className="flex flex-wrap justify-center gap-2">
            {links.map((k) => (
              <a
                key={k}
                href={preview ? undefined : socialUrl(k, design.socials[k])}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex h-10 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-inset ring-[var(--st-line)] ${surface}`}
              >
                {k === "instagram" ? "Instagram" : k === "tiktok" ? "TikTok" : "Facebook"} · @{design.socials[k]}
              </a>
            ))}
          </section>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div style={designVars(design.theme, design.accent, design.font)} className="@container min-h-full bg-[var(--st-bg)] text-[var(--st-text)]">
      {announcement && (
        <div className="flex items-center justify-center gap-2 bg-[var(--st-accent)] px-4 py-2 text-center text-sm font-semibold text-[var(--st-accent-ink)]">
          <Megaphone className="size-4 shrink-0" /> {announcement}
        </div>
      )}
      <div className={`mx-auto max-w-5xl ${preview ? "pb-8" : "pb-28 @3xl:pb-12"}`}>
        {/* Cover */}
        <div
          className={`relative h-40 overflow-hidden @lg:h-56 @3xl:mt-4 @3xl:rounded-[var(--st-radius)] ${
            filledHeader ? "bg-[var(--st-accent)]" : "bg-gradient-to-br from-[var(--st-accent)] to-[color-mix(in_srgb,var(--st-accent)_60%,white)]"
          }`}
        >
          {shop.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.coverUrl} alt={`${shop.name} cover`} className="size-full object-cover" />
          ) : (
            <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:22px_22px]" />
          )}
          {!preview && (
            <div className="absolute inset-x-0 top-0 flex justify-between p-3">
              <a href={mainUrl("/explore")} className="flex size-10 items-center justify-center rounded-full bg-white/90 text-stone-900 shadow-soft backdrop-blur" aria-label="Find more shops on Afia">
                <ArrowLeft className="size-5" />
              </a>
              <div className="flex gap-2">
                <ShopSaveButtons shopId={shop.id} />
                <AccountLink variant="icon" />
                <button type="button" onClick={share} className="flex size-10 items-center justify-center rounded-full bg-white/90 text-stone-900 shadow-soft backdrop-blur" aria-label="Share">
                  <Share2 className="size-4.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-8 px-4 @3xl:px-0">
          {/* Header */}
          <div>
            <Avatar name={shop.name} src={shop.logoUrl} className="relative z-10 -mt-10 size-22 rounded-[var(--st-radius)] text-4xl ring-4 ring-[var(--st-bg)]" />
            <h1 className={`mt-3 flex items-center gap-2 text-[28px] leading-tight @lg:text-4xl ${heading}`}>
              {shop.name}
              {shop.visitInStore && <BadgeCheck className="size-7 shrink-0 text-[var(--st-accent)]" aria-label="Location confirmed" />}
            </h1>
            {physical && stallText(shop) && (
              <div className="mt-2.5">
                <StallTag tone="store">{stallText(shop)}</StallTag>
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {shop.visitInStore && <VisitInStoreBadge />}
              {!physical && <OnlineBadge />}
              <TrustBadges shop={shop} preview={preview} />
            </div>
            <div className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${muted}`}>
              {shop.category && <span>{shop.category.name}</span>}
              {physical && shop.area && (shop.building || shop.shopNumber) && shop.area.trim().toLowerCase() !== shop.building?.trim().toLowerCase() && (
                <span className="flex items-center gap-1">
                  <MapPin className="size-4" /> {shop.area}
                </span>
              )}
              {isOpen !== null && (
                <span className={`flex items-center gap-1 font-semibold ${isOpen ? "text-[var(--st-accent)]" : "text-red-500"}`}>
                  <Clock className="size-4" /> {isOpen ? "Open now" : "Closed now"}
                </span>
              )}
            </div>
            {closed && <ClosedBanner className="mt-4 max-w-2xl" closedUntil={shop.closedUntil!} note={shop.closedNote} />}
            {/* On phones the bottom contact bar does this (it hides from lg up), so this row shows from lg.
                The preview has no bottom bar, so it shows WhatsApp and Call here instead. */}
            <div className={`mt-5 gap-2 [&>a]:min-w-0 [&>a]:flex-1 [&_svg]:shrink-0 @lg:[&>a]:flex-none ${preview ? "flex [&>a:nth-child(3)]:hidden" : "hidden lg:flex"}`}>
              {shop.whatsapp && (
                <a
                  href={preview ? undefined : whatsappUrl(shop.whatsapp, message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--st-accent)] px-3 font-semibold text-[var(--st-accent-ink)] @lg:px-5"
                >
                  <WhatsAppGlyph /> WhatsApp
                </a>
              )}
              <a href={preview ? undefined : telUrl(shop.phone)} className={`flex h-12 items-center justify-center gap-2 rounded-2xl px-3 font-semibold ring-1 ring-inset ring-[var(--st-line)] @lg:px-5 ${surface}`}>
                <Phone className="size-4.5" /> Call
              </a>
              {pin && (
                <a
                  href={preview ? undefined : directionsUrl(pin.lat, pin.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex h-12 items-center justify-center gap-2 rounded-2xl px-3 font-semibold ring-1 ring-inset ring-[var(--st-line)] @lg:px-5 ${surface}`}
                >
                  <Navigation className="size-4.5" /> Directions
                </a>
              )}
            </div>
          </div>

          {visible.filter((s) => s.type !== "announcement").map((s) => render(s.type))}

          <footer className={`pt-4 text-center text-xs ${muted}`}>
            {preview ? (
              "Powered by Afia"
            ) : (
              <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                <AccountLink />
                <a href={mainUrl("/")} className="font-semibold">
                  Powered by Afia
                </a>
                <ReportShop slug={shop.slug} />
              </span>
            )}
          </footer>
        </div>
      </div>
      {!preview && <CartButton shop={shop} />}
      {!preview && <StickyContact phone={shop.phone} whatsapp={shop.whatsapp} lat={pin?.lat ?? null} lng={pin?.lng ?? null} message={message} />}
    </div>
  );
}

// Floats above the contact bar once something is in the cart.
function CartButton({ shop }: { shop: PublicShop }) {
  const cart = useCart(shop.id);
  const count = cartCount(cart);
  if (!count) return null;
  return (
    <Link
      href={cartHref(shop)}
      className="fixed bottom-24 right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-[var(--st-accent)] px-5 font-semibold text-[var(--st-accent-ink)] shadow-float lg:bottom-6"
    >
      <ShoppingBag className="size-5" /> Cart · {count}
    </Link>
  );
}

// All products: first page comes with the shop; search, category and "more" load from the server.
function Products({ shop, layout, category, preview }: { shop: PublicShop; layout: StoreLayout; category: string | null; preview: boolean }) {
  const [query, setQuery] = useState("");
  const [list, setList] = useState({ key: "", products: shop.products, next: shop.nextCursor });
  const [loading, setLoading] = useState(false);
  const key = `${query.trim()}|${category ?? ""}`;
  const first = useRef(true);

  useEffect(() => {
    if (preview) return;
    // The first page for "no filter" came with the shop.
    if (first.current && key === "|") {
      first.current = false;
      return;
    }
    first.current = false;
    let cancelled = false;
    const id = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (category) params.set("category", category);
      api<{ products: PublicProductSummary[]; nextCursor: string | null }>(`/api/public/shops/${shop.slug}/products?${params}`)
        .then((d) => !cancelled && setList({ key, products: d.products, next: d.nextCursor }))
        .catch(() => {})
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [key, query, category, shop.slug, preview]);

  const more = async () => {
    if (!list.next) return;
    setLoading(true);
    const params = new URLSearchParams({ cursor: list.next });
    if (query.trim()) params.set("q", query.trim());
    if (category) params.set("category", category);
    try {
      const d = await api<{ products: PublicProductSummary[]; nextCursor: string | null }>(`/api/public/shops/${shop.slug}/products?${params}`);
      setList((l) => ({ ...l, products: [...l.products, ...d.products], next: d.nextCursor }));
    } catch {
      // the button stays so they can tap again
    } finally {
      setLoading(false);
    }
  };

  const cols =
    layout === "boutique"
      ? "grid grid-cols-2 gap-x-3 gap-y-6 @3xl:grid-cols-3"
      : layout === "grid"
        ? "grid grid-cols-2 gap-3 @lg:grid-cols-3 @3xl:grid-cols-4"
        : `divide-y divide-[var(--st-line)] ${surface} px-4`;

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className={`text-xl ${heading}`}>
          Products <span className={muted}>{shop.productCount}</span>
        </h2>
        {(shop.productCount > 8 || query) && (
          <div className="relative w-44 @lg:w-64">
            <Search className={`pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 ${muted}`} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this shop"
              disabled={preview}
              className="h-10 w-full rounded-full bg-[var(--st-surface)] pl-9 pr-3 text-sm ring-1 ring-[var(--st-line)] focus:outline-none focus:ring-2 focus:ring-[var(--st-accent)]"
            />
          </div>
        )}
      </div>
      {list.products.length === 0 && !loading ? (
        <div className={`${surface} flex flex-col items-center gap-2 p-8 text-center`}>
          <Store className={`size-7 ${muted}`} />
          <p className="font-semibold">{query || category ? "Nothing matches" : "No products listed yet"}</p>
          {!query && !category && <p className={`text-sm ${muted}`}>Call or WhatsApp the shop to ask what they have.</p>}
        </div>
      ) : (
        <ul className={`${cols} ${loading && list.key !== key ? "opacity-60" : ""}`}>
          {list.products.map((p) => (
            <li key={p.id}>
              <ProductCard p={p} layout={layout} preview={preview} />
            </li>
          ))}
        </ul>
      )}
      {list.next && !preview && (
        <button
          type="button"
          onClick={more}
          disabled={loading}
          className={`mx-auto mt-5 flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold ring-1 ring-inset ring-[var(--st-line)] ${surface}`}
        >
          {loading && <Loader2 className="size-4 animate-spin" />} Show more
        </button>
      )}
    </section>
  );
}

function ProductCard({ p, layout, preview }: { p: PublicProductSummary; layout: StoreLayout; preview: boolean }) {
  const was = wasLabel(p);
  const price = (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className={`font-bold tabular ${p.priceMode === "CALL_FOR_PRICE" ? "text-[var(--st-muted)]" : ""}`}>{priceLabel(p)}</span>
      {was && <s className="text-xs tabular text-[var(--st-muted)]">{was}</s>}
    </span>
  );
  const badge = saleBadge(p);
  const out = p.quantity === 0;
  let body: React.ReactNode;
  if (layout === "catalog" || layout === "menu") {
    const thumb = layout === "catalog" ? "size-16" : "size-12";
    body = (
      <div className="flex items-center gap-3 py-3">
        {(layout === "catalog" || p.images[0]) && <ProductThumb src={p.images[0]?.url} name={p.name} className={`${thumb} shrink-0 rounded-xl`} />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{p.name}</p>
          {layout === "menu" && p.description && <p className="line-clamp-1 text-sm text-[var(--st-muted)]">{p.description}</p>}
          {out && <p className="text-xs font-semibold text-red-500">Out of stock</p>}
        </div>
        <span className="shrink-0">{price}</span>
      </div>
    );
  } else {
    const tall = layout === "boutique";
    body = (
      <div className={tall ? "text-center" : ""}>
        <div className="relative overflow-hidden rounded-[var(--st-radius)]">
          <ProductThumb src={p.images[0]?.url} name={p.name} className={`${tall ? "aspect-[3/4]" : "aspect-square"} w-full transition duration-300 group-hover:scale-[1.03]`} />
          {out && <span className="absolute left-2 top-2 rounded-full bg-ink/75 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">Out of stock</span>}
          {badge && !out && <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white">{badge}</span>}
        </div>
        <p className="mt-2 truncate font-medium">{p.name}</p>
        <p className="text-lg">{price}</p>
        {bulkLabel(p) && <p className="text-xs font-semibold text-[var(--st-accent)]">{bulkLabel(p)}</p>}
      </div>
    );
  }
  return preview ? (
    <div className="group">{body}</div>
  ) : (
    <Link href={`/p/${p.id}`} className="group block">
      {body}
    </Link>
  );
}

function Hours({ hours }: { hours: NonNullable<PublicShop["hours"]> }) {
  const today = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Africa/Lagos" }).format(new Date());
  return (
    <section className={`${surface} p-4`}>
      <h2 className={`mb-2 flex items-center gap-2 text-lg ${heading}`}>
        <Clock className="size-4.5" /> Opening hours
      </h2>
      <dl className="text-sm">
        {hoursRows(hours).map((r) => (
          <div key={r.day} className={`flex justify-between rounded-lg px-2 py-1.5 ${r.day === today ? "bg-[var(--st-accent)] font-semibold text-[var(--st-accent-ink)]" : ""}`}>
            <dt className={r.day === today ? "" : "text-[var(--st-muted)]"}>{r.day}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
