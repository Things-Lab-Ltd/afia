"use client";

import { useApi } from "@/lib/query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { HandCoins, Layers, Phone, Plus, Tag, Trash2, X, Zap } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, localPhone, money, nairaToKobo, telUrl, whatsappUrl } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Bundle, DiscountCode, FlashSale, Product, ProductVariant, SellerOffer } from "@/lib/types";
import { FlashReach, FollowerLine } from "@/components/seller/Followers";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import ProductPicker from "@/components/seller/ProductPicker";
import { WhatsAppGlyph } from "@/components/PlaceDetails";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, ProductThumb, Skeleton, LIST, LIST_ROW } from "@/components/ui/Display";
import { Field, Input, MoneyInput, Segmented, Stepper, Toggle } from "@/components/ui/Field";
import { Pills } from "@/components/ui/Pills";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

type Tab = "offers" | "codes" | "flash" | "bundles";
const TABS: { value: Tab; label: string }[] = [
  { value: "offers", label: "Offers" },
  { value: "codes", label: "Codes" },
  { value: "flash", label: "Flash sales" },
  { value: "bundles", label: "Bundles" },
];
const pct = (bps: number) => `${bps / 100}%`;
// <input type="datetime-local"> value for a time, in the phone's own time zone.
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

// Discount codes, flash sales, bundles, and buyers' offers. Owners and managers (promo.manage).
export default function PromotionsView() {
  const { shop, can } = useSeller();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (TABS.some((t) => t.value === params.get("tab")) ? params.get("tab") : "offers") as Tab;

  if (!shop) return null;
  if (!can("promo.manage")) return <NoAccess />;
  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Promotions" subtitle="Offers, discount codes, flash sales and bundles" back="/dashboard/store" />
      <FollowerLine />
      <Pills value={tab} onChange={(t) => router.replace(`${pathname}?tab=${t}`)} options={TABS} />
      {tab === "offers" && <Offers />}
      {tab === "codes" && <Codes />}
      {tab === "flash" && <FlashSales />}
      {tab === "bundles" && <Bundles />}
    </div>
  );
}

// One list of promotions from the shared cache: fresh after any change, kept while switching tabs.
function useList<T>(path: string, key: string) {
  const { shop, shopPath } = useSeller();
  const q = useApi<Record<string, T[]>>(shop && shopPath(path));
  // When the list was loaded: "now" for running / ended labels, kept stable across renders.
  const at = q.dataUpdatedAt;
  return { items: q.data?.[key] ?? null, at, error: q.error && !q.data ? errorMessage(q.error) : null, load: () => void q.refetch() };
}

function Loading({ error }: { error: string | null }) {
  return error ? <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />;
}

// ---------- Offers ----------

function Offers() {
  const [filter, setFilter] = useState<"PENDING" | "ALL">("PENDING");
  const { items, at, error, load } = useList<SellerOffer>(filter === "PENDING" ? "/offers?status=PENDING" : "/offers", "offers");
  if (!items) return <Loading error={error} />;
  return (
    <div className="space-y-3">
      <Pills
        value={filter}
        onChange={setFilter}
        options={[
          { value: "PENDING", label: "Waiting" },
          { value: "ALL", label: "All" },
        ]}
      />
      {items.length === 0 ? (
        <EmptyState icon={<HandCoins className="size-7" />} title={filter === "PENDING" ? "No offers waiting" : "No offers yet"} body='Turn on "Take offers" on a product and buyers can send you a price.' />
      ) : (
        <div className="space-y-3">
          {items.map((o) => (
            <OfferCard key={o.id} offer={o} now={at} onDone={load} />
          ))}
        </div>
      )}
    </div>
  );
}

