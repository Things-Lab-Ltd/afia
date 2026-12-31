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
          "flex size-11 shrink-0 items-center justify-center rounded-2xl font-display text-sm font-semibold",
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

export type RollInvoice = Parameters<typeof InvoiceRow>[0]["invoice"];

// What the sale is at, in one or two words, for the till-roll lines.
export const rollState = (invoice: RollInvoice): { word: string; tone: "paid" | "due" | "off" } => {
  if (invoice.status === "CANCELLED") return { word: "Cancelled", tone: "off" };
  if (invoice.status === "PAID") return { word: "Paid", tone: "paid" };
  if (invoice.source === "STOREFRONT" && invoice.orderStatus) return { word: orderStatusText(invoice.orderStatus, invoice.fulfillment), tone: "due" };
  return { word: invoice.creditAt ? "Owes" : "Unpaid", tone: "due" };
};

const lagosDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" });
const lagosTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
const lagosDate = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
// "10:42" for today, "16 Dec" before that.
export const rollTime = (iso: string) => {
  const d = new Date(iso);
  return lagosDay.format(d) === lagosDay.format(new Date()) ? lagosTime.format(d) : lagosDate.format(d);
};

// One sale as a line on a till roll: time, who, amount, and paid / owes. Tapping opens the sale.
// `clock` always shows the time (the list is already grouped by day); `detail` adds item count and number.
export function RollLine({
  invoice,
  viewerId,
  clock,
  detail,
  active,
  onClick,
}: {
  invoice: RollInvoice & { _count?: { items: number } };
  viewerId?: string;
  clock?: boolean;
  detail?: boolean;
  /** The sale open beside the list (desktop). */
  active?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}) {
  const state = rollState(invoice);
  const by = viewerId && invoice.createdBy && invoice.createdBy.id !== viewerId ? invoice.createdBy.name || "staff" : null;
  // In a day-grouped list the time is when the sale was made, matching its group.
  const when = clock ? invoice.issuedAt : (invoice.paidAt ?? invoice.issuedAt);
  const owed = invoice.status === "UNPAID" && invoice.creditAt && invoice.paidKobo ? invoice.totalKobo - invoice.paidKobo : null;
  const items = invoice._count?.items;
  const ref = invoice.status === "PAID" ? (invoice.receiptRef ?? invoice.invoiceRef) : invoice.invoiceRef;
  return (
    <Link
      href={`/dashboard/sales/${invoice.id}`}
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn("-mx-2 flex items-baseline gap-3 rounded-lg md:gap-6 border-b border-dashed border-stone-200 px-2 py-3 last:border-0", active ? "bg-brand-50 ring-1 ring-brand-200" : "hover:bg-stone-50/80")}
    >
      <span className="w-11 shrink-0 font-mono text-[11px] text-stone-400 tabular">{clock ? lagosTime.format(new Date(when)) : rollTime(when)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          <span className="font-semibold">{invoice.customerName || "Walk-in"}</span>
          {!detail && invoice.source === "STOREFRONT" && <span className="text-sm font-semibold text-brand-700"> · {invoice.fulfillment === "DELIVERY" ? "Delivery" : "Pickup"}</span>}
          {by && <span className="text-sm text-stone-500"> · by {by}</span>}
        </span>
        {/* Second line on phones: what and how. Laptop and PC: these sit in their own columns. */}
        {detail && (
          <span className="block truncate text-xs text-stone-500 md:hidden">
            {items != null && (items === 1 ? "1 item" : `${items} items`)}
            {invoice.source === "STOREFRONT" && <span className="font-semibold text-brand-700"> · {invoice.fulfillment === "DELIVERY" ? "Delivery" : "Pickup"}</span>}
          </span>
        )}
      </span>
      {detail && (
        <>
          <span className="hidden w-24 shrink-0 text-sm text-stone-600 md:block">
            {invoice.source === "STOREFRONT" ? <span className="font-semibold text-brand-700">{invoice.fulfillment === "DELIVERY" ? "Delivery" : "Pickup"}</span> : "In shop"}
          </span>
          <span className="hidden w-20 shrink-0 text-sm text-stone-600 md:block">{items != null && (items === 1 ? "1 item" : `${items} items`)}</span>
          <span className="hidden w-52 shrink-0 truncate font-mono text-xs text-stone-400 xl:block">{ref}</span>
        </>
      )}
      <span className={cn("shrink-0 text-right", detail && "md:w-36")}>
        <span className={cn("font-bold tabular", state.tone === "off" && "text-stone-400 line-through")}>{money(invoice.totalKobo)}</span>
        <span className={cn("ml-1.5 text-[10px] font-extrabold uppercase tracking-wide", state.tone === "paid" ? "text-brand-700" : state.tone === "due" ? "text-marigold-700" : "text-stone-400")}>
          {state.word}
        </span>
        {owed != null && <span className="block text-[11px] font-semibold text-marigold-700 tabular">{money(owed)} left</span>}
      </span>
    </Link>
  );
}
