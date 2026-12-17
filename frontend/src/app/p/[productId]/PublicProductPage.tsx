"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, ChevronRight, HandCoins, MapPin, Navigation, Package, Phone, Share2, ShoppingBag } from "lucide-react";
import { addToCart, cartCount, cartHref, heldInCart, useCart } from "@/lib/cart";
import { storeUrl } from "@/lib/config";
import { track as trackEvent, useTrackShop } from "@/lib/track";
import { Stepper } from "@/components/ui/Field";
import { api, errorMessage } from "@/lib/api";
import { directionsUrl, formatPrice, locationLine, money, telUrl, whatsappUrl, nearLandmark, ageLabel } from "@/lib/format";
import { isTemporarilyClosed } from "@/lib/hours";
import { priceLabel, saleBadge, wasLabel } from "@/lib/productPrice";
import { percentOff } from "@/lib/pricing";
import OfferSheet from "@/components/store/OfferSheet";
import { WishlistButton } from "@/components/store/SaveButtons";
import { ProductQuestions, StockAlertButton } from "@/components/store/ProductExtras";
import type { PublicProduct, PublicVariant } from "@/lib/types";
import { WhatsAppGlyph } from "@/components/PlaceDetails";
import { useT } from "@/lib/i18n";
import StickyContact from "@/components/StickyContact";
import { ClosedBanner, OnlineBadge, VisitInStoreBadge } from "@/components/StoreBadges";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Avatar, Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import StallTag, { stallText } from "@/components/shopper/StallTag";
import AccountLink from "@/components/shopper/AccountLink";