function OfferCard({ offer, now, onDone }: { offer: SellerOffer; now: number; onDone: () => void }) {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [counter, setCounter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const expired = offer.status === "ACCEPTED" && offer.expiresAt && new Date(offer.expiresAt).getTime() <= now;
  const decide = async (accept: boolean, counterKobo?: number) => {
    setBusy(true);
    try {
      await api(shopPath(`/offers/${offer.id}/decide`), { method: "POST", auth: true, body: { accept, ...(counterKobo && { counterKobo }) } });
      toast(accept ? (counterKobo ? "Counter-offer sent" : "Offer accepted") : "Offer declined");
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const list = offer.product.priceKobo;
  const tone = { PENDING: "amber", ACCEPTED: "green", DECLINED: "stone", USED: "green", EXPIRED: "stone" } as const;
  const label = expired ? "Expired" : { PENDING: "Waiting", ACCEPTED: "Accepted", DECLINED: "Declined", USED: "Ordered", EXPIRED: "Expired" }[offer.status];
  const msg = `Hello ${offer.buyerName}, this is ${shop?.name ?? "the shop"} about your offer on ${offer.product.name} on Afia.`;
  return (
    // Phones: stacked. Laptop and up: the offer on the left, contact and decision on the right.
    <Card className="space-y-3 p-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-start md:gap-6 md:space-y-0 md:p-5">
      <div className="min-w-0 space-y-3">
      <div className="flex gap-3">
        <ProductThumb src={offer.product.images[0]?.url} name={offer.product.name} className="size-14 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate font-semibold">{offer.product.name}</p>
            <Badge tone={expired ? "stone" : tone[offer.status]}>{label}</Badge>
          </div>
          <p className="text-sm">
            <span className="font-bold tabular">
              {offer.quantity} × {money(offer.amountKobo)}
            </span>
            {list != null && <span className="text-stone-500"> · you list {money(list)}</span>}
          </p>
          <p className="text-sm text-stone-500">
            {offer.buyerName} · {localPhone(offer.buyerPhone)} · {formatDateTime(offer.createdAt)}
          </p>
        </div>
      </div>
      {offer.message && <p className="rounded-xl bg-stone-50 p-3 text-sm">&ldquo;{offer.message}&rdquo;</p>}
      </div>
      <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <a href={whatsappUrl(offer.buyerPhone, msg)} target="_blank" rel="noopener noreferrer" className="flex h-10 items-center gap-1.5 rounded-full bg-[#25D366] px-4 text-sm font-semibold text-white">
          <WhatsAppGlyph /> WhatsApp
        </a>
        <a href={telUrl(offer.buyerPhone)} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 ring-inset ring-stone-200">
          <Phone className="size-4" /> Call
        </a>
      </div>
      {offer.status === "PENDING" &&
        (counter == null ? (
          <div className="grid grid-cols-3 gap-2">
            <Button size="sm" loading={busy} onClick={() => decide(true)}>
              Accept
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setCounter("")}>
              Counter
            </Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => decide(false)}>
              Decline
            </Button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <Field label="Your price for one" htmlFor={`counter-${offer.id}`} className="flex-1">
              <MoneyInput id={`counter-${offer.id}`} value={counter} onChange={(e) => setCounter(e.target.value)} placeholder="e.g. 20,000" />
            </Field>
            <Button
              loading={busy}
              onClick={() => {
                const k = nairaToKobo(counter);
                if (!Number.isFinite(k) || k <= 0) return toast("Enter your price", "error");
                decide(true, k);
              }}
            >
              Send
            </Button>
            <button type="button" className="mb-3 rounded-full p-1 text-stone-400" onClick={() => setCounter(null)} aria-label="Cancel">
              <X className="size-5" />
            </button>
          </div>
        ))}
      {offer.status === "ACCEPTED" && !expired && offer.expiresAt && (
        <p className="text-sm text-stone-500">The buyer can order at this price until {formatDateTime(offer.expiresAt)}. Send them a WhatsApp to let them know.</p>
      )}
      </div>
    </Card>
  );
}

// ---------- Discount codes ----------

function Codes() {
  const { shopPath } = useSeller();
  const toast = useToast();
  const { items, error, load } = useList<DiscountCode>("/discount-codes", "codes");
  const [adding, setAdding] = useState(false);
  if (!items) return <Loading error={error} />;
  const patch = async (c: DiscountCode, body: object) => {
    try {
      await api(shopPath(`/discount-codes/${c.id}`), { method: "PATCH", auth: true, body });
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const remove = async (c: DiscountCode) => {
    if (!confirm(c.usedCount ? `Switch off ${c.code}? It has been used, so it stays on your old orders.` : `Delete ${c.code}?`)) return;
    try {
      await api(shopPath(`/discount-codes/${c.id}`), { method: "DELETE", auth: true });
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <div className="space-y-3">
      <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
        New code
      </Button>
      {items.length === 0 ? (
        <EmptyState icon={<Tag className="size-7" />} title="No discount codes" body="Give buyers a code like EASTER10 to type at checkout on your store." />
      ) : (
        <div className={LIST}>
        {items.map((c) => (
          <div key={c.id} className={LIST_ROW}>
            <div className="min-w-0 flex-1 md:flex md:items-center md:gap-6">
              <p className="font-mono text-lg font-bold md:w-40 md:shrink-0">{c.code}</p>
              <p className="text-sm text-stone-600 md:flex-1">
                {c.kind === "PERCENT" ? `${pct(c.percentBps!)} off` : `${money(c.amountKobo!)} off`}
                {c.minSubtotalKobo > 0 && ` orders of ${money(c.minSubtotalKobo)}+`}
              </p>
              <p className="text-xs text-stone-500 md:w-64 md:shrink-0 md:text-right md:text-sm">
                Used {c.usedCount}
                {c.maxUses != null && ` of ${c.maxUses}`}
                {c.endsAt && ` · ends ${formatDateTime(c.endsAt)}`}
              </p>
            </div>
            <Toggle checked={c.isActive} onChange={(v) => patch(c, { isActive: v })} label={`${c.code} on`} />
            <button type="button" onClick={() => remove(c)} className="rounded-full p-2 text-stone-400 hover:text-red-600" aria-label={`Remove ${c.code}`}>
              <Trash2 className="size-4.5" />
            </button>
          </div>
        ))}
        </div>
      )}
      <NewCode open={adding} onClose={() => setAdding(false)} onSaved={load} />
    </div>
  );
}

function NewCode({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"PERCENT" | "AMOUNT">("PERCENT");
  const [value, setValue] = useState("");
  const [min, setMin] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [ends, setEnds] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const n = Number(value.replace(/[,\s]/g, ""));
    if (!n || n <= 0) return setError(kind === "PERCENT" ? "Enter the percent off" : "Enter the amount off");
    setBusy(true);
    try {
      await api(shopPath("/discount-codes"), {
        method: "POST",
        auth: true,
        body: {
          code,
          kind,
          ...(kind === "PERCENT" ? { percentBps: Math.round(n * 100) } : { amountKobo: nairaToKobo(value) }),
          ...(min.trim() && { minSubtotalKobo: nairaToKobo(min) }),
          ...(maxUses.trim() && { maxUses: Number(maxUses) }),
          ...(ends && { endsAt: new Date(ends).toISOString() }),
        },
      });
      toast(`${code.toUpperCase()} is ready`);
      setCode("");
      setValue("");
      setMin("");
      setMaxUses("");
      setEnds("");
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="New discount code" footer={<Button className="w-full" size="lg" loading={busy} onClick={save}>Create code</Button>}>
      <div className="space-y-4">
        <Field label="Code" htmlFor="code" hint="3 to 20 letters and numbers">
          <Input id="code" value={code} maxLength={20} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="EASTER10" />
        </Field>
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: "PERCENT", label: "Percent off" },
            { value: "AMOUNT", label: "Naira off" },
          ]}
        />
        <Field label={kind === "PERCENT" ? "Percent off (1 to 90)" : "Amount off"} htmlFor="code-value">
          {kind === "PERCENT" ? (
            <Input id="code-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="10" />
          ) : (
            <MoneyInput id="code-value" value={value} onChange={(e) => setValue(e.target.value)} placeholder="2,000" />
          )}
        </Field>
        <Field label="Smallest order" htmlFor="code-min" optional>
          <MoneyInput id="code-min" value={min} onChange={(e) => setMin(e.target.value)} placeholder="10,000" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How many uses" htmlFor="code-uses" optional>
            <Input id="code-uses" inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ""))} placeholder="No limit" />
          </Field>
          <Field label="Ends" htmlFor="code-ends" optional>
            <Input id="code-ends" type="datetime-local" value={ends} min={localInput(new Date())} onChange={(e) => setEnds(e.target.value)} />
          </Field>
        </div>
        {error && <p className="text-sm font-medium text-red-700">{error}</p>}
      </div>
    </Sheet>
  );
}

