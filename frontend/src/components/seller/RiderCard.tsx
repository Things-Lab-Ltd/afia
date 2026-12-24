"use client";

import { useEffect, useState } from "react";
import { Bike, Copy, Share2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { localPhone, whatsappUrl } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { DeliveryInfo, Invoice } from "@/lib/types";
import { DeliverySteps } from "@/components/trust/DeliverySteps";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

// Who's taking the order, and the private link the rider uses to update it.
export default function RiderCard({ invoice, onChange }: { invoice: Invoice; onChange: (i: Invoice) => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [delivery, setDelivery] = useState<DeliveryInfo | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ delivery: DeliveryInfo | null }>(shopPath(`/orders/${invoice.id}/delivery`), { auth: true })
      .then((d) => setDelivery(d.delivery))
      .catch(() => setDelivery(null));
  }, [shopPath, invoice.id, invoice.orderStatus]);

  if (delivery === undefined) return null;
  const unpaidOnline = invoice.payOnline && invoice.paidKobo === 0;
  if (unpaidOnline) return null;

  const assign = async () => {
    setBusy(true);
    try {
      const res = await api<{ invoice: Invoice; delivery: DeliveryInfo }>(shopPath(`/orders/${invoice.id}/delivery`), { method: "PUT", auth: true, body: { riderName: name.trim(), riderPhone: phone } });
      setDelivery(res.delivery);
      onChange(res.invoice);
      setEditing(false);
      toast("Rider set. Send them the link.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const message = delivery?.riderLink ? `Hello ${delivery.riderName}, please deliver order ${invoice.invoiceRef}. Open this link for the address and tap when you pick up and deliver:\n${delivery.riderLink}` : "";

  if (!delivery || editing) {
    return (
      <div className="space-y-3 rounded-2xl bg-stone-50 p-3">
        <p className="flex items-center gap-2 text-sm font-semibold"><Bike className="size-4" /> {delivery ? "Change rider" : "Send with a rider"}</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Rider's name"><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Rider's phone"><Input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" /></Field>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" loading={busy} disabled={name.trim().length < 2 || phone.replace(/\D/g, "").length < 10} onClick={assign}>{delivery ? "Change rider" : "Set rider"}</Button>
          {delivery && <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
        </div>
        {delivery && <p className="text-xs text-stone-500">The old rider&apos;s link stops working.</p>}
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-2xl bg-stone-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold"><Bike className="size-4" /> {delivery.riderName} · {localPhone(delivery.riderPhone)}</p>
        {delivery.status !== "DELIVERED" && <button type="button" className="text-sm font-semibold text-brand-800" onClick={() => { setName(delivery.riderName); setPhone(localPhone(delivery.riderPhone)); setEditing(true); }}>Change</button>}
      </div>
      <DeliverySteps status={delivery.status} />
      {delivery.status !== "DELIVERED" && delivery.riderLink && (
        <div className="grid grid-cols-2 gap-2">
          {delivery.riderPhone && (
            <a href={whatsappUrl(delivery.riderPhone, message)} target="_blank" rel="noopener noreferrer" className="flex h-10 items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold ring-1 ring-inset ring-stone-200 hover:bg-stone-50">
              <Share2 className="size-4" /> Send link
            </a>
          )}
          <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard?.writeText(delivery.riderLink!).then(() => toast("Link copied"))}>Copy link</Button>
        </div>
      )}
    </div>
  );
}
