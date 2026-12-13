"use client";

import { useState } from "react";
import { Plus, ScanBarcode, X } from "lucide-react";
import type { ProductVariant, VariantOption } from "@/lib/types";
import { koboToNaira } from "@/lib/format";
import { Input, MoneyInput, Stepper, Toggle } from "@/components/ui/Field";
import BarcodeScanner from "@/components/seller/BarcodeScanner";
import { cn } from "@/components/ui/cn";

export interface VariantRow {
  id?: string;
  name: string;
  attributes: Record<string, string>;
  quantity: number;
  price: string;
  cost: string;
  barcode: string;
}

export interface VariantState {
  options: VariantOption[];
  rows: VariantRow[];
}

const MAX_OPTIONS = 3;
const MAX_VALUES = 30;
const MAX_VARIANTS = 100;
const SUGGESTED = ["Size", "Colour", "Style", "Material", "Length"];

// Every combination of option values, e.g. Size × Colour.
const combinations = (options: VariantOption[]) =>
  options.reduce<Record<string, string>[]>(
    (acc, opt) => acc.flatMap((combo) => opt.values.map((v) => ({ ...combo, [opt.name]: v }))),
    [{}]
  );

const rowName = (options: VariantOption[], attrs: Record<string, string>) => options.map((o) => attrs[o.name]).join(" / ");

// Rebuilds the variant rows for the current options, keeping what was typed (and saved ids) for rows that still exist.
// `pool` holds every row seen so far, including saved variants that are hidden, so re-adding a value brings its row back.
const rebuild = (options: VariantOption[], pool: VariantRow[]): VariantRow[] => {
  const usable = options.filter((o) => o.name.trim() && o.values.length);
  if (!usable.length) return [];
  const byName = new Map(pool.map((r) => [r.name.toLowerCase(), r]));
  return combinations(usable).map((attrs) => {
    const name = rowName(usable, attrs);
    const kept = byName.get(name.toLowerCase());
    return kept ? { ...kept, name, attributes: attrs } : { name, attributes: attrs, quantity: 0, price: "", cost: "", barcode: "" };
  });
};

export const variantStateFrom = (options: VariantOption[] | null, variants: ProductVariant[]): VariantState => ({
  options: options ?? [],
  rows: variants
    .filter((v) => v.isActive !== false)
    .map((v) => ({
      id: v.id,
      name: v.name,
      attributes: v.attributes ?? {},
      quantity: v.quantity,
      price: koboToNaira(v.priceKobo),
      cost: koboToNaira(v.costKobo ?? null),
      barcode: v.barcode ?? "",
    })),
});

export const variantCount = (options: VariantOption[]) => combinations(options.filter((o) => o.values.length)).length;

interface Props {
  value: VariantState;
  onChange: (value: VariantState) => void;
  /** Saved variants (including hidden ones) so their ids are reused. */
  saved?: ProductVariant[];
  showCost: boolean;
  /** Existing variants change stock through "New stock arrived", not here. */
  stockEditable: (row: VariantRow) => boolean;
}