// ---------- Flash sales ----------

function FlashSales() {
  const { shopPath } = useSeller();
  const toast = useToast();
  const { items, at: now, error, load } = useList<FlashSale>("/flash-sales", "sales");
  const [adding, setAdding] = useState(false);
  if (!items) return <Loading error={error} />;
  const end = async (s: FlashSale) => {
    if (!confirm(new Date(s.startsAt).getTime() > now ? `Cancel "${s.name}"?` : `End "${s.name}" now?`)) return;
    try {
      await api(shopPath(`/flash-sales/${s.id}`), { method: "DELETE", auth: true });
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <div className="space-y-3">
      <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
        New flash sale
      </Button>
      {items.length === 0 ? (
        <EmptyState icon={<Zap className="size-7" />} title="No flash sales" body="Take a percent off chosen products for a few hours or days. The sale price shows on your store and in New sale." />
      ) : (
        <div className={LIST}>
        {items.map((s) => {
          const start = new Date(s.startsAt).getTime();
          const stop = new Date(s.endsAt).getTime();
          const state = stop <= now ? "Ended" : start > now ? "Scheduled" : "Running";
          return (
            <div key={s.id} className="space-y-2 px-4 py-3.5 md:flex md:items-center md:gap-6 md:space-y-0">
              <div className="flex items-start justify-between gap-2 md:w-72 md:shrink-0">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {s.name} · {pct(s.percentBps)} off
                  </p>
                  <p className="text-sm text-stone-500">
                    {formatDateTime(s.startsAt)} – {formatDateTime(s.endsAt)}
                  </p>
                </div>
                <Badge className="md:hidden" tone={state === "Running" ? "green" : state === "Scheduled" ? "amber" : "stone"}>{state}</Badge>
              </div>
              <p className="line-clamp-2 text-sm text-stone-600 md:min-w-0 md:flex-1">{s.items.map((i) => i.product.name).join(", ")}</p>
              <Badge className="hidden md:inline-flex" tone={state === "Running" ? "green" : state === "Scheduled" ? "amber" : "stone"}>{state}</Badge>
              <div className="md:w-28 md:shrink-0 md:text-right">
              {state !== "Ended" && (
                <Button size="sm" variant="secondary" onClick={() => end(s)}>
                  {state === "Scheduled" ? "Cancel" : "End now"}
                </Button>
              )}
              </div>
            </div>
          );
        })}
        </div>
      )}
      <NewFlashSale open={adding} onClose={() => setAdding(false)} onSaved={load} />
    </div>
  );
}

function NewFlashSale({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [name, setName] = useState("");
  const [percent, setPercent] = useState("");
  const [starts, setStarts] = useState(() => localInput(new Date()));
  const [ends, setEnds] = useState(() => localInput(new Date(Date.now() + 86_400_000)));
  const [picked, setPicked] = useState<Product[]>([]);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const p = Number(percent);
    if (!p || p < 1 || p > 90) return setError("Enter a percent from 1 to 90");
    if (!picked.length) return setError("Pick the products on sale");
    setBusy(true);
    try {
      await api(shopPath("/flash-sales"), {
        method: "POST",
        auth: true,
        body: { name, percentBps: Math.round(p * 100), startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), productIds: picked.map((x) => x.id) },
      });
      toast("Flash sale saved");
      setName("");
      setPercent("");
      setPicked([]);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Sheet open={open && !picking} onClose={onClose} title="New flash sale" footer={<Button className="w-full" size="lg" loading={busy} onClick={save}>Save flash sale</Button>}>
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field label="Name" htmlFor="flash-name">
              <Input id="flash-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Friday deals" />
            </Field>
            <Field label="% off" htmlFor="flash-pct">
              <Input id="flash-pct" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="20" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" htmlFor="flash-start">
              <Input id="flash-start" type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} />
            </Field>
            <Field label="Ends" htmlFor="flash-end" hint="Up to 31 days">
              <Input id="flash-end" type="datetime-local" value={ends} min={starts} onChange={(e) => setEnds(e.target.value)} />
            </Field>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-semibold text-stone-800">Products</p>
            <ul className="space-y-1">
              {picked.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl bg-stone-50 px-3 py-2 text-sm">
                  {p.name}
                  <button type="button" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name}`}>
                    <X className="size-4 text-stone-400" />
                  </button>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>
              Add products
            </Button>
          </div>
          <FlashReach />
          {error && <p className="text-sm font-medium text-red-700">{error}</p>}
        </div>
      </Sheet>
      <ProductPicker
        open={picking}
        onClose={() => setPicking(false)}
        title="Products on sale"
        lines={picked.map((p) => ({ key: p.id, productId: p.id, quantity: 1 }))}
        onPick={(p) => setPicked((list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, p]))}
      />
    </>
  );
}

// ---------- Bundles ----------

type BundleLine = { key: string; productId: string; variantId?: string; name: string; quantity: number };

function Bundles() {
  const { shopPath } = useSeller();
  const toast = useToast();
  const { items, error, load } = useList<Bundle>("/bundles", "bundles");
  const [adding, setAdding] = useState(false);
  if (!items) return <Loading error={error} />;
  const setActive = async (b: Bundle, isActive: boolean) => {
    try {
      await api(shopPath(`/bundles/${b.id}`), { method: "PATCH", auth: true, body: { isActive } });
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <div className="space-y-3">
      <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
        New bundle
      </Button>
      {items.length === 0 ? (
        <EmptyState icon={<Layers className="size-7" />} title="No bundles" body="Sell products together for one price, like shoe + bag. Bundles show on your store." />
      ) : (
        <div className={LIST}>
        {items.map((b) => (
          <div key={b.id} className={LIST_ROW}>
            <div className="min-w-0 flex-1 md:flex md:items-center md:gap-6">
              <p className="font-semibold md:w-64 md:shrink-0">
                {b.name} · {money(b.priceKobo)}
              </p>
              <div className="min-w-0 md:flex-1">
              <p className="line-clamp-2 text-sm text-stone-600">{b.items.map((i) => `${i.quantity} × ${i.product.name}`).join(", ")}</p>
              {b.items.some((i) => !i.product.isActive) && <p className="text-xs font-semibold text-amber-700">Hidden from the store: a product in it is hidden</p>}
              </div>
            </div>
            <Toggle checked={b.isActive} onChange={(v) => setActive(b, v)} label={`${b.name} on`} />
          </div>
        ))}
        </div>
      )}
      <NewBundle open={adding} onClose={() => setAdding(false)} onSaved={load} />
    </div>
  );
}

function NewBundle({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [lines, setLines] = useState<BundleLine[]>([]);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = (p: Product, v?: ProductVariant) => {
    const key = v ? `${p.id}:${v.id}` : p.id;
    setLines((list) =>
      list.some((l) => l.key === key)
        ? list.map((l) => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l))
        : [...list, { key, productId: p.id, variantId: v?.id, name: v ? `${p.name} (${v.name})` : p.name, quantity: 1 }]
    );
  };
  const save = async () => {
    setError(null);
    if (lines.length < 2) return setError("A bundle has at least two items");
    setBusy(true);
    try {
      await api(shopPath("/bundles"), {
        method: "POST",
        auth: true,
        body: { name, priceKobo: nairaToKobo(price), items: lines.map(({ productId, variantId, quantity }) => ({ productId, ...(variantId && { variantId }), quantity })) },
      });
      toast("Bundle saved");
      setName("");
      setPrice("");
      setLines([]);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Sheet open={open && !picking} onClose={onClose} title="New bundle" footer={<Button className="w-full" size="lg" loading={busy} onClick={save}>Save bundle</Button>}>
        <div className="space-y-4">
          <Field label="Name" htmlFor="bundle-name">
            <Input id="bundle-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Shoe + bag set" />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-semibold text-stone-800">Items</p>
            <ul className="space-y-1">
              {lines.map((l) => (
                <li key={l.key} className="flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  <Stepper size="sm" value={l.quantity} min={0} max={99} onChange={(q) => setLines((list) => (q ? list.map((x) => (x.key === l.key ? { ...x, quantity: q } : x)) : list.filter((x) => x.key !== l.key)))} />
                </li>
              ))}
            </ul>
            <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>
              Add items
            </Button>
          </div>
          <Field label="Bundle price" htmlFor="bundle-price" hint="Less than the items bought one by one">
            <MoneyInput id="bundle-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="25,000" />
          </Field>
          {error && <p className="text-sm font-medium text-red-700">{error}</p>}
        </div>
      </Sheet>
      <ProductPicker open={picking} onClose={() => setPicking(false)} title="Bundle items" lines={lines} onPick={pick} />
    </>
  );
}
