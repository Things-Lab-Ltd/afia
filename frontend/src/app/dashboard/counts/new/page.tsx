"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { Product, StockCount } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Textarea, ToggleRow } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Row = { key: string; productId: string; variantId?: string; name: string; image?: string; expected: number };

export default function NewCountPage() {
  const router = useRouter();
  const toast = useToast();
  const { shop, can, shopPath } = useSeller();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [query, setQuery] = useState("");
  // Typed counts by row key. Only rows with a number are sent.
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [applyNow, setApplyNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const owner = can("stock.adjust");

  useEffect(() => {
    if (!shop) return;
    api<{ products: Product[] }>(shopPath("/products"), { auth: true })
      .then((d) => setProducts(d.products))
      .catch(() => setProducts([]));
  }, [shop, shopPath]);

  // One row per product, or per option for products with sizes/colours.
  const rows = useMemo<Row[]>(
    () =>
      (products ?? []).flatMap((p) => {
        const variants = p.variants.filter((v) => v.isActive !== false);
        const image = p.images[0]?.url;
        return variants.length
          ? variants.map((v) => ({ key: `${p.id}:${v.id}`, productId: p.id, variantId: v.id, name: `${p.name} — ${v.name}`, image, expected: v.quantity }))
          : [{ key: p.id, productId: p.id, name: p.name, image, expected: p.quantity }];
      }),
    [products]
  );
  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => !q || r.name.toLowerCase().includes(q));
  const entered = rows.filter((r) => counts[r.key]?.trim() !== undefined && counts[r.key].trim() !== "" && Number.isInteger(Number(counts[r.key])) && Number(counts[r.key]) >= 0);

  if (!shop) return null;
  if (!can("stock.count")) return <NoAccess what="stock counts" />;

  const submit = async () => {
    setBusy(true);
    try {
      const { count } = await api<{ count: StockCount }>(shopPath("/stock-counts"), {
        method: "POST",
        auth: true,
        body: {
          lines: entered.map((r) => ({ productId: r.productId, variantId: r.variantId, countedQty: Number(counts[r.key]) })),
          note: note.trim() || undefined,
          apply: owner && applyNow,
        },
      });
      toast(owner && applyNow ? "Stock updated from your count" : "Count sent to the owner");
      router.replace(`/dashboard/counts/${count.id}`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl pb-40 sm:pb-8 xl:max-w-none">
      <PageHeader title="New stock count" subtitle="Count only what you want to check. Leave the rest empty." back="/dashboard/counts" />
      {/* Big screens: the products on the left, the note and the submit button beside them. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <div className="min-w-0">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-stone-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a product"
          className="h-12 w-full rounded-2xl bg-white pl-12 pr-4 ring-1 ring-stone-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>
      {products === null ? (
        <Skeleton className="h-64" />
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {visible.map((r) => {
            const value = counts[r.key] ?? "";
            const typed = value.trim() !== "" && Number.isFinite(Number(value));
            const diff = typed ? Number(value) - r.expected : 0;
            return (
              <div key={r.key} className="flex items-center gap-3 p-3">
                <ProductThumb src={r.image} name={r.name} className="size-11 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.name}</p>
                  {owner && (
                    <p className={cn("text-xs tabular", !typed ? "text-stone-500" : diff === 0 ? "text-brand-700" : "font-semibold text-red-700")}>
                      Afia says {r.expected}
                      {typed && diff !== 0 && ` · ${diff > 0 ? "+" : ""}${diff}`}
                    </p>
                  )}
                </div>
                <input
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={value}
                  onChange={(e) => setCounts((c) => ({ ...c, [r.key]: e.target.value.replace(/[^0-9]/g, "") }))}
                  placeholder="–"
                  aria-label={`Counted ${r.name}`}
                  className="h-11 w-20 rounded-xl bg-stone-50 text-center font-semibold tabular ring-1 ring-stone-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            );
          })}
          {visible.length === 0 && <p className="p-4 text-sm text-stone-500">No products match.</p>}
        </Card>
      )}
      </div>
      <div className="min-w-0 xl:sticky xl:top-6">
      <Field label="Note" htmlFor="count-note" optional className="mt-4 xl:mt-0">
        <Textarea id="count-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Back store only" />
      </Field>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-lg sm:static sm:mt-5 sm:border-0 sm:bg-transparent lg:left-72">
        <div className="mx-auto max-w-2xl space-y-3 p-3 sm:p-0">
          {owner && <ToggleRow checked={applyNow} onChange={setApplyNow} label="Update stock to match my count" />}
          <Button className="w-full" size="lg" loading={busy} disabled={!entered.length} onClick={submit}>
            {entered.length ? `Submit count · ${entered.length} item${entered.length === 1 ? "" : "s"}` : "Enter at least one count"}
          </Button>
        </div>
      </div>
      </div>
      </div>
    </div>
  );
}
