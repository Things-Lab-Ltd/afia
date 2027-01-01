"use client";

import { useMemo, useState } from "react";
import { Check, Loader2, Search, Shuffle } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { useApi } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import type { DailyPost, Product } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ProductThumb, Skeleton } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/components/ui/cn";

const SHOWN = 60;
const daysAgo = (day: string) => Math.round((Date.parse(new Date(Date.now() + 3_600_000).toISOString().slice(0, 10)) - Date.parse(day)) / 86_400_000);
const postedLabel = (day: string) => {
  const n = daysAgo(day);
  return n <= 0 ? "Posted today" : n === 1 ? "Posted yesterday" : `Posted ${n} days ago`;
};

// Choose what to post: tap a product, or let Afia pick. onPick(null) means "pick for me".
export default function ProductPicker({ open, onClose, onPick, current, busy }: { open: boolean; onClose: () => void; onPick: (productId: string | null) => void; current?: string | null; busy: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title="Choose a product" className="sm:max-w-xl">
      <Choices onPick={onPick} current={current} busy={busy} />
    </Sheet>
  );
}

function Choices({ onPick, current, busy }: { onPick: (productId: string | null) => void; current?: string | null; busy: boolean }) {
  const { shopPath } = useSeller();
  const { data, error } = useApi<{ products: Product[] }>(shopPath("/products"));
  const posts = useApi<{ posts: DailyPost[] }>(shopPath("/posts"), { quiet: true }).data?.posts;
  const [q, setQ] = useState("");
  const [tapped, setTapped] = useState<string | null>(null);

  // Newest first, so the first one seen is the last time a product was posted.
  const lastPosted = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of posts ?? []) if (p.product && !m.has(p.product.id)) m.set(p.product.id, p.day);
    return m;
  }, [posts]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (data?.products ?? [])
      .filter((p) => p.isActive && words.every((w) => p.name.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.quantity > 0) - Number(a.quantity > 0));
  }, [data, q]);

  const pick = (id: string | null) => {
    setTapped(id ?? "any");
    onPick(id);
  };

  if (!data) return error ? <p className="py-6 text-sm text-red-700">Couldn&apos;t load your products. Close this and try again.</p> : <Skeleton className="h-80" />;
  if (!data.products.some((p) => p.isActive)) {
    return (
      <div className="space-y-3 py-4 text-center">
        <p className="text-sm text-stone-600">You have no products on sale yet. Add one, or post about your shop.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink href="/dashboard/products/new">Add a product</ButtonLink>
          <Button variant="secondary" loading={busy} onClick={() => pick(null)}>Post about my shop</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-stone-500" aria-hidden />
        <Input type="search" aria-label="Search your products" placeholder="Search your products" value={q} onChange={(e) => setQ(e.target.value)} className="!pl-11" />
      </div>
      <Button variant="soft" className="w-full" icon={<Shuffle className="size-4" />} loading={busy && tapped === "any"} disabled={busy} onClick={() => pick(null)}>
        Pick one for me
      </Button>
      {!found.length && <p className="py-6 text-center text-sm text-stone-600">Nothing matches &ldquo;{q}&rdquo;.</p>}
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4">
        {found.slice(0, SHOWN).map((p) => {
          const on = p.id === current;
          const last = lastPosted.get(p.id);
          return (
            <button key={p.id} type="button" disabled={busy || p.quantity <= 0} onClick={() => pick(p.id)} aria-pressed={on} className="group flex min-w-0 flex-col items-stretch justify-start text-left text-xs text-stone-600 disabled:opacity-60">
              <span className="relative mb-1.5 block">
                <ProductThumb src={p.images[0]?.url} name={p.name} className={cn("aspect-square rounded-2xl ring-offset-2 transition group-hover:opacity-90", on && "ring-2 ring-brand-700")} />
                {(on || (busy && tapped === p.id)) && (
                  <span className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full bg-brand-700 text-white">
                    {busy && tapped === p.id ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                  </span>
                )}
              </span>
              <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-ink">{p.name}</span>
              <span className="block tabular">{p.quantity > 0 ? formatPrice(p.priceKobo, p.priceMode) : "Sold out"}</span>
              {last && <span className="block">{postedLabel(last)}</span>}
            </button>
          );
        })}
      </div>
      {found.length > SHOWN && <p className="text-center text-sm text-stone-600">Showing {SHOWN} of {found.length}. Search to find the rest.</p>}
    </div>
  );
}
