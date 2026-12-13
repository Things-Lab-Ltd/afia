"use client";

import { useEffect, useState } from "react";
import { Bike, Flag, HandCoins, Phone, Star } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { signInToSave } from "@/lib/buyer";
import { mainUrl } from "@/lib/config";
import { formatDate, formatDateTime, koboToNaira, localPhone, money, nairaToKobo, telUrl } from "@/lib/format";
import { goToPayment } from "@/lib/payments";
import type { Dispute, DisputeReason, PaymentStart, PublicDocument } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, MoneyInput, Select, Textarea } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { DeliverySteps } from "./DeliverySteps";

const REASONS: { value: DisputeReason; label: string }[] = [
  { value: "NOT_RECEIVED", label: "I didn't receive it" },
  { value: "NOT_AS_DESCRIBED", label: "It isn't what was described" },
  { value: "DAMAGED", label: "It arrived damaged" },
  { value: "WRONG_ITEM", label: "I got the wrong item" },
  { value: "OTHER", label: "Something else" },
];

// Under the buyer's order: where the rider is, paying the rest, reviewing, reporting a problem.
export default function OrderExtras({ doc, token }: { doc: PublicDocument; token: string }) {
  const { user } = useAuth();
  const mine = Boolean(user && doc.customerPhone && user.phone === doc.customerPhone);
  const paid = doc.paidKobo ?? (doc.status === "PAID" ? doc.totalKobo : 0);
  const showTrust = doc.status !== "CANCELLED" && paid > 0;
  return (
    <div className="no-print mt-5 space-y-3">
      {doc.delivery && (
        <section className="space-y-3 rounded-[28px] bg-white p-5 shadow-sm">
          <p className="flex items-center gap-2 font-semibold"><Bike className="size-5 text-brand-600" /> Delivery</p>
          <DeliverySteps status={doc.delivery.status} />
          <p className="text-sm text-stone-600">
            {doc.delivery.status === "DELIVERED"
              ? `Delivered ${formatDateTime(doc.delivery.deliveredAt!)} by ${doc.delivery.riderName}.`
              : doc.delivery.status === "PICKED_UP"
                ? `${doc.delivery.riderName} picked it up ${formatDateTime(doc.delivery.pickedUpAt!)} and is on the way.`
                : `${doc.delivery.riderName} will bring it.`}
          </p>
          {doc.delivery.riderPhone && (
            <a href={telUrl(doc.delivery.riderPhone)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
              <Phone className="size-4" /> Call the rider · {localPhone(doc.delivery.riderPhone)}
            </a>
          )}
        </section>
      )}
      {doc.payOnline && doc.status === "UNPAID" && <PayRest doc={doc} token={token} paid={paid} />}
      {showTrust &&
        (mine ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {doc.status === "PAID" && <ReviewButton token={token} shopName={doc.shop.name} />}
            <ProblemButton token={token} />
          </div>
        ) : !user ? (
          <button type="button" onClick={signInToSave} className="w-full text-center text-sm font-semibold text-brand-700">
            Your order? Sign in to review it or report a problem
          </button>
        ) : null)}
    </div>
  );
}

