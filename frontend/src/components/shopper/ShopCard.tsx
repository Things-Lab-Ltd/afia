"use client";

import Link from "next/link";
import { BadgeCheck, Bell, BellRing, Globe, MapPin } from "lucide-react";
import { useSaved } from "@/lib/buyer";
import { formatDistance } from "@/lib/format";
import { isTemporarilyClosed } from "@/lib/hours";
import type { CatalogShopResult } from "@/lib/types";
import { Avatar } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import StallTag, { stallText } from "./StallTag";

// A shop in the search results. Following needs an account: signed out, it goes to sign up first.
export default function ShopCard({ shop }: { shop: CatalogShopResult }) {
  const saved = useSaved();
  const toast = useToast();
  const following = saved.follows(shop.id);
  const where =
    shop.type === "ONLINE" ? "Online store" : [shop.distanceM != null ? formatDistance(shop.distanceM) : null, shop.area].filter(Boolean).join(" · ") || "Walk-in shop";

  const follow = () =>
    saved
      .setFollow(shop.id, !following)
      .then((done) => done && toast(following ? `Stopped following ${shop.name}` : `Following ${shop.name}: you'll hear about their sales`))
      .catch((err) => toast(err instanceof Error ? err.message : "Couldn't follow that shop", "error"));

  return (
    <article className="flex w-64 shrink-0 flex-col rounded-[26px] bg-white p-4 shadow-soft ring-1 ring-stone-900/5 sm:w-72">
      <Link href={`/s/${shop.slug}`} className="flex items-center gap-3">
        <Avatar name={shop.name} src={shop.logoUrl} className="size-12 text-lg" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 font-semibold">
            <span className="truncate">{shop.name}</span>
            {shop.status === "VERIFIED" && <BadgeCheck className="size-4 shrink-0 text-brand-600" aria-label="Verified shop" />}
          </p>
          <p className="flex items-center gap-1 truncate text-sm text-stone-500">
            {shop.type === "ONLINE" ? <Globe className="size-3.5 shrink-0" /> : <MapPin className="size-3.5 shrink-0" />}
            <span className="truncate">{where}</span>
          </p>
        </div>
      </Link>
      {shop.type === "PHYSICAL" && (shop.building || shop.shopNumber) && (
        <div className="mt-3">
          <StallTag size="sm">{stallText(shop)}</StallTag>
        </div>
      )}
      <p className="mt-3 truncate text-sm text-stone-600">
        {[shop.categoryName, `${shop.productCount} ${shop.productCount === 1 ? "item" : "items"}`].filter(Boolean).join(" · ")}
        {isTemporarilyClosed(shop.closedUntil) && <span className="font-semibold text-marigold-700"> · Closed for now</span>}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={follow}
          disabled={saved.signedIn && !saved.ready}
          aria-pressed={following}
          className={cn(
            "flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50",
            following ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-inset ring-stone-200 hover:bg-stone-50"
          )}
        >
          {following ? <BellRing className="size-4" /> : <Bell className="size-4" />}
          {following ? "Following" : "Follow"}
        </button>
        <Link href={`/s/${shop.slug}`} className="flex h-10 items-center justify-center rounded-xl bg-brand-700 text-sm font-semibold text-white transition hover:bg-brand-800">
          Visit store
        </Link>
      </div>
    </article>
  );
}