export default function PublicProductPage() {
  const { productId } = useParams<{ productId: string }>();
  const toast = useToast();
  const { t } = useT();
  const [product, setProduct] = useState<PublicProduct | null>(null);
  const [active, setActive] = useState(0);
  // Chosen option values, e.g. { Size: "42", Colour: "Black" }.
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [offering, setOffering] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const cart = useCart(product?.shop.id ?? null);
  useTrackShop(product?.shop.id ?? null, product?.id);

  useEffect(() => {
    api<{ product: PublicProduct }>(`/api/public/products/${productId}`)
      .then((d) => {
        setProduct(d.product);
        document.title = `${d.product.name} · Afia`;
        // Start on the first option that's in stock.
        const first = d.product.variants.find((v) => v.quantity > 0) ?? d.product.variants[0];
        if (first?.attributes) setChoice(first.attributes);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [productId]);

  const variant = useMemo(() => matchVariant(product?.variants ?? [], choice), [product, choice]);

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<Package className="size-7" />} title="Product not found" body={error} action={<ButtonLink href="/explore">Back to the map</ButtonLink>} />
      </main>
    );
  }
  if (!product) {
    return (
      <main className="mx-auto grid max-w-6xl gap-6 p-4 lg:grid-cols-2">
        <Skeleton className="aspect-square rounded-[28px]" />
        <div className="space-y-3">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-32" />
        </div>
      </main>
    );
  }

  const { shop } = product;
  const hasVariants = product.variants.length > 0;
  const bps = product.sale?.percentBps;
  const listKobo = variant ? (variant.priceKobo ?? product.priceKobo) : product.priceKobo;
  const price = variant
    ? formatPrice(listKobo == null ? null : percentOff(listKobo, bps), product.priceMode)
    : hasVariants
      ? priceLabel(product)
      : formatPrice(listKobo == null ? null : percentOff(listKobo, bps), product.priceMode);
  const was = variant ? (bps && listKobo != null && product.priceMode === "SHOWN" ? money(listKobo) : null) : wasLabel(product);
  const badge = saleBadge(product);
  const stock = variant ? variant.quantity : product.quantity;
  const canOffer = Boolean(product.negotiable) && stock > 0 && (!hasVariants || Boolean(variant));
  const itemName = variant ? `${product.name} (${variant.name})` : product.name;
  const message = `Hello ${shop.name}, I saw "${itemName}" (${price}) on Afia. Is it available?`;
  const pin = shop.type === "PHYSICAL" && shop.latitude != null && shop.longitude != null ? { lat: shop.latitude, lng: shop.longitude } : null;
  const closed = pin && isTemporarilyClosed(shop.closedUntil);
  const tiers = product.priceMode === "SHOWN" && !variant?.priceKobo ? product.priceTiers : null;
  const images = product.images.length ? product.images : [{ url: "" }];
  const goTo = (i: number) => {
    setActive(i);
    track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: "smooth" });
  };
  // Buyable here: a shown price, in stock, and an option picked if there are options.
  const canBuy = product.priceMode !== "CALL_FOR_PRICE" && stock > 0 && (!hasVariants || Boolean(variant));
  // What's already in the cart comes out of the same stock, so the shopper can't add more than the shop has.
  const inCart = heldInCart(cart, product.id, variant?.id);
  const room = Math.max(0, stock - inCart);
  const want = Math.min(qty, Math.max(1, room));
  const add = () => {
    try {
      const added = addToCart(shop, { productId: product.id, ...(variant && { variantId: variant.id }), quantity: want }, stock);
      toast(added < want ? `Added ${added} × ${itemName}. That's all the shop has.` : `Added ${added} × ${itemName}`);
      setQty(1);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't add to cart", "error");
    }
  };
  const share = async () => {
    trackEvent("SHARE", shop.id);
    if (navigator.share) await navigator.share({ title: product.name, text: `${product.name} · ${price}`, url: window.location.href }).catch(() => {});
    else {
      await navigator.clipboard.writeText(window.location.href);
      toast("Link copied");
    }
  };

  const safetyNote = pin
    ? "Go and see it in person before you pay. Prices can change, so confirm with the shop."
    : "This is an online store. Confirm price, delivery and payment with the seller before you pay.";

  // Desktop: photo (with the safety note) beside everything you act on, so the two sides end
  // about level; questions run full width below. Phones: one column.
  return (
    <main className="mx-auto max-w-6xl pb-28 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:gap-y-10 lg:p-8 lg:pb-12">
      {/* Gallery */}
      <div className="lg:sticky lg:top-6 lg:self-start">
        <div className="relative overflow-hidden bg-stone-100 lg:rounded-[28px]">
          <div
            ref={track}
            className="no-scrollbar flex aspect-square snap-x snap-mandatory overflow-x-auto"
            onScroll={(e) => setActive(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          >
            {images.map((img, i) => (
              <div key={i} className="size-full shrink-0 snap-center">
                {img.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img.url} alt={i === 0 ? product.name : ""} className="size-full object-cover" />
                ) : (
                  <div className="flex size-full items-center justify-center font-display text-7xl font-semibold text-stone-300">{product.name.charAt(0)}</div>
                )}
              </div>
            ))}
          </div>
          <div className="absolute inset-x-0 top-0 flex justify-between p-3">
            <button type="button" onClick={() => history.back()} className="flex size-10 items-center justify-center rounded-full bg-white/90 shadow-soft backdrop-blur" aria-label="Back">
              <ArrowLeft className="size-5" />
            </button>
            <div className="flex gap-2">
              <WishlistButton productId={product.id} />
              <button type="button" onClick={share} className="flex size-10 items-center justify-center rounded-full bg-white/90 shadow-soft backdrop-blur" aria-label="Share">
                <Share2 className="size-4.5" />
              </button>
            </div>
          </div>
          {images.length > 1 && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
              {images.map((_, i) => (
                <button key={i} type="button" onClick={() => goTo(i)} className={cn("h-1.5 rounded-full transition-all", i === active ? "w-5 bg-white" : "w-1.5 bg-white/60")} aria-label={`Photo ${i + 1}`} />
              ))}
            </div>
          )}
        </div>
        {images.length > 1 && (
          <div className="mt-3 hidden gap-2 lg:flex">
            {images.map((img, i) => (
              <button key={i} type="button" onClick={() => goTo(i)} className={cn("size-20 overflow-hidden rounded-2xl ring-2 transition", i === active ? "ring-brand-600" : "ring-transparent opacity-70 hover:opacity-100")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
        <p className="mt-4 hidden text-sm text-stone-500 lg:block">{safetyNote}</p>
      </div>

      {/* Details */}
      <div className="space-y-6 px-4 pt-5 lg:px-0 lg:pt-2">
        <div>
          {product.category && <p className="text-sm font-semibold text-brand-700">{product.category.name}</p>}
          <h1 className="mt-1 text-[28px] font-bold leading-tight sm:text-4xl">{product.name}</h1>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
            <span className={cn("font-display text-3xl font-semibold tabular", product.priceMode === "CALL_FOR_PRICE" && "text-stone-500")}>{price}</span>
            {was && <s className="text-lg tabular text-stone-400">{was}</s>}
            {badge && <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-sm font-bold text-white">{badge}</span>}
          </p>
          {product.priceMode === "SHOWN" && product.priceUpdatedAt && <p className="mt-1 text-xs text-stone-500">{t("buy.priceUpdated", { when: ageLabel(product.priceUpdatedAt) })}</p>}
          {product.sale && <p className="mt-1 text-sm font-semibold text-red-700">Sale ends {new Date(product.sale.endsAt).toLocaleString("en-NG", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" })}</p>}
          <div className="mt-3">
            {hasVariants && !variant ? (
              <Badge tone="stone">{t("buy.chooseOption")}</Badge>
            ) : stock === 0 ? (
              <Badge tone="amber">{t("buy.outOfStock")}</Badge>
            ) : stock <= 3 ? (
              <Badge tone="amber">{t("buy.onlyLeft", { count: stock })}</Badge>
            ) : (
              <Badge tone="green">{t("buy.inStock")}</Badge>
            )}
          </div>
        </div>

        {hasVariants && product.variantOptions && (
          <div className="space-y-4">
            {product.variantOptions.map((opt) => (
              <div key={opt.name}>
                <p className="mb-2 text-sm font-semibold">
                  {opt.name}
                  {choice[opt.name] && <span className="font-normal text-stone-500">: {choice[opt.name]}</span>}
                </p>
                <div className="flex flex-wrap gap-2">
                  {opt.values.map((value) => {
                    const next = { ...choice, [opt.name]: value };
                    const match = matchVariant(product.variants, next);
                    const selected = choice[opt.name] === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setChoice(next)}
                        disabled={!match}
                        className={cn(
                          "min-w-12 rounded-2xl px-4 py-2.5 text-sm font-semibold ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-30",
                          selected ? "bg-ink text-white ring-ink" : "bg-white ring-stone-200 hover:ring-stone-400",
                          match && match.quantity === 0 && !selected && "text-stone-400 line-through"
                        )}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {tiers && tiers.length > 0 && (
          <div className="rounded-2xl bg-brand-50 p-4">
            <p className="text-sm font-bold text-brand-900">Buying in bulk?</p>
            <ul className="mt-1.5 space-y-1 text-sm">
              {tiers.map((t) => (
                <li key={t.minQty} className="flex justify-between">
                  <span className="text-stone-600">{t.minQty} or more</span>
                  <span className="font-semibold tabular">{money(t.priceKobo)} each</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {canBuy && (
          <div className="flex items-center gap-3">
            {/* Same height as the button beside it. */}
            <div className="flex h-13 items-center rounded-2xl bg-white px-1.5 ring-1 ring-inset ring-stone-200">
              <Stepper value={want} min={1} max={Math.max(1, room)} onChange={setQty} />
            </div>
            <Button className="flex-1" size="lg" icon={<ShoppingBag className="size-5" />} onClick={add}>
              {t("buy.addToCart")}
            </Button>
          </div>
        )}
        {canBuy && inCart > 0 && (
          <p className={cn("-mt-2 text-center text-sm font-medium", room === 0 ? "text-amber-700" : "text-stone-500")}>
            {room === 0 ? t("buy.allInCart", { count: stock }) : t("buy.inCart", { count: inCart })}
          </p>
        )}
        {stock <= 0 && (!hasVariants || variant) && <StockAlertButton productId={product.id} variantId={variant?.id ?? null} />}
        {canOffer && (
          <>
            <Button variant="secondary" className="w-full" size="lg" icon={<HandCoins className="size-5" />} onClick={() => setOffering(true)}>
              {t("buy.makeOffer")}
            </Button>
            <OfferSheet
              open={offering}
              onClose={() => setOffering(false)}
              productId={product.id}
              variantId={variant?.id ?? null}
              itemName={itemName}
              listKobo={listKobo == null ? null : percentOff(listKobo, bps)}
              maxQty={stock}
            />
          </>
        )}
        {cartCount(cart) > 0 && (
          <Link href={cartHref(shop)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-ink font-semibold text-white">
            <ShoppingBag className="size-4.5" /> {t("buy.viewCart", { count: cartCount(cart) })}
          </Link>
        )}

        <div className="hidden gap-2 lg:flex">
          {shop.whatsapp && (
            <a href={whatsappUrl(shop.whatsapp, message)} target="_blank" rel="noopener noreferrer" className="flex h-13 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white">
              <WhatsAppGlyph /> {t("buy.askOnWhatsApp")}
            </a>
          )}
          <a href={telUrl(shop.phone)} className="flex h-13 flex-1 items-center justify-center gap-2 rounded-2xl bg-white font-semibold ring-1 ring-inset ring-stone-200 hover:bg-stone-50">
            <Phone className="size-4.5" /> {t("buy.callShop")}
          </a>
        </div>

        {product.description && (
          <div>
            <h2 className="mb-1.5 font-bold">{t("buy.aboutItem")}</h2>
            <p className="whitespace-pre-line text-stone-700">{product.description}</p>
          </div>
        )}

        <Card className="overflow-hidden">
          <a href={storeUrl(shop)} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
            <Avatar name={shop.name} src={shop.logoUrl} className="size-12 text-lg" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">{t("buy.soldBy")}</p>
              <p className="flex items-center gap-1 font-bold">
                <span className="truncate">{shop.name}</span>
                {shop.visitInStore && <BadgeCheck className="size-4 shrink-0 text-brand-600" />}
              </p>
              <div className="mt-1">{shop.visitInStore ? <VisitInStoreBadge /> : !pin ? <OnlineBadge /> : null}</div>
            </div>
            <ChevronRight className="size-5 text-stone-400" />
          </a>
          {pin && (
            <div className="flex gap-3 border-t border-stone-100 p-4 text-sm">
              <MapPin className="mt-0.5 size-4 shrink-0 text-brand-700" />
              <div className="flex-1">
                {shop.building || shop.shopNumber ? (
                  <>
                    <StallTag size="sm">{stallText(shop)}</StallTag>
                    <p className="mt-1.5 font-medium">{locationLine({ addressLine: shop.addressLine, area: shop.area }) || locationLine(shop)}</p>
                  </>
                ) : (
                  <p className="font-medium">{locationLine(shop) || "See the pin on the map"}</p>
                )}
                {shop.landmark && <p className="text-stone-500">{nearLandmark(shop.landmark)}</p>}
              </div>
              <a href={directionsUrl(pin.lat, pin.lng)} target="_blank" rel="noopener noreferrer" className="flex h-9 items-center gap-1.5 self-center rounded-full bg-brand-50 px-3 text-sm font-semibold text-brand-800">
                <Navigation className="size-4" /> Go
              </a>
            </div>
          )}
          {closed && <ClosedBanner className="m-4 mt-0" closedUntil={shop.closedUntil!} note={shop.closedNote} />}
        </Card>
      </div>

      <div className="space-y-6 px-4 pt-6 lg:col-span-2 lg:max-w-3xl lg:px-0 lg:pt-0">
        <ProductQuestions productId={product.id} />
        <p className="text-sm text-stone-500 lg:hidden">{safetyNote}</p>
        <p className="pb-4 text-center text-sm text-stone-600">
          <AccountLink />
        </p>
      </div>

      <StickyContact phone={shop.phone} whatsapp={shop.whatsapp} lat={pin?.lat ?? null} lng={pin?.lng ?? null} message={message} />
    </main>
  );
}

// The variant whose attributes match every chosen value.
function matchVariant(variants: PublicVariant[], choice: Record<string, string>) {
  const keys = Object.keys(choice);
  if (!keys.length) return null;
  return variants.find((v) => v.attributes && keys.every((k) => v.attributes![k] === choice[k])) ?? null;
}
