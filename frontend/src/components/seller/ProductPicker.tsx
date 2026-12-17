"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { api } from "@/lib/api";
import { cacheProducts, cachedProducts } from "@/lib/offline";
import { formatPrice } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Product, ProductVariant } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { ProductThumb, Skeleton } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/components/ui/cn";

const activeVariants = (p: Product) => p.variants.filter((v) => v.isActive !== false);

// Tap products (and their sizes/colours) to add them. Used for sales and for stock bought in.
// In a sheet by default; `inline` puts the same grid on the page (the till on desktop).
export default function ProductPicker({
  open,
  onClose,
  lines,
  onPick,
  title = "Add products",
  inline,
}: {
  inline?: boolean;
  open: boolean;
  onClose: () => void;
  // What's already chosen, keyed "productId" or "productId:variantId", for the count badges.
  lines: { key: string; productId?: string; quantity: number }[];
  onPick: (p: Product, v?: ProductVariant) => void;
  title?: string;
}) {
  const { shop, shopPath } = useSeller();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [query, setQuery] = useState("");
  // Product whose sizes/colours are being chosen.
  const [choosing, setChoosing] = useState<Product | null>(null);

  useEffect(() => {
    if ((!open && !inline) || products) return;
    api<{ products: Product[] }>(shopPath("/products"), { auth: true })
      .then((d) => {
        if (shop) cacheProducts(shop.id, d.products);
        setProducts(d.products.filter((p) => p.isActive));
      })
      // Offline: the last list this phone saw.
      .catch(() => setProducts((shop && cachedProducts(shop.id)?.filter((p) => p.isActive)) || []));
  }, [open, inline, products, shopPath, shop]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products ?? []).filter((p) => !q || p.name.toLowerCase().includes(q));
  }, [products, query]);
  const inCart = (id: string) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0);
  const variantInCart = (key: string) => lines.find((l) => l.key === key)?.quantity ?? 0;

  const variantsBody = choosing && (
    <>
    <p className="mb-3 text-sm text-stone-500">Tap to add. Tap again for more.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {activeVariants(choosing).map((v) => {
        const count = variantInCart(`${choosing.id}:${v.id}`);
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => onPick(choosing, v)}
            className={cn(
              "relative rounded-2xl p-3 text-left ring-1 transition active:scale-[0.98]",
              count ? "bg-brand-50 ring-2 ring-brand-500" : "bg-white ring-stone-200 hover:ring-stone-300"
            )}
          >
            {count > 0 && (
              <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white">{count}</span>
            )}
            <p className="pr-6 font-semibold">{v.name}</p>
            <p className="text-sm font-bold tabular">{formatPrice(v.priceKobo ?? choosing.priceKobo, choosing.priceMode)}</p>
            <p className={cn("text-xs", v.quantity === 0 ? "text-red-600" : "text-stone-500")}>{v.quantity === 0 ? "Sold out" : `${v.quantity} in stock`}</p>
          </button>
        );
      })}
    </div>
    </>
  );
  const gridBody = (
    <>
    <div className="relative mb-3">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-stone-400" />
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className="pl-10" autoFocus={!inline} />
    </div>
    {!products ? (
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-44" />
        ))}
      </div>
    ) : shown.length === 0 ? (
      <p className="py-8 text-center text-sm text-stone-500">No products found.</p>
    ) : (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {shown.map((p) => {
          const count = inCart(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => (activeVariants(p).length ? setChoosing(p) : onPick(p))}
              className={cn("relative overflow-hidden rounded-2xl bg-white text-left ring-1 transition active:scale-[0.98]", count ? "ring-2 ring-brand-500" : "ring-stone-200 hover:ring-stone-300")}
            >
              <ProductThumb src={p.images[0]?.url} name={p.name} className="aspect-square w-full" />
              {count > 0 && (
                <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-white shadow">{count}</span>
              )}
              <div className="p-2.5">
                <p className="truncate text-sm font-semibold">{p.name}</p>
                <p className="text-sm font-bold tabular">{formatPrice(p.priceKobo, p.priceMode)}</p>
                <p className={cn("text-xs", p.quantity === 0 ? "text-red-600" : "text-stone-500")}>
                  {p.quantity === 0 ? "Sold out" : `${p.quantity} in stock`}
                  {activeVariants(p).length > 0 && ` · ${activeVariants(p).length} options`}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    )}
    </>
  );

  if (inline) {
    return choosing ? (
      <div>
        <button type="button" onClick={() => setChoosing(null)} className="mb-3 flex items-center gap-2 text-sm font-semibold text-brand-700">
          <ArrowLeft className="size-4" /> {choosing.name}
        </button>
        {variantsBody}
      </div>
    ) : (
      <div>{gridBody}</div>
    );
  }

  if (choosing) {
    return (
      <Sheet
        open={open}
        onClose={() => {
          setChoosing(null);
          onClose();
        }}
        title={choosing.name}
        className="sm:max-w-lg"
        footer={
          <Button className="w-full" size="lg" onClick={() => setChoosing(null)}>
            Done
          </Button>
        }
      >
        {variantsBody}
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} className="sm:max-w-lg" footer={<Button className="w-full" size="lg" onClick={onClose}>Done</Button>}>
      {gridBody}
    </Sheet>
  );
}
