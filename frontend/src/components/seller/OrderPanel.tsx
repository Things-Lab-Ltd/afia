"use client";

import { useState } from "react";
import { Check, Clock, MapPin, MessageSquare, Phone, Truck, BadgePercent, CreditCard } from "lucide-react";
import RiderCard from "./RiderCard";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, money, telUrl, whatsappUrl } from "@/lib/format";
import { nextOrderAction, nextOrderStatus, orderStatusText } from "@/lib/orders";
import { useSeller } from "@/lib/seller";
import type { Invoice, OrderStatus } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

// A storefront order: where it's at, how it reaches the buyer, and the next step.
export default function OrderPanel({ invoice, onChange }: { invoice: Invoice; onChange: (i: Invoice) => void }) {
  const { shop, shopPath, can } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!invoice.orderStatus || !shop) return null;
  const status = invoice.orderStatus;
  const delivery = invoice.fulfillment === "DELIVERY";
  const cancelled = invoice.status === "CANCELLED";
  const next = cancelled ? null : nextOrderStatus(status, invoice.fulfillment);
  const steps: OrderStatus[] = ["NEW", "CONFIRMED", delivery ? "ON_THE_WAY" : "READY_FOR_PICKUP", "COMPLETED"];
  const at = steps.indexOf(status);
  const label = invoice.invoiceRef;
  const phone = invoice.customerPhone;
  const tellBuyer = (s: OrderStatus) =>
    ({
      NEW: `Hello${invoice.customerName ? ` ${invoice.customerName}` : ""}, we got your order ${label} from ${shop.name}.`,
      CONFIRMED: `Hello${invoice.customerName ? ` ${invoice.customerName}` : ""}, ${shop.name} has confirmed your order ${label} (${money(invoice.totalKobo)}).`,
      ON_THE_WAY: `Hello${invoice.customerName ? ` ${invoice.customerName}` : ""}, your order ${label} from ${shop.name} is on the way.`,
      READY_FOR_PICKUP: `Hello${invoice.customerName ? ` ${invoice.customerName}` : ""}, your order ${label} is ready to pick up at ${shop.name}.`,
      COMPLETED: `Thank you for buying from ${shop.name}!`,
    })[s];

  const advance = async () => {
    if (!next) return;
    setBusy(true);
    try {
      const { invoice: updated } = await api<{ invoice: Invoice }>(shopPath(`/orders/${invoice.id}/status`), { method: "POST", auth: true, body: { status: next } });
      onChange(updated);
      toast(`${label}: ${orderStatusText(next, invoice.fulfillment)}`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-4 space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Online order {label}</p>
          <p className="font-bold">{cancelled ? "Cancelled" : orderStatusText(status, invoice.fulfillment)}</p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">
          {delivery ? <Truck className="size-4" /> : <MapPin className="size-4" />} {delivery ? "Delivery" : "Pickup"}
        </span>
      </div>

      {!cancelled && (
        <ol className="flex gap-1.5" aria-label="Order progress">
          {steps.map((s, i) => (
            <li key={s} className="flex-1">
              <div className={cn("h-1.5 rounded-full", i <= at ? "bg-brand-600" : "bg-stone-200")} />
              <p className={cn("mt-1 text-[11px] font-semibold", i <= at ? "text-brand-800" : "text-stone-400")}>{orderStatusText(s, invoice.fulfillment)}</p>
            </li>
          ))}
        </ol>
      )}

      <dl className="space-y-2 text-sm">
        {delivery && (
          <div className="flex gap-2">
            <dt className="sr-only">Deliver to</dt>
            <MapPin className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <dd>
              {invoice.deliveryZone && <span className="font-semibold">{invoice.deliveryZone} · </span>}
              {invoice.deliveryAddress}
              {!invoice.deliveryZone && <span className="block text-stone-500">No delivery area chosen: agree the fee with the buyer.</span>}
            </dd>
          </div>
        )}
        {invoice.payOnline && (
          <div className="flex gap-2">
            <CreditCard className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <dd>
              {invoice.status === "PAID" ? (
                <span className="font-semibold text-brand-800">Paid online · {money(invoice.totalKobo)}</span>
              ) : (
                <>
                  <span className="font-semibold">Pay small small:</span> {money(invoice.paidKobo)} of {money(invoice.totalKobo)} paid
                  {invoice.layawayDueAt && <span className="block text-stone-500">Rest due by {formatDateTime(invoice.layawayDueAt)}. Keep it for them; hand it over when fully paid.</span>}
                </>
              )}
            </dd>
          </div>
        )}
        {invoice.holdUntil && (
          <div className="flex gap-2">
            <Clock className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <dd>
              Keep aside until <span className="font-semibold">{formatDateTime(invoice.holdUntil)}</span>
            </dd>
          </div>
        )}
        {invoice.buyerNote && (
          <div className="flex gap-2">
            <MessageSquare className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <dd className="italic">“{invoice.buyerNote}”</dd>
          </div>
        )}
        {(invoice.discountCode || invoice.offerId) && (
          <div className="flex gap-2">
            <BadgePercent className="mt-0.5 size-4 shrink-0 text-stone-400" />
            <dd>{[invoice.discountCode && `Code ${invoice.discountCode}`, invoice.offerId && "Bought at an agreed offer price"].filter(Boolean).join(" · ")}</dd>
          </div>
        )}
      </dl>

      {phone && (
        <div className="grid grid-cols-2 gap-2">
          <a href={telUrl(phone)} className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-stone-100 text-sm font-semibold">
            <Phone className="size-4" /> Call buyer
          </a>
          <a href={whatsappUrl(phone, tellBuyer(status))} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#25D366] text-sm font-semibold text-white">
            WhatsApp buyer
          </a>
        </div>
      )}

      {delivery && !cancelled && can("order.manage") && <RiderCard invoice={invoice} onChange={onChange} />}

      {next && can("order.manage") && (
        <Button className="w-full" size="lg" loading={busy} icon={<Check className="size-5" />} onClick={advance}>
          {nextOrderAction(status, invoice.fulfillment)}
        </Button>
      )}
      {invoice.status === "UNPAID" && !cancelled && !invoice.payOnline && <p className="text-xs text-stone-500">Stock goes out when you mark it paid (e.g. cash on delivery).</p>}
    </Card>
  );
}
