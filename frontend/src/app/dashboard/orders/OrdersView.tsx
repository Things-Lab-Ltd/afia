"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLiveVersion } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { InvoiceListItem } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import InvoiceRow from "@/components/seller/InvoiceRow";

// Orders buyers placed on the online store. "To do": still to be handed over.
type Tab = "open" | "done" | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "open", label: "To do" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

export default function OrdersView() {
  const { shop, shopPath, can } = useSeller();
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "open") as Tab;
  const [orders, setOrders] = useState<InvoiceListItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLiveVersion("sales", shop?.id);
  const allowed = can("order.manage");

  const load = useCallback(
    (cursor?: string) => {
      const qs = new URLSearchParams({ limit: "30", orders: tab });
      if (cursor) qs.set("cursor", cursor);
      return api<{ invoices: InvoiceListItem[]; nextCursor: string | null }>(`${shopPath("/invoices")}?${qs}`, { auth: true });
    },
    [tab, shopPath]
  );

  useEffect(() => {
    if (!shop || !allowed) return;
    let cancelled = false;
    load()
      .then((d) => {
        if (cancelled) return;
        setOrders(d.invoices);
        setNext(d.nextCursor);
        setError(null);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [load, shop, live, allowed]);

  if (shop && !allowed) {
    return <EmptyState icon={<ShoppingBag className="size-7" />} title="Orders are handled by the owner and managers" body="Ask them if you need to see an order." />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[28px] font-bold leading-tight sm:text-3xl">Orders</h1>
        <p className="text-sm text-stone-500">What buyers ordered from your online store. Confirm, send out, and mark as delivered.</p>
      </div>

      <div className="flex gap-1 rounded-2xl bg-stone-200/60 p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setOrders(null);
              router.replace(t.key === "open" ? pathname : `${pathname}?tab=${t.key}`, { scroll: false });
            }}
            className={cn("flex-1 rounded-xl py-2 text-sm font-semibold transition", tab === t.key ? "bg-white text-ink shadow-soft" : "text-stone-500 hover:text-stone-800")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <Card className="p-2">
        {!orders ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="size-7" />}
            title={tab === "open" ? "No orders waiting" : "No orders yet"}
            body="When a buyer orders from your online store, it shows up here and you get a notification."
            action={can("shop.edit") && <ButtonLink variant="secondary" href="/dashboard/store/ordering">Online order settings</ButtonLink>}
          />
        ) : (
          <>
            {orders.map((inv) => (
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
                      setOrders((list) => [...(list ?? []), ...d.invoices]);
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
