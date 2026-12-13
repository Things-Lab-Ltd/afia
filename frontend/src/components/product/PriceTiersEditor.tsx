"use client";

import { Plus, Trash2 } from "lucide-react";
import { MoneyInput } from "@/components/ui/Field";

export interface TierRow {
  minQty: string;
  price: string;
}

const MAX_TIERS = 5;

// Bulk prices: "6 or more: ₦4,000 each". Sorting and checks happen on save (and again on the server).
export default function PriceTiersEditor({ value, onChange }: { value: TierRow[]; onChange: (rows: TierRow[]) => void }) {
  const update = (i: number, patch: Partial<TierRow>) => onChange(value.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-2">
      {value.map((row, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="flex w-28 shrink-0 items-center rounded-2xl bg-white ring-1 ring-inset ring-stone-200 focus-within:ring-2 focus-within:ring-brand-500">
            <input
              type="number"
              inputMode="numeric"
              min={2}
              value={row.minQty}
              onChange={(e) => update(i, { minQty: e.target.value })}
              className="w-full rounded-2xl bg-transparent py-3 pl-3 text-[15px] font-semibold tabular focus:outline-none"
              placeholder="6"
              aria-label="From quantity"
            />
            <span className="pr-3 text-sm text-stone-500">+</span>
          </div>
          <MoneyInput wrapperClassName="min-w-0 flex-1" value={row.price} onChange={(e) => update(i, { price: e.target.value })} placeholder="Price each" aria-label="Price each" />
          <button
            type="button"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 hover:text-red-700"
            aria-label="Remove bulk price"
          >
            <Trash2 className="size-4.5" />
          </button>
        </div>
      ))}
      {value.length < MAX_TIERS && (
        <button
          type="button"
          onClick={() => onChange([...value, { minQty: "", price: "" }])}
          className="flex items-center gap-1.5 rounded-full px-1 py-1.5 text-sm font-semibold text-brand-700 hover:text-brand-800"
        >
          <Plus className="size-4" /> Add a bulk price
        </button>
      )}
    </div>
  );
}
