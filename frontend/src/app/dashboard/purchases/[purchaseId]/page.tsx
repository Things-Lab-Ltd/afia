"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Banknote } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, localPhone, money, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { PaymentMethod, Purchase } from "@/lib/types";
import MethodPicker from "@/components/seller/MethodPicker";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Field, MoneyInput } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

export default function PurchaseDetail() {
  const { purchaseId } = useParams<{ purchaseId: string }>();
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<{ purchase: Purchase }>(shopPath(`/purchases/${purchaseId}`), { auth: true })
      .then((d) => setPurchase(d.purchase))
      .catch((err) => toast(errorMessage(err), "error"));
  }, [purchaseId, shopPath, toast]);

  useEffect(() => {
    if (shop) load();
  }, [shop, load]);

  if (!purchase) return <Skeleton className="h-64 max-w-2xl" />;
  const left = purchase.totalKobo - purchase.paidKobo;
  const amountKobo = amount.trim() ? nairaToKobo(amount) : 0;

  const pay = async () => {
    if (!amountKobo || Number.isNaN(amountKobo)) return toast("Enter how much you paid", "error");
    setBusy(true);
    try {
      const d = await api<{ purchase: Purchase }>(shopPath(`/purchases/${purchase.id}/payments`), { method: "POST", auth: true, body: { amountKobo, method } });
      setPurchase(d.purchase);
      setPayOpen(false);
      setAmount("");
      toast("Payment recorded");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl xl:max-w-none">
      <PageHeader title={purchase.ref} subtitle={formatDateTime(purchase.purchasedAt)} back="/dashboard/suppliers" />
      {/* Phones: the summary, then the items. Big screens: the items on the left, the summary beside them. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <Card className="p-5 xl:sticky xl:top-6 xl:order-2">
        <p className="text-sm font-semibold text-stone-500">Bought from</p>
        <p className="text-lg font-bold">{purchase.supplier?.name ?? purchase.supplierName ?? "Open market"}</p>
        {purchase.supplier?.phone && <p className="text-sm text-stone-500">{localPhone(purchase.supplier.phone)}</p>}
        <div className="mt-4 flex items-baseline justify-between">
          <span className="text-stone-600">Total</span>
          <span className="font-display text-2xl font-semibold tabular">{money(purchase.totalKobo)}</span>
        </div>
        {left > 0 ? (
          <p className="mt-1 text-right font-semibold text-red-700 tabular">You owe {money(left)}</p>
        ) : (
          <p className="mt-1 text-right font-semibold text-brand-700">Paid off</p>
        )}
        {left > 0 && (
          <Button className="mt-4 w-full" icon={<Banknote className="size-4.5" />} onClick={() => setPayOpen(true)}>
            Record payment to supplier
          </Button>
        )}
      </Card>
      <div className="min-w-0 space-y-4 xl:order-1">
      <Card className="divide-y divide-dashed divide-stone-200">
        {purchase.items?.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-3 p-4 text-sm tabular">
            <span className="min-w-0 truncate">
              <span className="font-semibold">{i.name}</span>
              <span className="text-stone-500">
                {" "}
                · {i.quantity} × {money(i.unitCostKobo)}
              </span>
            </span>
            <span className="font-bold">{money(i.lineTotalKobo)}</span>
          </div>
        ))}
      </Card>
      {purchase.payments && purchase.payments.length > 0 && (
        <Card className="p-5">
          <h2 className="font-bold">Payments</h2>
          <ul className="mt-2 space-y-1 text-sm text-stone-600">
            {purchase.payments.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 tabular">
                <span>
                  {formatDateTime(p.paidAt)} · {p.method.toLowerCase()}
                </span>
                <span className="font-semibold text-stone-800">{money(p.amountKobo)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {purchase.note && <p className="px-1 text-sm italic text-stone-600">“{purchase.note}”</p>}
      </div>
      </div>

      <Sheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Pay supplier"
        footer={
          <Button size="lg" className="w-full" loading={busy} onClick={pay}>
            Record {amountKobo > 0 && !Number.isNaN(amountKobo) ? money(amountKobo) : "payment"}
          </Button>
        }
      >
        <p className="text-sm text-stone-600 tabular">{money(left)} left to pay.</p>
        <Field label="How much did you pay?" htmlFor="sup-pay" className="mt-3">
          <MoneyInput id="sup-pay" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(left / 100)} />
        </Field>
        <button type="button" onClick={() => setAmount(String(left / 100))} className="mt-2 text-sm font-semibold text-brand-700">
          Pay it all ({money(left)})
        </button>
        <MethodPicker className="mt-4" value={method} onChange={setMethod} />
      </Sheet>
    </div>
  );
}
