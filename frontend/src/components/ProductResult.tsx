import { stateLabel } from "@/lib/states";
import Link from "next/link";
import { BadgeCheck, MapPin } from "lucide-react";
import { formatDistance, formatPrice } from "@/lib/format";
import type { SearchProduct } from "@/lib/types";
import { ProductThumb } from "@/components/ui/Display";

export default function ProductResult({ product }: { product: SearchProduct }) {
  return (
    <Link href={`/p/${product.id}`} className="flex gap-3 rounded-2xl p-2.5 transition hover:bg-stone-50">
      <ProductThumb src={product.imageUrl} name={product.name} className="size-20 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{product.name}</p>
        <p className={`font-display text-lg font-semibold tabular ${product.priceMode === "CALL_FOR_PRICE" ? "text-stone-500" : ""}`}>
          {formatPrice(product.priceKobo, product.priceMode)}
        </p>
        <p className="flex items-center gap-1 truncate text-sm text-stone-600">
          <span className="truncate">{product.shopName}</span>
          {product.shopStatus === "VERIFIED" && <BadgeCheck className="size-3.5 shrink-0 text-brand-600" />}
        </p>
        <p className="flex items-center gap-2 text-xs font-semibold text-stone-500">
          {(product.distanceM != null || product.area) && (
            <span className="flex min-w-0 items-center gap-0.5">
              <MapPin className="size-3 shrink-0" />
              <span className="truncate">{product.distanceM != null ? formatDistance(product.distanceM) : [product.area, stateLabel(product.state)].filter(Boolean).join(", ")}</span>
            </span>
          )}
          {product.quantity === 0 && <span className="text-marigold-700">Out of stock</span>}
        </p>
      </div>
    </Link>
  );
}
