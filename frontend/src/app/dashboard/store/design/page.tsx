"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ExternalLink } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { storeUrl } from "@/lib/config";
import { useSeller } from "@/lib/seller";
import { ACCENTS, FONTS, LAYOUTS, SECTION_LABELS, THEMES, designVars } from "@/lib/storeDesign";
import type { Product, PublicProductSummary, PublicShop, StoreDesign } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import StoreView from "@/components/store/StoreView";
import { Button } from "@/components/ui/Button";
import { Card, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Textarea, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const MAX_FEATURED = 8;

export default function StoreDesignPage() {
  const { shop, shopPath, can } = useSeller();
  const toast = useToast();
  const [saved, setSaved] = useState<StoreDesign | null>(null);
  const [draft, setDraft] = useState<StoreDesign | null>(null);
  const [publicShop, setPublicShop] = useState<PublicShop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"edit" | "preview">("edit");

  useEffect(() => {
    if (!shop || !can("shop.edit")) return;
    Promise.all([
      api<{ design: StoreDesign }>(shopPath("/design"), { auth: true }),
      api<{ shop: PublicShop }>(`/api/public/shops/${shop.slug}`),
      api<{ products: Product[] }>(shopPath("/products"), { auth: true }),
    ])
      .then(([d, s, p]) => {
        setSaved(d.design);
        setDraft(d.design);
        setPublicShop(s.shop);
        setProducts(p.products.filter((x) => x.isActive));
      })
      .catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath, can]);

  // The preview is the real storefront with the unsaved design.
  const preview = useMemo(() => {
    if (!publicShop || !draft) return null;
    const byId = new Map(products.map((p) => [p.id, p as unknown as PublicProductSummary]));
    return { ...publicShop, design: draft, featured: draft.featured.productIds.map((id) => byId.get(id)).filter(Boolean) as PublicProductSummary[] };
  }, [publicShop, draft, products]);

  if (!shop) return null;
  if (!can("shop.edit")) return <PageHeader title="Store design" subtitle="Only the owner can change how the store looks." back="/dashboard/store" />;
  if (error) return <PageHeader title="Store design" subtitle={error} back="/dashboard/store" />;
  if (!draft || !preview || !saved) {
    return (
      <div className="space-y-4">
        <PageHeader title="Store design" back="/dashboard/store" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const set = <K extends keyof StoreDesign>(key: K, value: StoreDesign[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const move = (i: number, by: -1 | 1) => {
    const list = [...draft.sections];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set("sections", list);
  };
  const toggleFeatured = (id: string) => {
    const ids = draft.featured.productIds;
    if (ids.includes(id)) set("featured", { ...draft.featured, productIds: ids.filter((x) => x !== id) });
    else if (ids.length < MAX_FEATURED) set("featured", { ...draft.featured, productIds: [...ids, id] });
    else toast(`Up to ${MAX_FEATURED} featured products`, "error");
  };

  const save = async () => {
    setBusy(true);
    try {
      const { design } = await api<{ design: StoreDesign }>(shopPath("/design"), { method: "PUT", auth: true, body: draft });
      setSaved(design);
      setDraft(design);
      toast("Store design saved");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const editor = (
    <div className="space-y-4">
      <Card className="space-y-5 p-4">
        <Field label="Theme">
          <div className="grid grid-cols-5 gap-2">
            {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set("theme", k)}
                aria-pressed={draft.theme === k}
                className={cn("rounded-2xl p-1 ring-2 transition", draft.theme === k ? "ring-brand-600" : "ring-transparent hover:ring-stone-200")}
              >
                <span
                  style={designVars(k, draft.accent, draft.font)}
                  className="flex aspect-square flex-col justify-end gap-1 rounded-xl border border-stone-200 bg-[var(--st-bg)] p-1.5"
                >
                  <span className="h-2 rounded bg-[var(--st-accent)]" />
                  <span className="h-2 w-2/3 rounded bg-[var(--st-text)] opacity-70" />
                </span>
                <span className="mt-1 block text-xs font-semibold">{THEMES[k].label}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field label="Colour">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set("accent", k)}
                aria-label={ACCENTS[k].label}
                aria-pressed={draft.accent === k}
                style={{ background: ACCENTS[k].color, color: ACCENTS[k].ink }}
                className={cn("flex size-10 items-center justify-center rounded-full ring-offset-2 transition", draft.accent === k && "ring-2 ring-stone-900")}
              >
                {draft.accent === k && <Check className="size-5" />}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Heading font">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(FONTS) as (keyof typeof FONTS)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set("font", k)}
                aria-pressed={draft.font === k}
                style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].weight, textTransform: FONTS[k].upper ? "uppercase" : "none" }}
                className={cn("h-12 rounded-2xl text-lg ring-2 ring-inset", draft.font === k ? "bg-brand-50 ring-brand-600" : "bg-stone-50 ring-transparent")}
              >
                {FONTS[k].label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Product layout" hint={LAYOUTS[draft.layout].hint}>
          <Segmented value={draft.layout} onChange={(v) => set("layout", v)} options={(Object.keys(LAYOUTS) as (keyof typeof LAYOUTS)[]).map((k) => ({ value: k, label: LAYOUTS[k].label }))} />
        </Field>
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 font-bold">Sections</h2>
        <p className="mb-3 text-sm text-stone-500">Turn sections on or off and move them up or down.</p>
        <ul className="divide-y divide-dashed divide-stone-200">
          {draft.sections.map((s, i) => (
            <li key={s.type} className="py-3">
              <div className="flex items-center gap-2">
                <div className="flex flex-col">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-0.5 text-stone-500 disabled:opacity-30" aria-label={`Move ${SECTION_LABELS[s.type].label} up`}>
                    <ArrowUp className="size-4" />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === draft.sections.length - 1} className="rounded p-0.5 text-stone-500 disabled:opacity-30" aria-label={`Move ${SECTION_LABELS[s.type].label} down`}>
                    <ArrowDown className="size-4" />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{SECTION_LABELS[s.type].label}</p>
                  <p className="text-sm text-stone-500">{SECTION_LABELS[s.type].hint}</p>
                </div>
                {s.type !== "products" && (
                  <Toggle
                    checked={s.visible}
                    label={`Show ${SECTION_LABELS[s.type].label}`}
                    onChange={(v) => set("sections", draft.sections.map((x) => (x.type === s.type ? { ...x, visible: v } : x)))}
                  />
                )}
              </div>
              {s.visible && <SectionFields type={s.type} draft={draft} set={set} products={products} toggleFeatured={toggleFeatured} />}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );

  const phone = (
    <div className="mx-auto w-[360px] max-w-full overflow-hidden rounded-[36px] border-[10px] border-stone-900 bg-stone-900 shadow-lift">
      <div className="h-[640px] overflow-y-auto rounded-[26px]">
        <StoreView shop={preview} preview />
      </div>
    </div>
  );

  return (
    <div className="pb-24">
      <PageHeader
        title="Store design"
        subtitle="How your store looks to buyers"
        back="/dashboard/store"
        action={
          <a href={storeUrl(shop)} target="_blank" rel="noopener" className="flex h-10 items-center gap-2 rounded-xl bg-stone-100 px-3 text-sm font-semibold hover:bg-stone-200">
            <ExternalLink className="size-4" /> Open store
          </a>
        }
      />
      <Segmented
        className="mb-4 lg:hidden"
        value={view}
        onChange={setView}
        options={[
          { value: "edit", label: "Edit" },
          { value: "preview", label: "Preview" },
        ]}
      />
      <div className="lg:grid lg:grid-cols-[1fr_380px] lg:gap-6">
        <div className={cn(view === "preview" && "hidden lg:block")}>{editor}</div>
        <div className={cn("lg:sticky lg:top-6 lg:self-start", view === "edit" && "hidden lg:block")}>{phone}</div>
      </div>
      <div className="pb-safe-3 fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-3 pt-3 backdrop-blur-lg lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto flex max-w-2xl gap-2 lg:mx-0">
          <Button variant="secondary" size="lg" disabled={!dirty || busy} onClick={() => setDraft(saved)}>
            Undo changes
          </Button>
          <Button className="flex-1" size="lg" loading={busy} disabled={!dirty} onClick={save}>
            Save design
          </Button>
        </div>
      </div>
    </div>
  );
}

function SectionFields({
  type,
  draft,
  set,
  products,
  toggleFeatured,
}: {
  type: StoreDesign["sections"][number]["type"];
  draft: StoreDesign;
  set: <K extends keyof StoreDesign>(key: K, value: StoreDesign[K]) => void;
  products: Product[];
  toggleFeatured: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  switch (type) {
    case "announcement":
      return (
        <Field label="Announcement" className="mt-3" hint={`${draft.announcement.text.length}/140`}>
          <Input value={draft.announcement.text} maxLength={140} placeholder="Free delivery in Enugu this week" onChange={(e) => set("announcement", { text: e.target.value })} />
        </Field>
      );
    case "about":
      return (
        <Field label="About your shop" className="mt-3" hint="Leave empty to use your shop description.">
          <Textarea rows={4} value={draft.about.text} maxLength={1500} onChange={(e) => set("about", { text: e.target.value })} />
        </Field>
      );
    case "delivery":
      return (
        <Field label="Delivery info" className="mt-3">
          <Textarea rows={3} value={draft.delivery.text} maxLength={800} placeholder="We deliver anywhere in Enugu same day. Outside Enugu by park, 2–3 days." onChange={(e) => set("delivery", { text: e.target.value })} />
        </Field>
      );
    case "socials":
      return (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {(["instagram", "tiktok", "facebook"] as const).map((k) => (
            <Field key={k} label={k === "tiktok" ? "TikTok" : k[0].toUpperCase() + k.slice(1)}>
              <Input
                value={draft.socials[k]}
                maxLength={31}
                autoCapitalize="none"
                placeholder="handle"
                onChange={(e) => set("socials", { ...draft.socials, [k]: e.target.value.replace(/[^A-Za-z0-9._@]/g, "") })}
              />
            </Field>
          ))}
        </div>
      );
    case "featured": {
      const ids = draft.featured.productIds;
      const shown = products.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 50);
      return (
        <div className="mt-3 space-y-3">
          <Field label="Title">
            <Input value={draft.featured.title} maxLength={40} onChange={(e) => set("featured", { ...draft.featured, title: e.target.value })} />
          </Field>
          <p className="text-sm font-semibold">
            Picked {ids.length} of {MAX_FEATURED}
          </p>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your products" />
          <ul className="max-h-72 divide-y divide-dashed divide-stone-200 overflow-y-auto rounded-2xl ring-1 ring-stone-200">
            {shown.map((p) => {
              const on = ids.includes(p.id);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => toggleFeatured(p.id)} className="flex w-full items-center gap-3 p-2 text-left hover:bg-stone-50">
                    <ProductThumb src={p.images[0]?.url} name={p.name} className="size-10 shrink-0 rounded-lg" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className={cn("flex size-6 items-center justify-center rounded-full", on ? "bg-brand-600 text-white" : "ring-1 ring-stone-300")}>
                      {on && <Check className="size-4" />}
                    </span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="p-3 text-sm text-stone-500">No products match.</li>}
          </ul>
        </div>
      );
    }
    default:
      return null;
  }
}
