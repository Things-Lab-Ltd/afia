"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, MapPin, ShoppingBag, Truck } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { money, relativeDay, whatsappUrl } from "@/lib/format";
import { nextOrderAction, nextOrderStatus, orderStatusText } from "@/lib/orders";
import { useToast } from "@/components/ui/Toast";
import { useLiveVersion } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { Invoice, InvoiceListItem, OrderStatus } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import { SplitView, useOpenSale } from "@/components/seller/SplitView";

// Orders buyers placed on the online store. "To do": still to be handed over.
type Tab = "open" | "done" | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "open", label: "To do" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

export default function OrdersView() {
  const { shop, shopPath, can } = useSeller();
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

  const { openId, onOpen } = useOpenSale(orders?.[0]?.id);

  if (shop && !allowed) {
    return <EmptyState icon={<ShoppingBag className="size-7" />} title="Orders are handled by the owner and managers" body="Ask them if you need to see an order." />;
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">From your online store</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,7vw,2.8rem)] font-bold leading-[0.95] tracking-tight text-brand-950 [font-stretch:80%]">Orders</h1>
        <p className="mt-1.5 text-sm text-stone-500">Confirm, send out and mark as delivered. Buyers see the same four steps.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="radio"
            aria-checked={tab === t.key}
            onClick={() => {
              setOrders(null);
              router.replace(t.key === "open" ? pathname : `${pathname}?tab=${t.key}`, { scroll: false });
            }}
            className={cn("h-9 rounded-full px-4 text-sm font-semibold transition", tab === t.key ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-900/10 hover:ring-stone-900/25")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <SplitView
        openId={orders?.length ? openId : null}
        list={
          <>
      {!orders ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl bg-white shadow-soft">
          <EmptyState
            icon={<ShoppingBag className="size-7" />}
            title={tab === "open" ? "No orders waiting" : "No orders yet"}
            body="When a buyer orders from your online store, it shows up here and you get a notification."
            action={can("shop.edit") && <ButtonLink variant="secondary" href="/dashboard/store/ordering">Online order settings</ButtonLink>}
          />
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 [&>*]:min-w-0">
            {orders.map((o) => (
              <OrderCard key={o.id} order={o} active={o.id === openId} onOpen={onOpen(o.id)} onChange={(u) => setOrders((list) => (list ?? []).map((x) => (x.id === u.id ? { ...x, ...u } : x)))} />
            ))}
          </ul>
          {next && (
            <Button
              variant="secondary"
              className="w-full"
              loading={loadingMore}
              onClick={async () => {
                setLoadingMore(true);
                try {
                  const d = await load(next);
                  setOrders((list) => [...(list ?? []), ...d.invoices]);
                  setNext(d.nextCursor);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setLoadingMore(false);
                }
              }}
            >
              Load more
            </Button>
          )}
        </>
      )}
          </>
        }
      />
    </div>
  );
}

// One order: who, how much, the four steps, and the next step right there.
function OrderCard({ order, onChange, active, onOpen }: { order: InvoiceListItem; onChange: (o: Invoice) => void; active?: boolean; onOpen?: (e: React.MouseEvent) => void }) {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const status = order.orderStatus;
  const delivery = order.fulfillment === "DELIVERY";
  const cancelled = order.status === "CANCELLED";
  const steps: OrderStatus[] = ["NEW", "CONFIRMED", delivery ? "ON_THE_WAY" : "READY_FOR_PICKUP", "COMPLETED"];
  const at = status ? steps.indexOf(status) : -1;
  const next = status && !cancelled ? nextOrderStatus(status, order.fulfillment) : null;
  const items = order._count.items;
  const hi = `Hello${order.customerName ? ` ${order.customerName}` : ""}`;

  const advance = async () => {
    if (!next) return;
    setBusy(true);
    try {
      const { invoice } = await api<{ invoice: Invoice }>(shopPath(`/orders/${order.id}/status`), { method: "POST", auth: true, body: { status: next } });
      onChange(invoice);
      toast(`${order.invoiceRef}: ${orderStatusText(next, order.fulfillment)}`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={cn("relative flex flex-col rounded-3xl bg-white p-4 shadow-soft ring-1 transition hover:shadow-lift", active ? "ring-2 ring-brand-500" : status === "NEW" && !cancelled ? "ring-marigold-300" : "ring-stone-900/5")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {/* The whole card opens the order; the buttons below sit above this link. */}
          <Link href={`/dashboard/sales/${order.id}`} onClick={onOpen} aria-current={active ? "true" : undefined} className="block truncate font-semibold after:absolute after:inset-0 after:rounded-3xl">
            {order.customerName || "Buyer"}
          </Link>
          <p className="truncate font-mono text-[11px] text-stone-400">{order.invoiceRef}</p>
        </div>
        <p className={cn("shrink-0 font-display text-2xl font-bold leading-none tracking-tight tabular [font-stretch:80%]", cancelled && "text-stone-400 line-through")}>{money(order.totalKobo)}</p>
      </div>

      <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-stone-600 [&>svg]:shrink-0">
        {delivery ? <Truck className="size-3.5" /> : <MapPin className="size-3.5" />}
        <span className="min-w-0 truncate">
          {delivery ? `Delivery${order.deliveryZone ? ` to ${order.deliveryZone}` : ""}` : "Pickup"}
          <span className="font-normal text-stone-500"> · {items === 1 ? "1 item" : `${items} items`} · {relativeDay(order.issuedAt)}</span>
        </span>
        {order.status === "PAID" && <span className="ml-auto text-[10px] font-extrabold uppercase tracking-wide text-brand-700">Paid</span>}
      </p>

      {cancelled ? (
        <p className="mt-3 text-sm font-semibold text-stone-400">Cancelled</p>
      ) : (
        status && (
          <>
            <ol className="mt-3 flex gap-1.5" aria-label={`Order progress: ${orderStatusText(status, order.fulfillment)}`}>
              {steps.map((s, i) => (
                <li key={s} className={cn("h-1.5 flex-1 rounded-full", i <= at ? "bg-brand-600" : "bg-stone-200")} />
              ))}
            </ol>
            <p className="mt-1.5 text-xs text-stone-500">
              Now: <span className="font-semibold text-stone-800">{orderStatusText(status, order.fulfillment)}</span>
            </p>
          </>
        )
      )}

      {(next || order.customerPhone) && (
        <div className="relative z-10 mt-auto flex gap-2 pt-3">
          {next && (
            <Button size="sm" className="flex-1" loading={busy} icon={<Check className="size-4" />} onClick={advance}>
              {nextOrderAction(status!, order.fulfillment)}
            </Button>
          )}
          {order.customerPhone && shop && (
            <a
              href={whatsappUrl(order.customerPhone, `${hi}, about your order ${order.invoiceRef} from ${shop.name}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("flex h-10 items-center justify-center rounded-2xl bg-[#25D366] px-4 text-sm font-semibold text-white hover:brightness-95", !next && "flex-1")}
            >
              WhatsApp
            </a>
          )}
        </div>
      )}
    </li>
  );
}
