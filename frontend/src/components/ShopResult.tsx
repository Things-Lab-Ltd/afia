import { BadgeCheck } from "lucide-react";
import { CategoryIcon } from "@/lib/categoryIcons";
import { formatDistance } from "@/lib/format";
import { isTemporarilyClosed } from "@/lib/hours";
import type { MapShop } from "@/lib/types";
import { Avatar } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import StallTag, { stallText } from "@/components/shopper/StallTag";

export default function ShopResult({ shop, onSelect, active }: { shop: MapShop; onSelect: (shop: MapShop) => void; active?: boolean }) {
  // The market address replaces the area in the grey line, so "Ogbete Main Market" isn't said twice.
  const stall = shop.building || shop.shopNumber ? stallText({ ...shop, area: null }) : null;
  return (
    <button
      type="button"
      onClick={() => onSelect(shop)}
      className={cn("flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-stone-50", active && "bg-brand-50")}
    >
      <Avatar name={shop.name} src={shop.logoUrl} className="size-12 text-lg" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate font-semibold">
          <span className="truncate">{shop.name}</span>
          {shop.status === "VERIFIED" && <BadgeCheck className="size-4 shrink-0 text-brand-600" aria-label="Verified" />}
        </p>
        <p className="flex items-center gap-1 truncate text-sm text-stone-500">
          <CategoryIcon slug={shop.categorySlug} className="size-3.5 shrink-0" />
          <span className="truncate">{[shop.categoryName, !stall && (shop.area || shop.landmark)].filter(Boolean).join(" · ") || "Shop"}</span>
        </p>
        {stall && (
          <StallTag size="sm" className="mt-1">
            {stall}
          </StallTag>
        )}
        {isTemporarilyClosed(shop.closedUntil) && <p className="text-xs font-semibold text-marigold-700">Closed for now</p>}
      </div>
      {shop.distanceM != null && <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-600 tabular">{formatDistance(shop.distanceM)}</span>}
    </button>
  );
}
