import Link from "next/link";
import { money, relativeDay } from "@/lib/format";
import { orderStatusText } from "@/lib/orders";
import type { InvoiceStatus, OrderStatus, Person } from "@/lib/types";
import { Badge } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";

export const STATUS_BADGE: Record<InvoiceStatus, { label: string; tone: "green" | "amber" | "stone" }> = {
  PAID: { label: "Paid", tone: "green" },
  UNPAID: { label: "Unpaid", tone: "amber" },
  CANCELLED: { label: "Cancelled", tone: "stone" },
};

export default function InvoiceRow({
  invoice,
  viewerId,
}: {
  invoice: {
    id: string;
    number: number;
    receiptNumber: number | null;
    // Numbers people see, e.g. IK7QM26121314012 and RK7QM26121314004 (given by the server).
    invoiceRef: string;
    receiptRef: string | null;
    status: InvoiceStatus;
    totalKobo: number;
    customerName: string | null;
    issuedAt: string;
    paidAt: string | null;
    creditAt?: string | null;
    paidKobo?: number;
    createdBy?: Person | null;
    source?: "POS" | "STOREFRONT";
    orderStatus?: OrderStatus | null;
    fulfillment?: "PICKUP" | "DELIVERY" | null;
  };
  /** When set, sales recorded by someone else show "by <name>". */
  viewerId?: string;
}) {
  const owing = invoice.status === "UNPAID" && Boolean(invoice.creditAt);
  const order = invoice.source === "STOREFRONT" && invoice.orderStatus;
  // An order still in progress shows where it's at; once paid or cancelled, the usual badge.
  const s =
    order && invoice.status === "UNPAID" && invoice.orderStatus
      ? { label: orderStatusText(invoice.orderStatus, invoice.fulfillment), tone: invoice.orderStatus === "NEW" ? ("amber" as const) : ("green" as const) }
      : owing
        ? { label: `Owing ${money(invoice.totalKobo - (invoice.paidKobo ?? 0))}`, tone: "amber" as const }
        : STATUS_BADGE[invoice.status];
  const by = viewerId && invoice.createdBy && invoice.createdBy.id !== viewerId ? invoice.createdBy.name || "staff" : null;
  return (
    <Link href={`/dashboard/sales/${invoice.id}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 transition hover:bg-stone-50">
      <div
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-2xl font-display text-sm font-bold",
          invoice.status === "PAID" ? "bg-brand-50 text-brand-700" : invoice.status === "UNPAID" ? "bg-marigold-50 text-marigold-700" : "bg-stone-100 text-stone-400"
        )}
      >
        {(invoice.customerName || "W").charAt(0).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{invoice.customerName || "Walk-in customer"}</p>
        <p className="truncate text-sm text-stone-500">
          {relativeDay(invoice.paidAt ?? invoice.issuedAt)}
          {order && <span className="font-semibold text-brand-700"> · {invoice.fulfillment === "DELIVERY" ? "Delivery" : "Pickup"}</span>}
          {by && <span className="font-semibold text-stone-600"> · by {by}</span>}
        </p>
        {/* The number on its own line: it's long, and it's what people read out or search for. */}
        <p className="truncate text-xs font-medium tracking-wide text-stone-400 tabular">
          {invoice.status === "PAID" ? (invoice.receiptRef ?? invoice.invoiceRef) : invoice.invoiceRef}
        </p>
      </div>
      <div className="text-right">
        <p className={cn("font-bold tabular", invoice.status === "CANCELLED" && "text-stone-400 line-through")}>{money(invoice.totalKobo)}</p>
        <Badge tone={s.tone} className="mt-1">
          {s.label}
        </Badge>
      </div>
    </Link>
  );
}
