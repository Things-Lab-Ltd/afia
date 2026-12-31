"use client";

import { useApi, useSetApiData } from "@/lib/query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Banknote, Ban, Check, CreditCard, FileDown, Landmark, Link2, Loader2, Printer, Share2 } from "lucide-react";
import { downloadDocumentPdf } from "@/lib/documentPdf";
import { ApiError, api, errorMessage } from "@/lib/api";
import { formatDateTime, money, nairaToKobo, whatsappUrl, paymentWord } from "@/lib/format";
import { nextOrderStatus } from "@/lib/orders";

import { useSeller } from "@/lib/seller";
import TransferAccountPick from "@/components/seller/TransferAccountPick";
import type { Invoice, PaymentMethod, PublicDocument } from "@/lib/types";
import DocumentView from "@/components/docs/DocumentView";
import { bluetoothPrintingSupported, printBytes } from "@/lib/btPrinter";
import { receiptBytes } from "@/lib/escpos";
import OrderPanel from "@/components/seller/OrderPanel";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Display";
import FitAmount from "@/components/ui/FitAmount";
import { Field, MoneyInput, Textarea } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const METHODS: { value: PaymentMethod; label: string; icon: React.ReactNode }[] = [
  { value: "CASH", label: "Cash", icon: <Banknote className="size-5" /> },
  { value: "TRANSFER", label: "Transfer", icon: <Landmark className="size-5" /> },
  { value: "POS", label: "POS", icon: <CreditCard className="size-5" /> },
];

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
    <path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm8.4-18.2A11.8 11.8 0 0 0 1.7 17.8L0 24l6.3-1.7A11.8 11.8 0 0 0 24 12c0-3.2-1.2-6.1-3.6-8.4z" />
  </svg>
);

