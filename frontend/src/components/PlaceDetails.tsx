"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BadgeCheck, Clock, MapPin, Navigation, Phone, Share2, Store, X } from "lucide-react";
import { api } from "@/lib/api";
import { CategoryIcon } from "@/lib/categoryIcons";
import { directionsUrl, formatDistance, locationLine, telUrl, whatsappUrl, nearLandmark } from "@/lib/format";
import { isTemporarilyClosed, openNow, reopenLabel } from "@/lib/hours";
import { priceLabel } from "@/lib/productPrice";
import { VisitInStoreBadge } from "@/components/StoreBadges";
import type { MapShop, PublicShop } from "@/lib/types";
import { useTrackShop } from "@/lib/track";
import { ActionButton } from "@/components/ui/Button";
import { Avatar, ProductThumb, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

export const WhatsAppGlyph = ({ className = "size-5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm8.4-18.2A11.8 11.8 0 0 0 1.7 17.8L0 24l6.3-1.7A11.8 11.8 0 0 0 24 12c0-3.2-1.2-6.1-3.6-8.4z" />
  </svg>
);

// Place card for a selected shop: who they are, whether they're open, how to get there, what they sell.
export default function PlaceDetails({ shop, onClose, compact }: { shop: MapShop; onClose: () => void; compact?: boolean }) {
  // A shop opened from the map counts as a view; its call / WhatsApp / directions taps count too.
  useTrackShop(shop.id);
  const toast = useToast();
  const [full, setFull] = useState<{ slug: string; shop: PublicShop } | null>(null);
  const details = full?.slug === shop.slug ? full.shop : null;

  useEffect(() => {
    let cancelled = false;
    api<{ shop: PublicShop }>(`/api/public/shops/${shop.slug}`)
      .then((d) => !cancelled && setFull({ slug: shop.slug, shop: d.shop }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shop.slug]);

  // The map list already knows about "Closed today"; the full details may be a moment behind.
  const closedUntil = details?.closedUntil ?? shop.closedUntil ?? null;
  const tempClosed = isTemporarilyClosed(closedUntil);
  const open = details ? openNow(details.hours, closedUntil) : tempClosed ? false : null;
  const where = details ? locationLine(details) : shop.area;
  const share = async () => {
    const url = `${window.location.origin}/s/${shop.slug}`;
    if (navigator.share) await navigator.share({ title: shop.name, url }).catch(() => {});
    else {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="flex items-start gap-3">
        <Avatar name={shop.name} src={shop.logoUrl} className="size-14 text-xl" />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-xl font-bold leading-tight">
            <span className="truncate">{shop.name}</span>
            {shop.status === "VERIFIED" && <BadgeCheck className="size-5 shrink-0 text-brand-600" aria-label="Verified" />}
          </h2>
          <p className="mt-0.5 flex items-center gap-1 text-sm text-stone-500">
            <CategoryIcon slug={shop.categorySlug} className="size-3.5 shrink-0" />
            <span className="truncate">{[shop.categoryName ?? details?.category?.name, shop.distanceM != null && formatDistance(shop.distanceM)].filter(Boolean).join(" · ") || "Shop"}</span>
          </p>
          {open != null && (
            <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold">
              <Clock className="size-3.5" />
              <span className={open ? "text-brand-700" : "text-red-600"}>
                {open ? "Open now" : tempClosed ? `Closed · ${reopenLabel(closedUntil!).toLowerCase()}` : "Closed now"}
              </span>
            </p>
          )}
          {details?.visitInStore && <VisitInStoreBadge className="mt-1.5" />}
        </div>
        <button type="button" onClick={onClose} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-600 hover:bg-stone-200" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>

      <div className="no-scrollbar -mx-1 mt-4 flex justify-between gap-1 overflow-x-auto px-1">
        <ActionButton primary icon={<Navigation className="size-5" />} label="Directions" href={directionsUrl(shop.latitude, shop.longitude)} target="_blank" />
        {details ? (
          <ActionButton icon={<Phone className="size-5" />} label="Call" href={telUrl(details.phone)} />
        ) : (
          <ActionButton icon={<Phone className="size-5" />} label="Call" />
        )}
        {details?.whatsapp && (
          <ActionButton icon={<WhatsAppGlyph />} label="WhatsApp" href={whatsappUrl(details.whatsapp, `Hello ${shop.name}, I found you on Afia.`)} target="_blank" />
        )}
        <ActionButton icon={<Store className="size-5" />} label="Store" href={`/s/${shop.slug}`} />
        <ActionButton icon={<Share2 className="size-5" />} label="Share" onClick={share} />
      </div>

      {where && (
        <div className="mt-4 flex gap-3 rounded-2xl bg-stone-50 p-3 text-sm">
          <MapPin className="mt-0.5 size-4 shrink-0 text-brand-700" />
          <div>
            <p className="font-medium">{where}</p>
            {details?.landmark && <p className="text-stone-500">{nearLandmark(details.landmark)}</p>}
          </div>
        </div>
      )}

      {!compact && (
        <div className="mt-5">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="font-bold">In stock here</h3>
            {details && details.productCount > 0 && (
              <Link href={`/s/${shop.slug}`} className="text-sm font-semibold text-brand-700">
                See all {details.productCount}
              </Link>
            )}
          </div>
          {!details ? (
            <div className="flex gap-2">
              <Skeleton className="h-40 w-32" />
              <Skeleton className="h-40 w-32" />
              <Skeleton className="h-40 w-32" />
            </div>
          ) : details.products.length === 0 ? (
            <p className="text-sm text-stone-500">No products listed yet. Call to ask what they have.</p>
          ) : (
            <div className="no-scrollbar -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1">
              {details.products.slice(0, 10).map((p) => (
                <Link key={p.id} href={`/p/${p.id}`} className="w-32 shrink-0">
                  <ProductThumb src={p.images[0]?.url} name={p.name} className="aspect-square w-full rounded-2xl" />
                  <p className="mt-1.5 truncate text-sm font-medium">{p.name}</p>
                  <p className="text-sm font-bold tabular">{priceLabel(p)}</p>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
