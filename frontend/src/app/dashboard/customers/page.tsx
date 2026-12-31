"use client";

import { useApi } from "@/lib/query";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Cake, Gift, MessageCircle, Search, UserRound } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { koboToNaira, localPhone, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Birthday, Customer, CustomerCard, LoyaltySettings } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton, LIST, LIST_LINK, COL } from "@/components/ui/Display";
import { Field, Input, MoneyInput, Select, Textarea, ToggleRow } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

type Tab = "customers" | "birthdays" | "loyalty";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const waLink = (phone: string | null, text: string) => `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

export default function CustomersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-80" />}>
      <CustomersView />
    </Suspense>
  );
}

function CustomersView() {
  const params = useSearchParams();
  const router = useRouter();
  const { shop, can } = useSeller();
  const tabs: { value: Tab; label: string }[] = [
    { value: "customers", label: "Customers" },
    { value: "birthdays", label: "Birthdays" },
    ...(can("shop.edit") ? [{ value: "loyalty" as const, label: "Loyalty" }] : []),
  ];
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = tabs.some((t) => t.value === asked) ? asked! : "customers";
  if (!shop) return null;
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Customers" subtitle="Everyone you've sold to, their birthdays and loyalty stamps." />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={tab === t.value}
            onClick={() => router.replace(`/dashboard/customers?tab=${t.value}`)}
            className={cn("h-9 rounded-full px-4 text-sm font-semibold transition", tab === t.value ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-900/10 hover:ring-stone-900/25")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "customers" && <CustomerList />}
      {tab === "birthdays" && <Birthdays />}
      {tab === "loyalty" && <LoyaltyForm />}
    </div>
  );
}

function CustomerList() {
  const { shopPath } = useSeller();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // Search a moment after typing stops; the last results stay up meanwhile.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);
  const q = useApi<{ customers: Customer[] }>(`${shopPath("/customers")}?q=${encodeURIComponent(search)}`, { keepPrevious: true });
  const rows = q.data?.customers ?? (q.error ? [] : null);
  return (
    <>
      <div className="relative lg:max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-stone-400" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or phone" className="pl-10" />
      </div>
      {!rows ? (
        <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<UserRound className="size-7" />} title="No customers yet" body="Add the customer when you record a sale, and they show here." />
      ) : (
        <div className={LIST}>
          {rows.map((c) => (
            <button key={c.id} type="button" onClick={() => setOpen(c.id)} className={cn(LIST_LINK, "w-full min-w-0 text-left")}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 font-display text-lg font-semibold text-brand-700">{c.name.charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{c.name}</p>
                <p className="text-sm text-stone-500 md:hidden">{localPhone(c.phone) || "No phone"}</p>
              </div>
              <p className={cn(COL, "w-40 tabular")}>{localPhone(c.phone) || "No phone"}</p>
              <span className="w-20 shrink-0 text-right">
                <span className="block font-display text-2xl font-semibold leading-none tabular">{c._count.invoices}</span>
                <span className="text-[11px] font-semibold text-stone-400">{c._count.invoices === 1 ? "sale" : "sales"}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <CustomerSheet id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function CustomerSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [card, setCard] = useState<CustomerCard | null>(null);
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    api<CustomerCard>(shopPath(`/customers/${id}/card`), { auth: true })
      .then((c) => {
        if (cancelled) return;
        setCard(c);
        setMonth(c.customer.birthMonth ? String(c.customer.birthMonth) : "");
        setDay(c.customer.birthDay ? String(c.customer.birthDay) : "");
      })
      .catch((err) => toast(errorMessage(err), "error"));
    return () => {
      cancelled = true;
    };
  }, [id, shopPath, toast]);
  const shown = card && card.customer.id === id ? card : null;
  const save = async () => {
    setBusy(true);
    try {
      const both = month && day;
      const c = await api<CustomerCard>(shopPath(`/customers/${id}/birthday`), { method: "PUT", auth: true, body: { birthMonth: both ? Number(month) : null, birthDay: both ? Number(day) : null } });
      setCard(c);
      toast(both ? "Birthday saved" : "Birthday removed");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={Boolean(id)} onClose={onClose} title={shown?.customer.name ?? "Customer"}>
      {!shown ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="space-y-4">
          {shown.loyalty.enabled && (
            <div className="rounded-2xl bg-amber-50 p-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Gift className="size-4 text-amber-600" /> Loyalty card</p>
              <div className="flex flex-wrap gap-1.5" aria-label={`${shown.loyalty.stamps} of ${shown.loyalty.every} stamps`}>
                {Array.from({ length: shown.loyalty.every ?? 0 }, (_, i) => (
                  <span key={i} className={`size-7 rounded-full ring-2 ${i < shown.loyalty.stamps ? "bg-amber-500 ring-amber-500" : "bg-white ring-amber-200"}`} />
                ))}
              </div>
              <p className="mt-2 text-sm text-stone-600">
                {shown.loyalty.ready ? `Reward ready: ${(shown.loyalty.rewardBps ?? 0) / 100}% off their next purchase.` : `${(shown.loyalty.every ?? 0) - shown.loyalty.stamps} more purchase(s) to a reward.`}
                {shown.loyalty.rewardsUsed > 0 && ` Rewards used: ${shown.loyalty.rewardsUsed}.`}
              </p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Birthday: day" htmlFor="bday-day">
              <Select id="bday-day" value={day} onChange={(e) => setDay(e.target.value)}>
                <option value="">—</option>
                {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </Select>
            </Field>
            <Field label="Month" htmlFor="bday-month">
              <Select id="bday-month" value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="">—</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </Select>
            </Field>
          </div>
          <Button className="w-full" loading={busy} disabled={Boolean(month) !== Boolean(day)} onClick={save}>Save birthday</Button>
          <p className="text-xs text-stone-500">No year needed. You&apos;ll get a reminder on the day with a message ready to send.</p>
        </div>
      )}
    </Sheet>
  );
}

function Birthdays() {
  const { shopPath } = useSeller();
  const q = useApi<{ birthdays: Birthday[] }>(shopPath("/birthdays"));
  const rows = q.data?.birthdays ?? null;
  const error = q.error && !rows ? errorMessage(q.error) : null;
  if (!rows) return error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />;
  if (!rows.length) return <EmptyState icon={<Cake className="size-7" />} title="No birthdays this week" body="Add customers' birthdays from the Customers tab. Afia reminds you on the day." />;
  return (
    <Card className="divide-y divide-dashed divide-stone-200">
      {rows.map((b) => (
        <div key={b.id} className="flex items-center gap-3 px-4 py-3">
          <Cake className="size-5 shrink-0 text-pink-500" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{b.name}</p>
            <p className="text-sm text-stone-500">{b.birthDay} {MONTHS[b.birthMonth - 1]}</p>
          </div>
          {b.inDays === 0 ? <Badge tone="green">Today</Badge> : <Badge tone="stone">{b.inDays === 1 ? "Tomorrow" : `In ${b.inDays} days`}</Badge>}
          {b.phone && (
            <a href={waLink(b.phone, b.message)} target="_blank" rel="noopener noreferrer" aria-label={`Send ${b.name} a birthday message on WhatsApp`} className="flex size-9 items-center justify-center rounded-full bg-[#25D366] text-white">
              <MessageCircle className="size-4" />
            </a>
          )}
        </div>
      ))}
    </Card>
  );
}

function LoyaltyForm() {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [s, setS] = useState<LoyaltySettings | null>(null);
  const [on, setOn] = useState(false);
  const [every, setEvery] = useState("5");
  const [pct, setPct] = useState("10");
  const [min, setMin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ loyalty: LoyaltySettings }>(shopPath("/loyalty"), { auth: true })
      .then(({ loyalty: l }) => {
        setS(l);
        setOn(l.enabled);
        if (l.every) setEvery(String(l.every));
        if (l.rewardBps) setPct(String(l.rewardBps / 100));
        setMin(l.minKobo ? koboToNaira(l.minKobo) : "");
        setMessage(l.birthdayMessage ?? "");
      })
      .catch((err) => toast(errorMessage(err), "error"));
  }, [shopPath, toast]);
  if (!s) return <Skeleton className="h-60" />;
  const save = async () => {
    setBusy(true);
    try {
      const { loyalty } = await api<{ loyalty: LoyaltySettings }>(shopPath("/loyalty"), {
        method: "PUT",
        auth: true,
        body: {
          every: on ? Number(every) : null,
          rewardBps: on ? Math.round(Number(pct) * 100) : null,
          minKobo: min.trim() ? nairaToKobo(min) : 0,
          birthdayMessage: message.trim() || null,
        },
      });
      setS(loyalty);
      toast("Saved");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    // Laptop and up: the stamp card and the birthday message side by side.
    <div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
    <Card className="space-y-4 p-4">
      <ToggleRow checked={on} onChange={setOn} label="Loyalty stamp card" hint="Every few paid purchases, the customer gets money off the next one" />
      {on && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Reward after" hint="paid purchases" htmlFor="l-every">
              <Input id="l-every" type="number" inputMode="numeric" min={2} max={50} value={every} onChange={(e) => setEvery(e.target.value)} />
            </Field>
            <Field label="Reward: % off" hint="the next purchase" htmlFor="l-pct">
              <Input id="l-pct" type="number" inputMode="decimal" min={1} max={100} value={pct} onChange={(e) => setPct(e.target.value)} />
            </Field>
          </div>
          <Field label="Only purchases of at least" optional htmlFor="l-min">
            <MoneyInput id="l-min" value={min} onChange={(e) => setMin(e.target.value)} placeholder="0" />
          </Field>
          <p className="text-sm text-stone-500">
            Sales with the customer added count as stamps{s.startedAt ? ` (from ${new Date(s.startedAt).toLocaleDateString("en-NG")})` : " from today"}. When they have enough, the sale screen offers the reward.
          </p>
        </>
      )}
    </Card>
    <Card className="space-y-4 p-4">
      <Field label="Birthday message" hint="{name} and {shop} are filled in" optional htmlFor="l-bday">
        <Textarea id="l-bday" rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Happy birthday {name}! 🎉 From all of us at {shop}, have a lovely day." />
      </Field>
    </Card>
    </div>
      <Button className="w-full sm:w-auto sm:min-w-48" loading={busy} onClick={save}>Save</Button>
    </div>
  );
}