export default function VariantEditor({ value, onChange, saved = [], showCost, stockEditable }: Props) {
  const [showBarcodes, setShowBarcodes] = useState(() => value.rows.some((r) => r.barcode));
  const [scanRow, setScanRow] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<string[]>(value.options.map(() => ""));
  const pool = [...value.rows, ...variantStateFrom(null, saved.map((v) => ({ ...v, isActive: true }))).rows];

  const setOptions = (options: VariantOption[]) => onChange({ options, rows: rebuild(options, pool) });

  const addValue = (i: number, raw: string) => {
    const parts = raw.split(",").map((v) => v.trim()).filter(Boolean);
    if (!parts.length) return;
    const opt = value.options[i];
    const values = [...opt.values];
    for (const p of parts) if (!values.some((v) => v.toLowerCase() === p.toLowerCase()) && values.length < MAX_VALUES) values.push(p.slice(0, 30));
    setOptions(value.options.map((o, j) => (j === i ? { ...o, values } : o)));
    setDrafts((d) => d.map((x, j) => (j === i ? "" : x)));
  };

  const removeValue = (i: number, v: string) =>
    setOptions(value.options.map((o, j) => (j === i ? { ...o, values: o.values.filter((x) => x !== v) } : o)));

  const renameOption = (i: number, name: string) => setOptions(value.options.map((o, j) => (j === i ? { ...o, name: name.slice(0, 30) } : o)));

  const removeOption = (i: number) => {
    setDrafts((d) => d.filter((_, j) => j !== i));
    setOptions(value.options.filter((_, j) => j !== i));
  };

  const addOption = () => {
    const used = new Set(value.options.map((o) => o.name.toLowerCase()));
    const name = SUGGESTED.find((s) => !used.has(s.toLowerCase())) ?? "";
    setDrafts((d) => [...d, ""]);
    onChange({ ...value, options: [...value.options, { name, values: [] }] });
  };

  const updateRow = (i: number, patch: Partial<VariantRow>) =>
    onChange({ ...value, rows: value.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const tooMany = value.rows.length > MAX_VARIANTS;

  return (
    <div className="space-y-4">
      {value.options.map((opt, i) => (
        <div key={i} className="rounded-2xl p-3 ring-1 ring-inset ring-stone-200">
          <div className="flex items-center gap-2">
            <input
              value={opt.name}
              onChange={(e) => renameOption(i, e.target.value)}
              placeholder="Option name, e.g. Size"
              className="min-w-0 flex-1 bg-transparent text-[15px] font-bold focus:outline-none"
              aria-label="Option name"
            />
            <button type="button" onClick={() => removeOption(i)} className="text-sm font-semibold text-stone-500 hover:text-red-700">
              Remove
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {opt.values.map((v) => (
              <span key={v} className="inline-flex items-center gap-1 rounded-full bg-stone-100 py-1 pl-3 pr-1 text-sm font-semibold">
                {v}
                <button type="button" onClick={() => removeValue(i, v)} className="flex size-5 items-center justify-center rounded-full hover:bg-stone-200" aria-label={`Remove ${v}`}>
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
            <input
              value={drafts[i] ?? ""}
              onChange={(e) => {
                const text = e.target.value;
                if (text.includes(",")) addValue(i, text);
                else setDrafts((d) => d.map((x, j) => (j === i ? text : x)));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addValue(i, drafts[i] ?? "");
                }
              }}
              onBlur={() => addValue(i, drafts[i] ?? "")}
              placeholder={opt.values.length ? "Add another" : "Type a value, press Enter (e.g. 41, 42)"}
              className="min-w-40 flex-1 rounded-full px-2 py-1 text-sm focus:outline-none"
            />
          </div>
        </div>
      ))}

      {value.options.length < MAX_OPTIONS && (
        <button type="button" onClick={addOption} className="flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-800">
          <Plus className="size-4" /> {value.options.length ? "Add another option" : "Add an option (size, colour…)"}
        </button>
      )}

      {tooMany && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">That makes {value.rows.length} variants. The limit is {MAX_VARIANTS}.</p>}

      {value.rows.length > 0 && !tooMany && (
        <div className="overflow-hidden rounded-2xl ring-1 ring-stone-200">
          <div className={cn("grid gap-2 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-500", showCost ? "grid-cols-[1fr_7rem_6.5rem_6.5rem]" : "grid-cols-[1fr_7rem_6.5rem]")}>
            <span>Variant</span>
            <span className="text-center">Stock</span>
            <span>Own price</span>
            {showCost && <span>Cost</span>}
          </div>
          <div className="divide-y divide-stone-100">
            {value.rows.map((row, i) => (
              <div key={row.name} className="px-3 py-2">
              <div className={cn("grid items-center gap-2", showCost ? "grid-cols-[1fr_7rem_6.5rem_6.5rem]" : "grid-cols-[1fr_7rem_6.5rem]")}>
                <span className="truncate text-sm font-semibold">{row.name}</span>
                <div className="flex justify-center">
                  {stockEditable(row) ? (
                    <Stepper size="sm" value={row.quantity} onChange={(q) => updateRow(i, { quantity: q })} />
                  ) : (
                    <span className="text-sm font-semibold tabular text-stone-600">{row.quantity}</span>
                  )}
                </div>
                <MoneyInput value={row.price} onChange={(e) => updateRow(i, { price: e.target.value })} placeholder="Same" compact />
                {showCost && <MoneyInput value={row.cost} onChange={(e) => updateRow(i, { cost: e.target.value })} placeholder="—" compact />}
              </div>
              {showBarcodes && (
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    value={row.barcode}
                    onChange={(e) => updateRow(i, { barcode: e.target.value })}
                    placeholder="Barcode"
                    aria-label={`Barcode for ${row.name}`}
                    className="h-9 rounded-xl py-1.5 text-sm"
                  />
                  <button type="button" onClick={() => setScanRow(i)} className="flex size-9 shrink-0 items-center justify-center rounded-xl text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50" aria-label={`Scan barcode for ${row.name}`}>
                    <ScanBarcode className="size-4.5" />
                  </button>
                </div>
              )}
              </div>
            ))}
          </div>
          <div className="border-t border-stone-100 px-3 py-2">
            <Toggle checked={showBarcodes} onChange={setShowBarcodes} label="Barcodes for each option" />
          </div>
          <p className="bg-stone-50 px-3 py-2 text-xs text-stone-500">
            Leave “Own price” empty to use the main price. Total in stock: {value.rows.reduce((n, r) => n + r.quantity, 0)}
          </p>
        </div>
      )}
      <BarcodeScanner
        open={scanRow != null}
        onClose={() => setScanRow(null)}
        onScan={(code) => {
          if (scanRow != null) updateRow(scanRow, { barcode: code });
          setScanRow(null);
        }}
      />
    </div>
  );
}
