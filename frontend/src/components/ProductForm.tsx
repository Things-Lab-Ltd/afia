"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, ScanBarcode, Sparkles, X } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { koboToNaira, money, nairaToKobo } from "@/lib/format";
import { compressImage } from "@/lib/images";
import type { PriceMode, PriceTier, Product, VariantOption } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, Input, MoneyInput, Segmented, Stepper, Textarea, Toggle } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";
import CategorySelect from "./CategorySelect";
import CollectionPicker from "./seller/CollectionPicker";
import PriceTiersEditor, { type TierRow } from "./product/PriceTiersEditor";
import VariantEditor, { variantStateFrom, type VariantState } from "./product/VariantEditor";
import BarcodeScanner from "./seller/BarcodeScanner";
import { useToast } from "./ui/Toast";

const MAX_PHOTOS = 5;

export interface VariantPayload {
  id?: string;
  name: string;
  attributes: Record<string, string>;
  priceKobo: number | null;
  costKobo?: number | null;
  barcode?: string | null;
  quantity?: number;
  isActive: boolean;
}

export interface ProductPayload {
  name: string;
  categoryId: string | null;
  collectionIds: string[];
  description: string;
  priceMode: PriceMode;
  priceKobo: number | null;
  costKobo?: number | null;
  minPriceKobo?: number | null;
  barcode?: string | null;
  priceTiers: PriceTier[] | null;
  quantity?: number;
  isActive: boolean;
  negotiable: boolean;
  variantOptions?: VariantOption[] | null;
  variants?: VariantPayload[];
}

const optionalKobo = (text: string) => (text.trim() ? nairaToKobo(text) : null);

interface Props {
  initial?: Product;
  submitLabel: string;
  // newPhotos are already compressed.
  onSubmit: (payload: ProductPayload, newPhotos: Blob[]) => Promise<void>;
  onRemovePhoto?: (imageId: string) => Promise<void>;
  // Rendered where the quantity field would be, for existing products (stock changes go through adjustments).
  stockSlot?: React.ReactNode;
  /** Owners and managers see and set cost prices; sales staff never do. */
  showCost: boolean;
  /** New products: reads the cover photo and suggests the details (AI). Left out when it's off. */
  readPhoto?: (photo: Blob) => Promise<PhotoSuggestion>;
}

export interface PhotoSuggestion {
  name: string;
  description: string;
  brand: string | null;
  categoryId: string | null;
  variantHints: string[];
}

