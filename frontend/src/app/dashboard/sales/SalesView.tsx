"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, ReceiptText, Search } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLiveVersion } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { InvoiceListItem, InvoiceStatus } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import { RollLine } from "@/components/seller/InvoiceRow";
import FitAmount from "@/components/ui/FitAmount";
import { money } from "@/lib/format";
import ExportButton from "@/components/seller/ExportButton";
import { SplitView, useOpenSale } from "@/components/seller/SplitView";

type Tab = InvoiceStatus | "ALL" | "UNCONFIRMED" | "OWING";
const TABS: { key: Tab; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "UNPAID", label: "Unpaid" },
  // Credit sales not yet paid off.
  { key: "OWING", label: "Owing" },
  { key: "PAID", label: "Paid" },
  { key: "CANCELLED", label: "Cancelled" },
  // Paid by transfer, money not yet seen. Only for people who can confirm transfers.
  { key: "UNCONFIRMED", label: "Transfers" },
];

export default function SalesView() {
  const { shop, shopPath, can } = useSeller();
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const canConfirm = can("sale.confirmTransfer");
  const tabs = TABS.filter((t) => t.key !== "UNCONFIRMED" || canConfirm);
  const requested = params.get("status");
  const status = (
    requested === "UNCONFIRMED" ? (canConfirm ? "UNCONFIRMED" : "ALL") : (TABS.find((t) => t.key === requested)?.key ?? "ALL")
  ) as Tab;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [invoices, setInvoices] = useState<InvoiceListItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const live = useLiveVersion("sales", shop?.id);

  const load = useCallback(
    (cursor?: string) => {
      const qs = new URLSearchParams({ limit: "30" });
      if (status === "UNCONFIRMED") qs.set("unconfirmed", "1");
      else if (status === "OWING") qs.set("owing", "1");
      else if (status !== "ALL") qs.set("status", status);
      if (debounced) qs.set("q", debounced);
      if (cursor) qs.set("cursor", cursor);
      return api<{ invoices: InvoiceListItem[]; nextCursor: string | null }>(`${shopPath("/invoices")}?${qs}`, { auth: true });
    },
    [status, debounced, shopPath]
  );

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    load()
      .then((d) => {
        if (cancelled) return;
        setInvoices(d.invoices);
        setNext(d.nextCursor);
        setError(null);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [load, shop, live]);

  const setStatus = (key: string) => {
    setInvoices(null);
    router.replace(key === "ALL" ? pathname : `${pathname}?status=${key}`, { scroll: false });
  };

  const days = groupByDay(invoices ?? []);
  const { openId, onOpen } = useOpenSale(invoices?.[0]?.id);
  const loadMore = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const d = await load(next);
      setInvoices((list) => [...(list ?? []), ...d.invoices]);
      setNext(d.nextCursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{shop?.name}</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,7vw,2.8rem)] font-bold leading-[0.95] tracking-tight text-brand-950 [font-stretch:80%]">Sales</h1>
          <p className="mt-1.5 text-sm text-stone-500">
            {can("sale.viewAll") ? "Every sale, day by day. Invoices become receipts when they\u2019re paid." : "Sales you recorded. The owner sees every sale."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {can("reports.view") && <ExportButton what="sales" />}
          <div className="hidden sm:block">
            <ButtonLink href="/dashboard/sales/new?paid=1" icon={<Plus className="size-4.5" />}>
              Record sale
            </ButtonLink>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80 lg:shrink-0">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-stone-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => setDebounced(e.target.value.trim()), 300);
            }}
            placeholder="Customer name, phone or number"
            aria-label="Search sales"
            className="h-12 w-full rounded-2xl bg-white pl-12 pr-4 text-[15px] shadow-soft ring-1 ring-stone-900/5 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        {/* Filters as pills: they wrap on a narrow phone instead of squeezing. */}
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={status === t.key}
              onClick={() => setStatus(t.key)}
              className={cn(
                "h-9 rounded-full px-4 text-sm font-semibold transition",
                status === t.key ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-900/10 hover:ring-stone-900/25"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <SplitView
        openId={invoices?.length ? openId : null}
        list={
          <>
      {!invoices ? (
        <div className="space-y-2 rounded-3xl bg-white p-4 shadow-soft">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : invoices.length === 0 ? (
        <div className="rounded-3xl bg-white shadow-soft">
          <EmptyState
            icon={<ReceiptText className="size-7" />}
            title={debounced ? "No matches" : status === "UNPAID" ? "Nothing waiting to be paid" : "No sales here yet"}
            body={debounced ? "Try a different name or number." : "Record a sale when a customer pays, or send an invoice for them to pay later."}
            action={!debounced && <ButtonLink href="/dashboard/sales/new?paid=1" icon={<Plus className="size-4.5" />}>Record sale</ButtonLink>}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {days.map((d, i) => {
            // The last day may continue on the next page, so its total would be short: leave it off.
            const partial = i === days.length - 1 && Boolean(next);
            return (
              <section key={d.key} aria-label={d.label} className="rounded-3xl bg-white px-5 pb-2 pt-4 shadow-soft">
                <div className="flex items-end justify-between gap-4 border-b-2 border-dashed border-stone-200 pb-3">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{d.label}</h2>
                  {!partial && (
                    <div className="w-[45%] max-w-56 shrink-0 text-right">
                      <FitAmount className="ml-auto leading-none tracking-tight text-brand-950 [font-stretch:80%]" max="1.75rem">
                        {money(d.totalKobo)}
                      </FitAmount>
                      <p className="mt-1 text-[11px] font-semibold text-stone-400">{d.count === 1 ? "1 sale" : `${d.count} sales`}</p>
                    </div>
                  )}
                </div>
                <div className="pt-1">
                  {d.items.map((inv) => (
                    <RollLine key={inv.id} invoice={inv} viewerId={user?.id} clock detail active={inv.id === openId} onClick={onOpen(inv.id)} />
                  ))}
                </div>
              </section>
            );
          })}
          {next && (
            <Button variant="secondary" className="w-full" loading={loadingMore} onClick={loadMore}>
              Load more
            </Button>
          )}
        </div>
      )}
          </>
        }
      />
    </div>
  );
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" });
const dayName = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });

// Sales grouped by the day they happened (Lagos time). A day's total leaves out cancelled sales.
function groupByDay(list: InvoiceListItem[]) {
  const today = dayKey.format(new Date());
  const yesterday = dayKey.format(new Date(Date.now() - 86_400_000));
  const days: { key: string; label: string; totalKobo: number; count: number; items: InvoiceListItem[] }[] = [];
  for (const inv of list) {
    // Grouped by when the sale was made, the order the list comes in.
    const when = new Date(inv.issuedAt);
    const key = dayKey.format(when);
    let day = days.find((d) => d.key === key);
    if (!day) {
      const name = dayName.format(when);
      day = { key, label: key === today ? `Today · ${name}` : key === yesterday ? `Yesterday · ${name}` : name, totalKobo: 0, count: 0, items: [] };
      days.push(day);
    }
    day.items.push(inv);
    if (inv.status !== "CANCELLED") {
      day.totalKobo += inv.totalKobo;
      day.count += 1;
    }
  }
  return days;
}
