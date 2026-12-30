"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { saveBuyer, savedBuyer } from "@/lib/cart";
import { money, nairaToKobo } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Field, Input, Stepper, Textarea } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import type { PublicOffer } from "@/lib/types";

// "Make an offer" on a negotiable product. The seller answers; the buyer follows the offer link.
export default function OfferSheet({
  open,
  onClose,
  productId,
  variantId,
  itemName,
  listKobo,
  maxQty,
}: {
  open: boolean;
  onClose: () => void;
  productId: string;
  variantId: string | null;
  itemName: string;
  listKobo: number | null;
  maxQty: number;
}) {
  const router = useRouter();
  const [buyer, setBuyer] = useState(savedBuyer);
  const [amount, setAmount] = useState("");
  const [qty, setQty] = useState(1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kobo = nairaToKobo(amount);
  const valid = Number.isFinite(kobo) && kobo > 0;

  const send = async () => {
    setError(null);
    if (!valid) return setError("Enter the price you'd like to pay for one.");
    setBusy(true);
    try {
      const { offer } = await api<{ offer: PublicOffer }>(`/api/public/products/${productId}/offers`, {
        method: "POST",
        body: { ...(variantId && { variantId }), quantity: qty, amountKobo: kobo, buyer: { name: buyer.name, phone: buyer.phone }, ...(message.trim() && { message: message.trim() }) },
      });
      saveBuyer(buyer);
      router.push(`/o/${offer.token}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Make an offer"
      footer={
        <Button className="w-full" size="lg" loading={busy} onClick={send}>
          Send offer{valid ? ` · ${money(kobo * qty)}` : ""}
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          {itemName}
          {listKobo != null && <> · listed at {money(listKobo)}</>}
        </p>
        <div className="flex items-end gap-3">
          <Field label="Your price for one (₦)" htmlFor="offer-amount" className="flex-1">
            <Input id="offer-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ""))} placeholder="e.g. 18,000" />
          </Field>
          <Field label="How many">
            <Stepper value={qty} min={1} max={Math.max(1, Math.min(999, maxQty))} onChange={setQty} />
          </Field>
        </div>
        <Field label="Your name" htmlFor="offer-name">
          <Input id="offer-name" autoComplete="name" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
        </Field>
        <Field label="Phone number" htmlFor="offer-phone" hint="The seller may call you about it">
          <Input id="offer-phone" type="tel" autoComplete="tel" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} />
        </Field>
        <Field label="Message" htmlFor="offer-msg" optional>
          <Textarea id="offer-msg" rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        {error && <p className="text-sm font-medium text-red-700">{error}</p>}
      </div>
    </Sheet>
  );
}