export default function ProductForm({ initial, submitLabel, onSubmit, onRemovePhoto, stockSlot, showCost, readPhoto }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [collectionIds, setCollectionIds] = useState<string[]>(initial?.collections?.map((c) => c.id) ?? []);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [priceMode, setPriceMode] = useState<PriceMode>(initial?.priceMode ?? "SHOWN");
  const [price, setPrice] = useState(koboToNaira(initial?.priceKobo ?? null));
  const [quantity, setQuantity] = useState(1);
  const [cost, setCost] = useState(koboToNaira(initial?.costKobo ?? null));
  const [minPrice, setMinPrice] = useState(koboToNaira(initial?.minPriceKobo ?? null));
  const [barcode, setBarcode] = useState(initial?.barcode ?? "");
  const [scanning, setScanning] = useState(false);
  const [tiers, setTiers] = useState<TierRow[]>(
    (initial?.priceTiers ?? []).map((t) => ({ minQty: String(t.minQty), price: koboToNaira(t.priceKobo) }))
  );
  const savedVariants = initial?.variants ?? [];
  const hadVariants = savedVariants.some((v) => v.isActive !== false);
  const [hasVariants, setHasVariants] = useState(hadVariants);
  const [variants, setVariants] = useState<VariantState>(() => variantStateFrom(initial?.variantOptions ?? null, savedVariants));
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [negotiable, setNegotiable] = useState(initial?.negotiable ?? false);
  const [photos, setPhotos] = useState<{ blob: Blob; preview: string }[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The message sits at the end of a long form, below the Save bar on phones: bring it into view.
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  const toast = useToast();
  const [reading, setReading] = useState(false);
  const [hints, setHints] = useState<string[]>([]);

  // Fills what's empty (never overwrites what the seller typed). The price is always theirs.
  const fillFromPhoto = async () => {
    if (!readPhoto || !photos[0]) return;
    setReading(true);
    setError(null);
    try {
      const s = await readPhoto(photos[0].blob);
      if (!name.trim()) setName(s.name);
      if (!description.trim()) setDescription(s.description);
      if (!categoryId && s.categoryId) setCategoryId(s.categoryId);
      setHints([s.brand ? `Brand: ${s.brand}` : "", ...s.variantHints].filter(Boolean));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setReading(false);
    }
  };

  const existing = initial?.images ?? [];
  const room = MAX_PHOTOS - existing.length - photos.length;

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setCompressing(true);
    try {
      const compressed = await Promise.all(Array.from(files).slice(0, room).map(compressImage));
      setPhotos((p) => [...p, ...compressed.map((blob) => ({ blob, preview: URL.createObjectURL(blob) }))]);
    } catch {
      setError("Couldn't read one of those photos. Try another.");
    } finally {
      setCompressing(false);
    }
  };

  // Bulk prices, checked here so the seller gets a clear message before saving.
  const buildTiers = (priceKobo: number | null): PriceTier[] | null | string => {
    if (priceMode !== "SHOWN") return null;
    const filled = tiers.filter((t) => t.minQty.trim() || t.price.trim());
    const out: PriceTier[] = [];
    for (const t of filled) {
      const minQty = Number(t.minQty);
      const tierKobo = nairaToKobo(t.price);
      if (!Number.isInteger(minQty) || minQty < 2) return "Bulk prices start from 2 items.";
      if (!tierKobo || tierKobo <= 0) return "Enter a price for each bulk quantity.";
      if (priceKobo != null && tierKobo >= priceKobo) return "Bulk prices must be lower than the normal price.";
      out.push({ minQty, priceKobo: tierKobo });
    }
    out.sort((a, b) => a.minQty - b.minQty);
    if (new Set(out.map((t) => t.minQty)).size !== out.length) return "Each bulk price needs a different quantity.";
    if (out.some((t, i) => i > 0 && t.priceKobo >= out[i - 1].priceKobo)) return "Buying more should cost less per item.";
    return out.length ? out : null;
  };

  const buildVariants = (): Pick<ProductPayload, "variantOptions" | "variants"> | string => {
    if (!hasVariants) return hadVariants ? { variantOptions: null, variants: [] } : {};
    const options = variants.options
      .map((o) => ({ name: o.name.trim(), values: o.values }))
      .filter((o) => o.name && o.values.length);
    if (!variants.rows.length) return "Add at least one option value, e.g. a size or colour.";
    if (variants.rows.length > 100) return "Up to 100 variants per product.";
    return {
      variantOptions: options,
      variants: variants.rows.map((r) => ({
        ...(r.id && { id: r.id }),
        name: r.name,
        attributes: r.attributes,
        priceKobo: optionalKobo(r.price),
        ...(showCost && { costKobo: optionalKobo(r.cost) }),
        barcode: r.barcode.trim() || null,
        ...(!r.id && { quantity: r.quantity }),
        isActive: true,
      })),
    };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceKobo = priceMode === "SHOWN" ? nairaToKobo(price) : null;
    if (priceMode === "SHOWN" && (!priceKobo || priceKobo <= 0)) return setError('Enter a price, or choose "Call for price".');
    const priceTiers = buildTiers(priceKobo);
    if (typeof priceTiers === "string") return setError(priceTiers);
    const variantFields = buildVariants();
    if (typeof variantFields === "string") return setError(variantFields);
    if (hadVariants && !hasVariants && !window.confirm("Remove all sizes/colours from this product? Their stock is added together.")) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(
        {
          name,
          categoryId: categoryId || null,
          collectionIds,
          description,
          priceMode,
          priceKobo,
          priceTiers,
          isActive,
          negotiable,
          ...(showCost && { costKobo: optionalKobo(cost), minPriceKobo: optionalKobo(minPrice) }),
          // With options, each option carries its own barcode.
          barcode: hasVariants ? null : barcode.trim() || null,
          ...variantFields,
          ...(!initial && !hasVariants && { quantity }),
        },
        photos.map((p) => p.blob)
      );
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast(message, "error");
      setBusy(false);
    }
  };

  const tiles = [
    ...existing.map((img) => ({ key: img.id, src: img.url, remove: onRemovePhoto && (() => {
      setRemoving(img.id);
      onRemovePhoto(img.id).catch((err) => {
        setError(errorMessage(err));
        toast(errorMessage(err), "error");
      }).finally(() => setRemoving(null));
    }) })),
    ...photos.map((p, i) => ({ key: p.preview, src: p.preview, remove: () => setPhotos((list) => list.filter((_, j) => j !== i)) })),
  ];

  return (
    // Phones and laptops: one column. Big screens: photos and details on the left, price and stock on the right.
    <form onSubmit={submit} className="grid gap-5 pb-24 sm:pb-0 xl:grid-cols-2 xl:items-start">
      <div className="min-w-0 space-y-5">
      <Card className="p-4 sm:p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-bold">Photos</h2>
          <span className="text-sm text-stone-500 tabular">
            {tiles.length}/{MAX_PHOTOS}
          </span>
        </div>
        {tiles.length === 0 ? (
          <label className={cn("flex aspect-[16/10] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-stone-200 bg-stone-50 text-center transition hover:border-brand-400 hover:bg-brand-50/40", initial && "border-marigold-300 bg-marigold-50/60")}>
            {compressing ? <Loader2 className="size-8 animate-spin text-brand-600" /> : <Camera className="size-9 text-brand-600" />}
            <span>
              <span className="block font-semibold">Take or choose photos</span>
              {/* Photos are optional: a product saves without one, and the reminder stays until it has one. */}
              <span className={cn("text-sm", initial ? "font-semibold text-marigold-700" : "text-stone-500")}>
                {initial ? "No photo yet. Buyers skip listings without one." : "Optional. You can add them later; listings with photos get far more visits."}
              </span>
            </span>
            <input type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
          </label>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {tiles.map((t, i) => (
              <div key={t.key} className={cn("relative aspect-square overflow-hidden rounded-2xl bg-stone-100", i === 0 && "col-span-2 row-span-2 sm:col-span-2")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={t.src} alt="" className={cn("size-full object-cover", removing === t.key && "opacity-40")} />
                {i === 0 && <span className="absolute bottom-2 left-2 rounded-full bg-ink/75 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">Cover</span>}
                {t.remove && (
                  <button
                    type="button"
                    onClick={t.remove}
                    className="absolute right-1.5 top-1.5 flex size-7 items-center justify-center rounded-full bg-ink/70 text-white backdrop-blur hover:bg-ink"
                    aria-label="Remove photo"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
            ))}
            {room > 0 && (
              <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-stone-200 text-stone-500 transition hover:border-brand-400 hover:text-brand-700">
                {compressing ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
                <span className="text-xs font-semibold">Add</span>
                <input type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
              </label>
            )}
          </div>
        )}
        {readPhoto && photos.length > 0 && (
          <div className="mt-3 space-y-2">
            <Button type="button" variant="secondary" className="w-full" loading={reading} icon={<Sparkles className="size-4" />} onClick={fillFromPhoto}>
              Fill in details from the photo
            </Button>
            {hints.length > 0 && <p className="text-sm text-stone-500">Seen on the photo: {hints.join(" · ")}. Check the details and add your price.</p>}
          </div>
        )}
      </Card>

      <Card className="space-y-4 p-4 sm:p-5">
        <Field label="Product name" htmlFor="name">
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} placeholder="e.g. Executive office chair" />
        </Field>
        <Field label="Category" htmlFor="categoryId" hint="Afia's list. Helps buyers find this product when they search Afia.">
          <CategorySelect id="categoryId" value={categoryId} onChange={setCategoryId} />
        </Field>
        <CollectionPicker value={collectionIds} onChange={setCollectionIds} />
        <Field label="Description" htmlFor="description" optional>
          <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} placeholder="Colour, size, brand, condition…" />
        </Field>
      </Card>
      </div>

      <div className="min-w-0 space-y-5">
      <Card className="space-y-4 p-4 sm:p-5">
        <h2 className="font-bold">Price</h2>
        <Segmented
          value={priceMode}
          onChange={setPriceMode}
          options={[
            { value: "SHOWN", label: "Show price" },
            { value: "CALL_FOR_PRICE", label: "Call for price" },
          ]}
        />
        {priceMode === "SHOWN" ? (
          <Field label="Price" htmlFor="price">
            <MoneyInput id="price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="45,000" className="text-lg font-semibold" />
          </Field>
        ) : (
          <p className="rounded-2xl bg-stone-50 p-3 text-sm text-stone-600">Buyers will see &quot;Call for price&quot; and a button to call or WhatsApp you.</p>
        )}
        {showCost && (
          <Field label="Cost price" htmlFor="cost" optional hint={marginHint(price, cost, priceMode) ?? "What you paid per item. Only you and managers see this; it powers your profit report."}>
            <MoneyInput id="cost" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="30,000" />
          </Field>
        )}
        {showCost && (
          <Field
            label="Lowest price staff can sell at"
            htmlFor="min-price"
            optional
            hint="Staff need your approval to sell below this. They never see the number."
          >
            <MoneyInput id="min-price" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="40,000" />
          </Field>
        )}
        {priceMode === "SHOWN" && (
          <div className="rounded-2xl bg-stone-50 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Bulk prices</p>
                <p className="text-sm text-stone-500">Cheaper per item when someone buys more.</p>
              </div>
              <Toggle checked={tiers.length > 0} onChange={(on) => setTiers(on ? [{ minQty: "", price: "" }] : [])} label="Bulk prices" />
            </div>
            {tiers.length > 0 && (
              <div className="mt-3">
                <PriceTiersEditor value={tiers} onChange={setTiers} />
                <p className="mt-2 text-xs text-stone-500">Mixed sizes and colours of this product count together.</p>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-bold">Sizes, colours and styles</h2>
            <p className="text-sm text-stone-500">Track stock for each one, e.g. size 42 in black.</p>
          </div>
          <Toggle checked={hasVariants} onChange={setHasVariants} label="Has variants" />
        </div>
        {hasVariants && (
          <VariantEditor
            value={variants}
            onChange={setVariants}
            saved={savedVariants}
            showCost={showCost}
            stockEditable={(row) => !row.id}
          />
        )}
        {!hasVariants && (
          <Field label="Barcode" htmlFor="barcode" optional hint="Scan it once here, then scan to sell.">
            <div className="flex gap-2">
              <Input id="barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="e.g. 6151100012345" autoComplete="off" />
              <Button type="button" variant="secondary" icon={<ScanBarcode className="size-4.5" />} onClick={() => setScanning(true)}>
                Scan
              </Button>
            </div>
          </Field>
        )}
        <BarcodeScanner
          open={scanning}
          onClose={() => setScanning(false)}
          onScan={(code) => {
            setBarcode(code);
            setScanning(false);
          }}
        />
        {initial ? (
          stockSlot
        ) : hasVariants ? null : (
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Quantity in stock</p>
              <p className="text-sm text-stone-500">Goes down automatically when you sell.</p>
            </div>
            <Stepper value={quantity} onChange={setQuantity} />
          </div>
        )}
      </Card>

      {priceMode === "SHOWN" && (
        <Card className="flex items-center justify-between gap-4 p-4 sm:p-5">
          <div>
            <p className="font-bold">Take offers</p>
            <p className="text-sm text-stone-500">Buyers can send you a price. You accept, decline or reply with yours.</p>
          </div>
          <Toggle checked={negotiable} onChange={setNegotiable} label="Take offers" />
        </Card>
      )}

      {initial && (
        <Card className="flex items-center justify-between gap-4 p-4 sm:p-5">
          <div>
            <p className="font-bold">Show to buyers</p>
            <p className="text-sm text-stone-500">Hidden products stay in your stock and sales but don&apos;t appear in search.</p>
          </div>
          <Toggle checked={isActive} onChange={setIsActive} label="Show to buyers" />
        </Card>
      )}

      {error && (
        <p ref={errorRef} role="alert" className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      <div className="pb-safe-3 fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 px-3 pt-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy} disabled={compressing}>
          {submitLabel}
        </Button>
      </div>
      </div>
    </form>
  );
}

// "Profit ₦15,000 per item (33%)" under the cost field.
function marginHint(price: string, cost: string, priceMode: PriceMode) {
  if (priceMode !== "SHOWN" || !price.trim() || !cost.trim()) return null;
  const p = nairaToKobo(price);
  const c = nairaToKobo(cost);
  if (!p || Number.isNaN(c)) return null;
  const profit = p - c;
  return profit >= 0
    ? `Profit ${money(profit)} per item (${Math.round((profit / p) * 100)}%). Only you and managers see this.`
    : `You'd lose ${money(-profit)} per item at this price.`;
}
