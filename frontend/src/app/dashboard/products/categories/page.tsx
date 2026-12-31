"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { ShopCollection } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Row = { key: string; id?: string; name: string; count: number };
let nextKey = 0;
const toRows = (list: ShopCollection[]): Row[] => list.map((c) => ({ key: c.id, id: c.id, name: c.name, count: c.productCount }));

// The shop's own product categories: rename, reorder, add, remove. The order here is the order of the
// buttons on the store page.
export default function CategoriesPage() {
  const { shop, shopPath, can } = useSeller();
  const toast = useToast();
  const editable = can("product.edit");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!shop) return;
    api<{ collections: ShopCollection[] }>(shopPath("/collections"), { auth: true })
      .then((d) => setRows(toRows(d.collections)))
      .catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath]);

  if (!shop) return null;
  const header = <PageHeader title="Your categories" subtitle="Buttons buyers tap on your store page, in this order" back="/dashboard/products" />;
  if (error && !rows) return header;
  if (!rows) {
    return (
      <div className="space-y-4">
        {header}
        <Skeleton className="h-48" />
      </div>
    );
  }

  const update = (key: string, name: string) => setRows(rows.map((r) => (r.key === key ? { ...r, name } : r)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const list = [...rows];
    [list[i], list[j]] = [list[j], list[i]];
    setRows(list);
  };
  const remove = (r: Row) => {
    if (r.count && !window.confirm(`Remove "${r.name}"? Its ${r.count === 1 ? "product stays" : `${r.count} products stay`} in your shop, just not in this category.`)) return;
    setRows(rows.filter((x) => x.key !== r.key));
  };

  const save = async () => {
    setError(null);
    const list = rows.filter((r) => r.name.trim()).map((r) => ({ ...(r.id && { id: r.id }), name: r.name.trim() }));
    setBusy(true);
    try {
      const d = await api<{ collections: ShopCollection[] }>(shopPath("/collections"), { method: "PUT", auth: true, body: { collections: list } });
      setRows(toRows(d.collections));
      toast("Saved");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl pb-24 xl:max-w-none">
      {header}
      {/* Big screens: the list on the left, how the buttons look on the store beside it. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
      <div className="min-w-0 space-y-4">
      <Card className="space-y-3 p-4">
        {rows.length === 0 ? (
          <p className="text-sm text-stone-500">
            No categories yet. Add some here, or while adding a product. Until then your store page shows buttons from Afia&apos;s categories.
          </p>
        ) : (
          <p className="text-sm text-stone-500">Only categories with products in them show on your store page.</p>
        )}
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-2">
              <div className="flex flex-col">
                <button type="button" onClick={() => move(i, -1)} disabled={!editable || i === 0} className="p-0.5 text-stone-500 disabled:opacity-30" aria-label={`Move ${r.name} up`}>
                  <ArrowUp className="size-4" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={!editable || i === rows.length - 1} className="p-0.5 text-stone-500 disabled:opacity-30" aria-label={`Move ${r.name} down`}>
                  <ArrowDown className="size-4" />
                </button>
              </div>
              <Input className="flex-1" value={r.name} maxLength={40} disabled={!editable} placeholder="e.g. New arrivals" onChange={(e) => update(r.key, e.target.value)} />
              <span className="w-20 shrink-0 text-right text-sm text-stone-500 tabular">{r.id ? (r.count === 1 ? "1 product" : `${r.count} products`) : "New"}</span>
              {editable && (
                <button type="button" onClick={() => remove(r)} className="p-2 text-stone-400 hover:text-red-600" aria-label={`Remove ${r.name || "category"}`}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {editable && rows.length < 50 && (
          <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setRows([...rows, { key: `n${nextKey++}`, name: "", count: 0 }])}>
            Add category
          </Button>
        )}
      </Card>
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {editable ? (
        <Button className="w-full sm:w-auto sm:min-w-48" size="lg" loading={busy} onClick={save}>
          Save
        </Button>
      ) : (
        <p className="text-sm text-stone-500">Only people who can edit products can change these.</p>
      )}
      </div>
      <Card className="hidden space-y-3 p-4 xl:sticky xl:top-6 xl:block">
        <h2 className="font-bold">On your store page</h2>
        <p className="text-sm text-stone-500">Buyers tap these buttons to see the products in each one, in this order.</p>
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-ink px-3 py-1.5 text-sm font-semibold text-white">All</span>
          {rows.filter((r) => r.name.trim()).map((r) => (
            <span key={r.key} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-stone-200", r.id && r.count === 0 ? "text-stone-400" : "text-stone-700")}>
              {r.name.trim()}
            </span>
          ))}
        </div>
        {rows.some((r) => r.id && r.count === 0) && <p className="text-xs text-stone-500">Greyed out: no products yet, so buyers don&apos;t see it.</p>}
      </Card>
      </div>
    </div>
  );
}
