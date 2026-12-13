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
import { Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import InvoiceRow from "@/components/seller/InvoiceRow";
import ExportButton from "@/components/seller/ExportButton";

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

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight sm:text-3xl">Sales</h1>
          <p className="text-sm text-stone-500">
            {can("sale.viewAll") ? "Invoices become receipts when they\u2019re paid." : "Sales you recorded. The owner sees every sale."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {can("reports.view") && <ExportButton what="sales" />}
          <div className="hidden sm:block">
            <ButtonLink href="/dashboard/sales/new" icon={<Plus className="size-4.5" />}>
              New sale
            </ButtonLink>
          </div>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-stone-400" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setDebounced(e.target.value.trim()), 300);
          }}
          placeholder="Customer name, phone or number"
          className="h-12 w-full rounded-2xl bg-white pl-12 pr-4 text-[15px] shadow-soft ring-1 ring-stone-900/5 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>

      <div className="flex gap-1 rounded-2xl bg-stone-200/60 p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setStatus(t.key)}
            className={cn(
              "flex-1 rounded-xl py-2 text-sm font-semibold transition",
              status === t.key ? "bg-white text-ink shadow-soft" : "text-stone-500 hover:text-stone-800"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <Card className="p-2">
        {!invoices ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="size-7" />}
            title={debounced ? "No matches" : status === "UNPAID" ? "Nothing waiting to be paid" : "No sales here yet"}
            body={debounced ? "Try a different name or number." : "Record a sale when a customer pays, or send an invoice for them to pay later."}
            action={!debounced && <ButtonLink href="/dashboard/sales/new" icon={<Plus className="size-4.5" />}>New sale</ButtonLink>}
          />
        ) : (
          <>
            {invoices.map((inv) => (
              <InvoiceRow key={inv.id} invoice={inv} viewerId={user?.id} />
            ))}
            {next && (
              <div className="p-2">
                <Button
                  variant="ghost"
                  className="w-full"
                  loading={loadingMore}
                  onClick={async () => {
                    setLoadingMore(true);
                    try {
                      const d = await load(next);
                      setInvoices((list) => [...(list ?? []), ...d.invoices]);
                      setNext(d.nextCursor);
                    } finally {
                      setLoadingMore(false);
                    }
                  }}
                >
                  Load more
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