// `id` + `embedded`: shown in the side pane of the Sales or Orders list on desktop, without the page header.
export default function InvoiceDetail({ id, embedded }: { id?: string; embedded?: boolean } = {}) {
  const params = useParams<{ invoiceId: string }>();
  const invoiceId = id ?? params.invoiceId;
  const isNew = useSearchParams().get("new") === "1";
  const toast = useToast();
  const [pdfBusy, setPdfBusy] = useState(false);
  const { shop, shopPath, can } = useSeller();
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [toShopAccount, setToShopAccount] = useState(true);
  const [shortages, setShortages] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  // Part payment on a credit sale.
  const [partOpen, setPartOpen] = useState(false);
  const [partAmount, setPartAmount] = useState("");
  const base = shopPath(`/invoices/${invoiceId}`);
  const q = useApi<{ invoice: Invoice }>(shop && base);
  const invoice = q.data?.invoice ?? null;
  const error = q.error ? errorMessage(q.error) : null;
  // A change saved here shows at once; the sales list and home refresh on their own.
  const setData = useSetApiData();
  const setInvoice = (updated: Invoice) => setData(base, { invoice: updated });

  if (error && !invoice) return <p className="rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>;
  if (!invoice || !shop) {
    return (
      <div className="max-w-2xl space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-[480px]" />
      </div>
    );
  }

  const isReceipt = invoice.status === "PAID";
  const onCredit = invoice.status === "UNPAID" && Boolean(invoice.creditAt);
  // An online order with a step still to take: that step (in the order panel) is the one green button.
  const orderStep = invoice.source === "STOREFRONT" && invoice.status !== "CANCELLED" && invoice.orderStatus ? nextOrderStatus(invoice.orderStatus, invoice.fulfillment) : null;
  const leftKobo = invoice.totalKobo - invoice.paidKobo;
  const title = isReceipt
    ? `Receipt ${invoice.receiptRef}`
    : invoice.source === "STOREFRONT"
      ? `Order ${invoice.invoiceRef}`
      : `Invoice ${invoice.invoiceRef}`;
  const link = `${window.location.origin}/i/${invoice.publicToken}`;
  const message = onCredit
    ? `Hi${invoice.customerName ? ` ${invoice.customerName}` : ""}, a gentle reminder from ${shop.name}: ${money(leftKobo)} is still owing on ${invoice.invoiceRef}. Details: ${link}. Thank you!`
    : isReceipt
    ? `Hi${invoice.customerName ? ` ${invoice.customerName}` : ""}, thanks for buying from ${shop.name}. Here's your receipt for ${money(invoice.totalKobo)}: ${link}`
    : `Hi${invoice.customerName ? ` ${invoice.customerName}` : ""}, here's your invoice from ${shop.name} for ${money(invoice.totalKobo)}: ${link}`;
  const waNumber = invoice.customerPhone?.replace(/^\+/, "");

  const doc: PublicDocument = { ...invoice, shop, servedBy: invoice.createdBy?.name ?? null };
  const canCancel = can("sale.cancel");
  const people = [
    invoice.createdBy && `Recorded by ${personName(invoice.createdBy)}`,
    invoice.paidBy && invoice.paidBy.id !== invoice.createdBy?.id && `marked paid by ${personName(invoice.paidBy)}`,
    invoice.approvedBy && `approved by ${personName(invoice.approvedBy)}`,
    invoice.cancelledBy && `cancelled by ${personName(invoice.cancelledBy)}`,
  ].filter(Boolean);

  const pay = async (force = false) => {
    setBusy(true);
    try {
      const d = await api<{ invoice: Invoice }>(`${base}/pay`, { method: "POST", auth: true, body: { method, force, toShopAccount: method === "TRANSFER" && Boolean(shop?.shopAccount) && toShopAccount } });
      setInvoice(d.invoice);
      setPayOpen(false);
      setShortages(null);
      toast("Marked as paid. Receipt ready.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.errors) setShortages(err.errors);
      else toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const partKobo = partAmount.trim() ? nairaToKobo(partAmount) : 0;
  const recordPart = async () => {
    if (!partKobo || Number.isNaN(partKobo)) return toast("Enter how much they paid", "error");
    if (partKobo > leftKobo) return toast(`That's more than the ${money(leftKobo)} left`, "error");
    setBusy(true);
    try {
      const d = await api<{ invoice: Invoice }>(`${base}/payments`, { method: "POST", auth: true, body: { amountKobo: partKobo, method } });
      setInvoice(d.invoice);
      setPartOpen(false);
      setPartAmount("");
      toast(d.invoice.status === "PAID" ? "Paid in full. Receipt ready." : `Recorded. ${money(d.invoice.totalKobo - d.invoice.paidKobo)} left.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const needsTransferCheck = isReceipt && invoice.paymentMethod === "TRANSFER" && !invoice.transferConfirmedAt;
  const confirmTransfer = async () => {
    setBusy(true);
    try {
      const d = await api<{ invoice: Invoice }>(`${base}/confirm-transfer`, { method: "POST", auth: true });
      setInvoice(d.invoice);
      toast("Transfer confirmed");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  // Staff can't cancel; they ask, and the owner or a manager decides.
  const askToCancel = async () => {
    setBusy(true);
    try {
      await api(`/api/shops/${shop.id}/approvals`, {
        method: "POST",
        auth: true,
        body: { type: "CANCEL_SALE", invoiceId: invoice.id, note: cancelReason.trim() },
      });
      setCancelOpen(false);
      setCancelReason("");
      toast("Cancel request sent to the owner");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const d = await api<{ invoice: Invoice }>(`${base}/cancel`, { method: "POST", auth: true });
      setInvoice(d.invoice);
      setCancelOpen(false);
      toast(isReceipt ? "Sale cancelled. Stock returned." : "Invoice cancelled");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("@container", embedded ? "" : "max-w-2xl pb-28 sm:pb-8 lg:max-w-none")}>
      <div className="no-print">
        {embedded ? (
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{invoice.customerName || "Walk-in customer"}</p>
              <h2 className="mt-1 break-words font-display text-[1.9rem] font-semibold leading-[1.08] tracking-tight text-ink">{title}</h2>
            </div>
            <Link href={`/dashboard/sales/${invoice.id}`} className="shrink-0 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 shadow-soft ring-1 ring-stone-900/5">
              Full page
            </Link>
          </div>
        ) : (
          <PageHeader title={title} subtitle={invoice.customerName || "Walk-in customer"} back="/dashboard/sales" />
        )}
        {isNew && (
          <div className="mb-4 flex animate-pop items-center gap-3 rounded-3xl bg-brand-700 p-4 text-white">
            <span className="flex size-10 items-center justify-center rounded-full bg-white/15">
              <Check className="size-5" />
            </span>
            <div>
              <p className="font-bold">{isReceipt ? "Sale recorded" : "Invoice created"}</p>
              <p className="text-sm text-brand-100">{isReceipt ? "Stock has been updated. Send the receipt to your customer." : "Send it to your customer. Mark it paid when the money comes in."}</p>
            </div>
          </div>
        )}

      </div>

      {/* Desktop: the receipt on the left, what to do with it on the right. Phones: actions first, then the receipt. */}
      <div className="@min-[52rem]:grid @min-[52rem]:grid-cols-[minmax(0,1fr)_23rem] @min-[52rem]:items-start @min-[52rem]:gap-8">
      <aside className="no-print @min-[52rem]:sticky @min-[52rem]:top-6 @min-[52rem]:col-start-2 @min-[52rem]:row-start-1">
        <div className={cn("mb-4 rounded-3xl bg-brand-950 p-5 text-white", embedded ? "block" : "hidden @min-[52rem]:block")}>
          <p className={cn("text-[11px] font-bold uppercase tracking-[0.16em]", invoice.status === "PAID" ? "text-brand-200" : invoice.status === "CANCELLED" ? "text-stone-400" : "text-marigold-400")}>
            {invoice.status === "PAID" ? `Paid${invoice.paymentMethod ? ` · ${paymentWord(invoice.paymentMethod)}` : ""}` : invoice.status === "CANCELLED" ? "Cancelled" : onCredit ? "Owes" : "Waiting to be paid"}
          </p>
          <FitAmount className={cn("mt-2 leading-none tracking-tight", invoice.status === "CANCELLED" && "text-stone-400 line-through")} max="3rem">
            {money(invoice.totalKobo)}
          </FitAmount>
          {onCredit && <p className="mt-2 text-sm font-semibold text-marigold-400 tabular">{money(leftKobo)} left to pay</p>}
          <p className="mt-2 text-sm text-brand-200">{formatDateTime(invoice.paidAt ?? invoice.issuedAt)}</p>
        </div>
        {invoice.source === "STOREFRONT" && <OrderPanel invoice={invoice} onChange={setInvoice} />}

        <div className="mb-4 grid grid-cols-3 gap-2">
          <a
            href={waNumber ? whatsappUrl(`+${waNumber}`, message) : `https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-2xl py-3 text-sm font-semibold transition",
              orderStep ? "bg-white text-ink shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50 [&>svg]:text-[#25D366]" : "bg-[#25D366] text-white hover:brightness-95"
            )}
          >
            <WhatsAppIcon /> WhatsApp
          </a>
          <button
            type="button"
            onClick={async () => {
              if (navigator.share) await navigator.share({ title, text: message, url: link }).catch(() => {});
              else {
                await navigator.clipboard.writeText(link);
                toast("Link copied");
              }
            }}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-sm font-semibold shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50"
          >
            {typeof navigator !== "undefined" && "share" in navigator ? <Share2 className="size-5" /> : <Link2 className="size-5" />} Share
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={async () => {
              setPdfBusy(true);
              try {
                await downloadDocumentPdf(invoice.publicToken);
              } catch (err) {
                toast((err as Error).message, "error");
              } finally {
                setPdfBusy(false);
              }
            }}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-sm font-semibold shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50 disabled:opacity-60"
          >
            {pdfBusy ? <Loader2 className="size-5 animate-spin" /> : <FileDown className="size-5" />} {pdfBusy ? "Preparing…" : "Download PDF"}
          </button>
          {bluetoothPrintingSupported() && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const name = await printBytes(receiptBytes(doc, { link }));
                  toast(`Sent to ${name}`);
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Couldn't print", "error");
                }
              }}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-sm font-semibold shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50"
            >
              <Printer className="size-5" /> Bluetooth printer
            </button>
          )}
        </div>

      {people.length > 0 && <p className="no-print mb-3 px-1 text-sm text-stone-500">{people.join(" · ")}</p>}

      {needsTransferCheck && (
        <div
          className={cn(
            "no-print mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-3 ring-1",
            invoice.toShopAccount ? "bg-stone-50 ring-stone-200" : "bg-marigold-50 ring-marigold-300"
          )}
        >
          <p className={cn("min-w-0 flex-1 basis-56 text-sm font-semibold", invoice.toShopAccount ? "text-stone-700" : "text-marigold-700")}>
            {invoice.toShopAccount
              ? "Waiting for the transfer to land in your Afia account. It confirms by itself when it does."
              : "Bank transfer to your own account, not confirmed yet. Check the money arrived."}
          </p>
          {invoice.toShopAccount && can("sale.confirmTransfer") && (
            <Link href="/dashboard/payments" className="text-sm font-semibold text-brand-700 underline underline-offset-2">
              Money came in? Match it
            </Link>
          )}
          {!invoice.toShopAccount && can("sale.confirmTransfer") && (
            <Button size="sm" loading={busy} icon={<Check className="size-4" />} onClick={confirmTransfer}>
              Money received
            </Button>
          )}
        </div>
      )}
      {invoice.transferConfirmedAt && invoice.transferConfirmedBy && (
        <p className="no-print mb-3 px-1 text-sm font-semibold text-brand-700">
          ✓ Transfer confirmed by {personName(invoice.transferConfirmedBy)}
        </p>
      )}

      {invoice.creditAt && (invoice.payments?.length || onCredit) ? (
        <div className="no-print mb-3 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">{onCredit ? "Sold on credit" : "Credit sale, paid off"}</p>
            {onCredit && <p className="font-bold text-red-700 tabular">{money(leftKobo)} owing</p>}
          </div>
          {invoice.payments && invoice.payments.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-stone-600">
              {invoice.payments.map((p) => (
                <li key={p.id} className="flex justify-between gap-2 tabular">
                  <span>
                    {formatDateTime(p.receivedAt)} · {paymentWord(p.method)}
                    {p.receivedBy ? ` · ${personName(p.receivedBy)}` : ""}
                  </span>
                  <span className="font-semibold text-stone-800">{money(p.amountKobo)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}


      {invoice.status !== "CANCELLED" && (
        <div className="no-print pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-lg sm:static sm:mb-5 sm:border-0 sm:bg-transparent @min-[52rem]:mb-0 @min-[52rem]:mt-4">
          <div className="mx-auto flex max-w-2xl gap-2 p-3 sm:p-0 @min-[52rem]:flex-col-reverse">
            <Button
              variant={canCancel ? "danger" : "secondary"}
              icon={<Ban className="size-4" />}
              onClick={() => setCancelOpen(true)}
              className={cn(isReceipt ? "flex-1 sm:flex-none" : "", "@min-[52rem]:w-full")}
            >
              {canCancel ? (isReceipt ? "Cancel sale" : "Cancel") : "Ask to cancel"}
            </Button>
            {onCredit && can("sale.pay") ? (
              <Button className="flex-1 @min-[52rem]:w-full @min-[52rem]:flex-none" size="lg" icon={<Banknote className="size-5" />} onClick={() => setPartOpen(true)}>
                Record payment
              </Button>
            ) : (
              !isReceipt &&
              can("sale.pay") && (
                <Button
                  variant={orderStep ? "secondary" : "primary"}
                  className="flex-1 @min-[52rem]:w-full @min-[52rem]:flex-none" size="lg" icon={<Check className="size-5" />} onClick={() => setPayOpen(true)}>
                  Mark as paid · {money(invoice.totalKobo)}
                </Button>
              )
            )}
          </div>
        </div>
      )}

      </aside>
      <div className="@min-[52rem]:col-start-1 @min-[52rem]:row-start-1">
        <DocumentView doc={doc} />
      </div>
      </div>

      <Sheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="How did they pay?"
        footer={
          <Button size="lg" className="w-full" loading={busy} onClick={() => pay(false)}>
            Confirm {money(invoice.totalKobo)} received
          </Button>
        }
      >
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => setMethod(m.value)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-2xl py-4 text-sm font-semibold ring-1 transition",
                method === m.value ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500" : "text-stone-600 ring-stone-200"
              )}
            >
              {m.icon}
              {m.label}
            </button>
          ))}
        </div>
        {method === "TRANSFER" && shop?.shopAccount && (
          <TransferAccountPick
            value={toShopAccount}
            onChange={setToShopAccount}
            account={shop.shopAccount}
            labels={{ title: "Which account did they send it to?", afia: "Afia shop account", afiaHint: "confirms by itself", own: "My own account", ownHint: "You check the money arrived" }}
          />
        )}
        <p className="mt-4 text-sm text-stone-500">This turns the invoice into a receipt and takes the items out of stock.</p>
      </Sheet>

      <Sheet
        open={partOpen}
        onClose={() => setPartOpen(false)}
        title="Money received"
        footer={
          <Button size="lg" className="w-full" loading={busy} onClick={recordPart}>
            Record {partKobo > 0 && !Number.isNaN(partKobo) ? money(partKobo) : "payment"}
          </Button>
        }
      >
        <p className="text-sm text-stone-600 tabular">{money(leftKobo)} left to pay.</p>
        <Field label="How much did they pay?" htmlFor="part-amount" className="mt-3">
          <MoneyInput id="part-amount" value={partAmount} onChange={(e) => setPartAmount(e.target.value)} placeholder={String(leftKobo / 100)} />
        </Field>
        <button type="button" onClick={() => setPartAmount(String(leftKobo / 100))} className="mt-2 text-sm font-semibold text-brand-700">
          They paid it all ({money(leftKobo)})
        </button>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => setMethod(m.value)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-2xl py-4 text-sm font-semibold ring-1 transition",
                method === m.value ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500" : "text-stone-600 ring-stone-200"
              )}
            >
              {m.icon}
              {m.label}
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet
        open={shortages != null}
        onClose={() => setShortages(null)}
        title="Not enough in stock"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setShortages(null)}>
              Go back
            </Button>
            <Button className="flex-1" loading={busy} onClick={() => pay(true)}>
              Mark paid anyway
            </Button>
          </div>
        }
      >
        <ul className="space-y-2">
          {shortages?.map((s) => (
            <li key={s} className="rounded-2xl bg-marigold-50 px-4 py-3 text-sm font-medium text-marigold-700">
              {s}
            </li>
          ))}
        </ul>
      </Sheet>

      <Sheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={canCancel ? (isReceipt ? "Cancel this sale?" : "Cancel this invoice?") : "Ask the owner to cancel"}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setCancelOpen(false)}>
              Keep it
            </Button>
            {canCancel ? (
              <Button variant="danger" className="flex-1" loading={busy} onClick={cancel}>
                {isReceipt ? "Cancel sale" : "Cancel invoice"}
              </Button>
            ) : (
              <Button className="flex-1" loading={busy} disabled={cancelReason.trim().length < 3} onClick={askToCancel}>
                Send request
              </Button>
            )}
          </div>
        }
      >
        {canCancel ? (
          <p className="text-stone-600">
            {isReceipt
              ? "Use this for refunds or mistakes. The items go back into stock and the sale is removed from your totals. The receipt link will show it as cancelled."
              : "The customer's link will show it as cancelled. This can't be undone."}
          </p>
        ) : (
          <Field label="Why should it be cancelled?" htmlFor="cancel-reason" hint="The owner sees this before deciding.">
            <Textarea
              id="cancel-reason"
              rows={3}
              maxLength={300}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Customer returned the shoes, wrong size"
            />
          </Field>
        )}
      </Sheet>
    </div>
  );
}

const personName = (p: { name: string | null; phone: string | null; email?: string | null }) => p.name || p.phone?.replace(/^\+234/, "0") || p.email || "Someone";