function PayRest({ doc, token, paid }: { doc: PublicDocument; token: string; paid: number }) {
  const left = doc.totalKobo - paid;
  const started = paid > 0;
  const [text, setText] = useState(koboToNaira(left));
  const amount = text.trim() ? nairaToKobo(text) : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const { payment } = await api<{ payment: PaymentStart }>(`/api/public/payments/orders/${encodeURIComponent(token)}`, { method: "POST", body: started && amount ? { amountKobo: amount } : {} });
      goToPayment(payment);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 rounded-[28px] bg-white p-5 shadow-sm">
      <p className="flex items-center gap-2 font-semibold"><HandCoins className="size-5 text-brand-600" /> {started ? "Pay small small" : "Not paid yet"}</p>
      {started ? (
        <>
          <div className="h-3 overflow-hidden rounded-full bg-stone-200">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.round((paid / doc.totalKobo) * 100)}%` }} />
          </div>
          <p className="text-sm text-stone-600">
            {money(paid)} of {money(doc.totalKobo)} paid. {money(left)} left{doc.layawayDueAt ? `, due by ${formatDate(doc.layawayDueAt)}` : ""}.
          </p>
          <Field label="Pay now">
            <MoneyInput value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        </>
      ) : (
        <p className="text-sm text-stone-600">The payment for this order didn&apos;t finish. The shop holds your items for a short time.</p>
      )}
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      <Button className="w-full" loading={busy} disabled={started && (!amount || !Number.isFinite(amount) || amount > left)} onClick={pay}>
        {started ? `Pay ${money(amount ?? 0)}` : "Finish paying"}
      </Button>
    </section>
  );
}

function Stars({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <div className="flex gap-1" role={onChange ? "radiogroup" : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)} aria-label={`${n} star${n > 1 ? "s" : ""}`} className="p-1 disabled:cursor-default">
          <Star className={`size-8 ${n <= value ? "fill-amber-400 text-amber-400" : "text-stone-300"}`} />
        </button>
      ))}
    </div>
  );
}

function ReviewButton({ token, shopName }: { token: string; shopName: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [had, setHad] = useState<{ rating: number; reply: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ review: { rating: number; body: string | null; reply: string | null } | null }>(`/api/me/reviews/${encodeURIComponent(token)}`, { auth: true })
      .then(({ review }) => {
        if (!review) return;
        setHad(review);
        setRating(review.rating);
        setBody(review.body ?? "");
      })
      .catch(() => {});
  }, [token]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/me/reviews", { method: "POST", auth: true, body: { token, rating, ...(body.trim() && { body: body.trim() }) } });
      setHad({ rating, reply: had?.reply ?? null });
      setOpen(false);
      toast("Thanks for your review");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="secondary" icon={<Star className="size-4.5" />} onClick={() => setOpen(true)}>
        {had ? `Your review: ${had.rating}★` : "Review this shop"}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Review ${shopName}`}>
        <div className="space-y-4">
          <Stars value={rating} onChange={setRating} />
          <Field label="What was it like?" optional>
            <Textarea rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Quality, delivery, how the shop treated you" />
          </Field>
          {had?.reply && <p className="rounded-2xl bg-stone-50 p-3 text-sm"><span className="font-semibold">The shop replied:</span> {had.reply}</p>}
          <p className="text-xs text-stone-500">Shown with your first name and initial. Only buyers who paid can review.</p>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
          <Button className="w-full" loading={busy} disabled={!rating} onClick={save}>
            {had ? "Update review" : "Post review"}
          </Button>
        </div>
      </Sheet>
    </>
  );
}

function ProblemButton({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DisputeReason>("NOT_RECEIVED");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const { dispute } = await api<{ dispute: Dispute }>("/api/me/disputes", { method: "POST", auth: true, body: { token, reason, message: message.trim() } });
      window.location.assign(mainUrl(`/account/disputes/${dispute.id}`));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="secondary" icon={<Flag className="size-4.5" />} onClick={() => setOpen(true)}>
        Report a problem
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Report a problem">
        <div className="space-y-4">
          <Field label="What happened?">
            <Select value={reason} onChange={(e) => setReason(e.target.value as DisputeReason)}>
              {REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
          </Field>
          <Field label="Tell the shop">
            <Textarea rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What's wrong, and what would put it right?" />
          </Field>
          <p className="text-xs text-stone-500">The shop has 3 days to reply. If you can&apos;t agree, ask Afia to decide. Money paid online can be refunded to you.</p>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
          <Button className="w-full" loading={busy} disabled={!message.trim()} onClick={send}>Send to the shop</Button>
        </div>
      </Sheet>
    </>
  );
}
