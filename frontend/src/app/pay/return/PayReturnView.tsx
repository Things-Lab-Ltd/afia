"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { storeUrl } from "@/lib/config";
import { formatDate, money, whatsappUrl } from "@/lib/format";
import { goToPayment } from "@/lib/payments";
import type { PaymentResult, PaymentStart } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Display";

// Where the buyer lands after paying. The server checks with the payment provider; we only show what it says.
export default function PayReturnView() {
  const params = useSearchParams();
  // Ours, Paystack's names for it, or Bachs's checkout id (the server finds the payment by either).
  const reference = params.get("reference") || params.get("trxref") || params.get("checkout_id") || "";
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!reference) return;
    let stop = false;
    let tries = 0;
    const check = async () => {
      try {
        const { payment } = await api<{ payment: PaymentResult }>(`/api/public/payments/${encodeURIComponent(reference)}`);
        if (stop) return;
        setResult(payment);
        // Still pending (bank transfers can take a minute): ask again for about two minutes.
        if (payment.status === "PENDING") {
          if (++tries < 40) setTimeout(check, 3000);
          else setGaveUp(true);
        }
      } catch (err) {
        if (!stop) setError(errorMessage(err));
      }
    };
    check();
    return () => {
      stop = true;
    };
  }, [reference]);

  const retry = async () => {
    if (!result) return;
    setRetrying(true);
    try {
      const { payment } = await api<{ payment: PaymentStart }>(`/api/public/payments/orders/${encodeURIComponent(result.order.publicToken)}`, { method: "POST", body: {} });
      goToPayment(payment);
    } catch (err) {
      setError(errorMessage(err));
      setRetrying(false);
    }
  };

  if (!reference) return <Shell><EmptyState icon={<XCircle className="size-7" />} title="No payment to show" body="Open the link from your order instead." /></Shell>;
  if (error && !result) return <Shell><EmptyState icon={<XCircle className="size-7" />} title="Couldn't check the payment" body={error} /></Shell>;
  if (!result) return <Shell><Loader2 className="mx-auto size-10 animate-spin text-brand-600" /><p className="text-center text-stone-600">Checking your payment…</p></Shell>;

  const { order } = result;
  const left = order.totalKobo - order.paidKobo;
  const orderLink = `/i/${order.publicToken}`;
  const store = storeUrl(order.shop);
  if (result.status === "SUCCESS") {
    return (
      <Shell>
        <CheckCircle2 className="mx-auto size-14 text-brand-600" />
        <h1 className="text-center text-2xl font-bold">{left > 0 ? `${money(result.amountKobo)} paid` : `Order ${order.number} paid`}</h1>
        <p className="text-center text-stone-600">
          {left > 0
            ? `${money(left)} is left to pay${order.layawayDueAt ? ` by ${formatDate(order.layawayDueAt)}` : ""}. ${order.shop.name} is keeping it for you; pay the rest from your order page.`
            : `${order.shop.name} has your order and will get it ready. Keep your receipt.`}
        </p>
        <ButtonLink href={orderLink} className="w-full">{left > 0 ? "See your order" : "See your receipt"}</ButtonLink>
        {order.shop.whatsapp && (
          <a href={whatsappUrl(order.shop.whatsapp, `Hello ${order.shop.name}, I just paid for order ${order.number} on Afia.`)} target="_blank" rel="noopener noreferrer" className="block text-center text-sm font-semibold text-brand-700">
            Message the shop on WhatsApp
          </a>
        )}
        <a href={store} className="block text-center text-sm font-semibold text-stone-600">Back to {order.shop.name}</a>
      </Shell>
    );
  }
  if (result.status === "PENDING") {
    return (
      <Shell>
        {gaveUp ? <Clock className="mx-auto size-14 text-amber-500" /> : <Loader2 className="mx-auto size-12 animate-spin text-brand-600" />}
        <h1 className="text-center text-2xl font-bold">{gaveUp ? "Still waiting for the bank" : "Confirming your payment…"}</h1>
        <p className="text-center text-stone-600">
          {gaveUp ? "If money left your account, it will show on your order once the bank confirms. Don't pay again yet." : "This can take a moment for bank transfers. Don't close this page."}
        </p>
        <ButtonLink href={orderLink} variant="secondary" className="w-full">See your order</ButtonLink>
      </Shell>
    );
  }
  return (
    <Shell>
      <XCircle className="mx-auto size-14 text-red-500" />
      <h1 className="text-center text-2xl font-bold">Payment didn&apos;t go through</h1>
      <p className="text-center text-stone-600">No money was taken. You can try again; the shop is holding your items for a few minutes.</p>
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      {order.status === "UNPAID" && (
        <Button className="w-full" loading={retrying} onClick={retry}>
          Try again · {money(result.amountKobo)}
        </Button>
      )}
      <a href={store} className="block text-center text-sm font-semibold text-stone-600">Back to {order.shop.name}</a>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-stone-100 to-canvas p-6">
      <div className="w-full max-w-sm space-y-4 rounded-[28px] bg-white p-6 shadow-sm">{children}</div>
    </main>
  );
}
