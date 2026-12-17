import { CheckCircle2, MapPin, Phone } from "lucide-react";
import { orderStatusText } from "@/lib/orders";
import { formatDate, formatDateTime, localPhone, locationLine, money, nearLandmark, paymentWord } from "@/lib/format";
import type { PublicDocument } from "@/lib/types";
import { Avatar } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import Logo from "@/components/brand/Logo";

// The printable invoice / receipt. Used by the seller's detail screen and the public link.
export default function DocumentView({ doc }: { doc: PublicDocument }) {
  const isReceipt = doc.status === "PAID";
  const cancelled = doc.status === "CANCELLED";
  const order = doc.source === "STOREFRONT";
  const where = [locationLine(doc.shop), doc.shop.landmark && nearLandmark(doc.shop.landmark).replace(/^Near/, "near")].filter(Boolean).join(" · ");

  return (
    <article className="relative overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-stone-900/5 print:rounded-none print:shadow-none print:ring-0">
      <div className={cn("h-2", isReceipt ? "bg-brand-600" : cancelled ? "bg-stone-300" : "bg-marigold-400")} />
      {cancelled && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 rounded-2xl border-4 border-red-300 px-6 py-2 font-display text-4xl font-semibold uppercase tracking-widest text-red-300">
            Cancelled
          </span>
        </div>
      )}
      <div className="p-6 sm:p-9">
        <header className="flex min-w-0 items-center gap-3">
          <Avatar name={doc.shop.name} src={doc.shop.logoUrl} className="size-14 text-xl" />
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-semibold">{doc.shop.name}</p>
            <p className="flex items-center gap-1 text-sm text-stone-500">
              <Phone className="size-3.5" /> {localPhone(doc.shop.phone)}
            </p>
          </div>
        </header>
        {/* Kind and number on their own row: the number is long and must never be cut off. */}
        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-y border-stone-100 py-3">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-stone-400">{isReceipt ? "Receipt" : order ? "Order" : "Invoice"}</p>
          <p className="font-display text-lg font-semibold tracking-wide tabular">{isReceipt ? doc.receiptRef : doc.invoiceRef}</p>
        </div>

        {order && doc.orderStatus && !cancelled && (
          <OrderTracker status={doc.orderStatus} fulfillment={doc.fulfillment} zone={doc.deliveryZone} holdUntil={doc.holdUntil} />
        )}

        {isReceipt && (
          <div className="mt-6 flex items-center gap-3 rounded-2xl bg-brand-50 p-4 text-brand-800">
            <CheckCircle2 className="size-6 shrink-0" />
            <div>
              <p className="font-bold">{doc.paymentMethod === "ONLINE" ? "Paid online" : `Paid ${doc.paymentMethod ? `by ${paymentWord(doc.paymentMethod)}` : ""}`}</p>
              {doc.paidAt && <p className="text-sm">{formatDateTime(doc.paidAt)}</p>}
            </div>
          </div>
        )}

        <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="font-semibold text-stone-400">Billed to</p>
            <p className="mt-0.5 font-semibold">{doc.customerName || "Walk-in customer"}</p>
            {doc.customerPhone && <p className="text-stone-500">{localPhone(doc.customerPhone)}</p>}
          </div>
          <div className="text-right">
            <p className="font-semibold text-stone-400">Issued</p>
            <p className="mt-0.5 font-semibold">{formatDate(doc.issuedAt)}</p>
            {!isReceipt && doc.dueAt && <p className="text-stone-500">Due {formatDate(doc.dueAt)}</p>}
            {isReceipt && <p className="text-stone-500">For {doc.source === "STOREFRONT" ? "order" : "invoice"} {doc.invoiceRef}</p>}
          </div>
        </div>

        <table className="mt-7 w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs font-semibold uppercase tracking-wide text-stone-400">
              <th className="pb-2 font-semibold">Item</th>
              <th className="pb-2 text-center font-semibold">Qty</th>
              <th className="pb-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {doc.items.map((item, i) => (
              <tr key={i} className="border-b border-stone-100 align-top">
                <td className="py-3 pr-2">
                  <p className="font-semibold">{item.description}</p>
                  <p className="text-stone-500 tabular">{money(item.unitPriceKobo)} each</p>
                </td>
                <td className="py-3 text-center tabular">{item.quantity}</td>
                <td className="py-3 text-right font-semibold tabular">{money(item.lineTotalKobo)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-4 max-w-64 space-y-1.5 text-sm tabular">
          <Row label="Subtotal" value={money(doc.subtotalKobo)} />
          {doc.discountKobo > 0 && <Row label="Discount" value={`− ${money(doc.discountKobo)}`} />}
          {doc.deliveryKobo > 0 && <Row label="Delivery" value={money(doc.deliveryKobo)} />}
          <div className="flex items-baseline justify-between border-t border-stone-200 pt-2">
            <dt className="font-bold">{isReceipt ? "Total paid" : "Total due"}</dt>
            <dd className="font-display text-2xl font-semibold">{money(doc.totalKobo)}</dd>
          </div>
          {/* Credit sale, part paid: what's been paid and what's left. */}
          {!isReceipt && !cancelled && (doc.paidKobo ?? 0) > 0 && (
            <>
              <Row label="Paid so far" value={`− ${money(doc.paidKobo!)}`} />
              <div className="flex items-baseline justify-between pt-1">
                <dt className="font-bold">Balance</dt>
                <dd className="text-lg font-bold">{money(doc.totalKobo - doc.paidKobo!)}</dd>
              </div>
            </>
          )}
        </dl>

        {doc.note && (
          <div className="mt-6 rounded-2xl bg-stone-50 p-4 text-sm">
            <p className="font-semibold text-stone-500">Note</p>
            <p className="mt-0.5 whitespace-pre-line">{doc.note}</p>
          </div>
        )}

        <footer className="mt-8 border-t border-dashed border-stone-200 pt-5 text-center text-sm text-stone-500">
          {where && (
            <p className="flex items-center justify-center gap-1">
              <MapPin className="size-3.5 shrink-0" /> {where}
            </p>
          )}
          {doc.servedBy && <p className="mt-2">Served by {doc.servedBy}</p>}
          <p className="mt-2">{isReceipt ? "Thank you for your patronage!" : "Thank you for your business."}</p>
          <p className="mt-3 text-xs text-stone-400">
            Made with <Logo />
          </p>
        </footer>
      </div>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-stone-500">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

// Where the order is, as steps: sent, confirmed, ready / on the way, collected / delivered.
// Worded so it reads right to both the shopper and the seller (who sees the same document).
function OrderTracker({
  status,
  fulfillment,
  zone,
  holdUntil,
}: {
  status: NonNullable<PublicDocument["orderStatus"]>;
  fulfillment: PublicDocument["fulfillment"];
  zone: PublicDocument["deliveryZone"];
  holdUntil: PublicDocument["holdUntil"];
}) {
  const delivery = fulfillment === "DELIVERY";
  const steps = ["NEW", "CONFIRMED", delivery ? "ON_THE_WAY" : "READY_FOR_PICKUP", "COMPLETED"] as const;
  const at = steps.indexOf(status as (typeof steps)[number]);
  const words = { NEW: "Sent", CONFIRMED: "Confirmed", ON_THE_WAY: "On the way", READY_FOR_PICKUP: "Ready", COMPLETED: orderStatusText("COMPLETED", fulfillment) };
  const next = {
    NEW: "Waiting for the shop to confirm.",
    CONFIRMED: delivery ? "The shop is getting it ready to send." : "The shop is getting it ready.",
    ON_THE_WAY: "It's on the way.",
    READY_FOR_PICKUP: "It's ready. Collect it at the shop.",
    COMPLETED: delivery ? "Delivered. All done." : "Collected. All done.",
  }[status];

  return (
    <section aria-label="Order progress" className="mt-6 rounded-2xl bg-stone-50 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-bold">{next}</p>
        <p className="shrink-0 text-xs font-semibold text-stone-500">{delivery ? `Delivery${zone ? ` · ${zone}` : ""}` : "Pickup"}</p>
      </div>
      <ol className="mt-4 grid grid-cols-4 gap-1.5">
        {steps.map((step, i) => (
          <li key={step} aria-current={i === at ? "step" : undefined}>
            <span className={cn("block h-1.5 rounded-full", i <= at ? "bg-brand-600" : "bg-stone-200")} />
            <span className={cn("mt-1.5 block truncate text-xs", i === at ? "font-bold text-ink" : i < at ? "text-stone-600" : "text-stone-400")}>{words[step]}</span>
          </li>
        ))}
      </ol>
      {holdUntil && status !== "COMPLETED" && <p className="mt-3 text-sm text-stone-600">Kept aside for you until {formatDateTime(holdUntil)}</p>}
    </section>
  );
}
