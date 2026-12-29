"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import type { ShopCollection } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";

const MAX_PER_PRODUCT = 10;

// The shop's own categories a product is in: tap to put it in or take it out, or make a new one.
export default function CollectionPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { shop, shopPath } = useSeller();
  const list = useApi<{ collections: ShopCollection[] }>(shop && shopPath("/collections"));
  const collections = list.data?.collections ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = value.length >= MAX_PER_PRODUCT;

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : full ? value : [...value, id]);

  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { collection } = await api<{ collection: ShopCollection }>(shopPath("/collections"), { method: "POST", auth: true, body: { name: name.trim() } });
      if (!value.includes(collection.id) && !full) onChange([...value, collection.id]);
      setName("");
      setAdding(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-sm font-semibold text-stone-800">Your categories</span>
        {collections.length > 0 && (
          <Link href="/dashboard/products/categories" className="text-xs font-semibold text-brand-700 hover:underline">
            Rename or reorder
          </Link>
        )}
      </div>
      <ul className="flex flex-wrap gap-2">
        {collections.map((c) => {
          const on = value.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(c.id)}
                disabled={!on && full}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset transition disabled:opacity-40",
                  on ? "bg-brand-700 text-white ring-transparent" : "bg-white text-stone-700 ring-stone-200 hover:ring-stone-300"
                )}
              >
                {on && <Check className="size-3.5" />}
                {c.name}
              </button>
            </li>
          );
        })}
        {!adding && (
          <li>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-brand-800 border border-dashed border-brand-300 hover:bg-brand-50"
            >
              <Plus className="size-3.5" /> New category
            </button>
          </li>
        )}
      </ul>
      {adding && (
        <div className="mt-2 flex gap-2">
          <Input
            autoFocus
            value={name}
            maxLength={40}
            placeholder="e.g. Ankara, New arrivals"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Enter adds the category; it must not submit the product form.
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
              if (e.key === "Escape") setAdding(false);
            }}
          />
          <Button type="button" variant="secondary" loading={busy} onClick={add} disabled={!name.trim()}>
            Add
          </Button>
        </div>
      )}
      {error ? (
        <p className="mt-1.5 text-sm text-red-700">{error}</p>
      ) : (
        <p className="mt-1.5 text-sm text-stone-500">
          {collections.length ? "Buyers tap these on your store page to see just these products." : "Group your products your own way. Buyers tap these on your store page."}
        </p>
      )}
    </div>
  );
}
