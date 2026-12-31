"use client";

import { useEffect, useState } from "react";
import { Flag, ShieldCheck, Star, Users } from "lucide-react";
import { api, errorMessage, getAccessToken } from "@/lib/api";
import { signInToSave } from "@/lib/buyer";
import { formatDate } from "@/lib/format";
import type { PublicShop, Review } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, Select, Textarea } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

const chip = "flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ring-1 ring-inset ring-[var(--st-line)]";

// "Verified seller" (owner's ID checked) and the star rating, which opens the reviews.
export function TrustBadges({ shop, preview }: { shop: PublicShop; preview?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {shop.verifiedSeller && (
        <span className={chip} title="Afia checked the owner's ID">
          <ShieldCheck className="size-4 text-[var(--st-accent)]" /> Verified seller
        </span>
      )}
      {shop.rating && (
        <button type="button" disabled={preview} onClick={() => setOpen(true)} className={chip}>
          <Star className="size-4 fill-amber-400 text-amber-400" /> {shop.rating.average.toFixed(1)} <span className="font-normal opacity-70">({shop.rating.count})</span>
        </button>
      )}
      {shop.followers ? (
        <span className={chip}>
          <Users className="size-4 text-[var(--st-accent)]" /> {shop.followers.toLocaleString("en-NG")} followers
        </span>
      ) : null}
      {open && <ReviewsSheet slug={shop.slug} name={shop.name} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReviewsSheet({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const [rows, setRows] = useState<Review[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = (cursor?: string) =>
    api<{ reviews: Review[]; nextCursor: string | null }>(`/api/public/shops/${encodeURIComponent(slug)}/reviews${cursor ? `?cursor=${cursor}` : ""}`)
      .then((d) => {
        setRows((r) => (cursor && r ? [...r, ...d.reviews] : d.reviews));
        setNext(d.nextCursor);
      })
      .catch((err) => setError(errorMessage(err)));
  // The sheet mounts only while open: load the first page then.
  useEffect(() => {
    api<{ reviews: Review[]; nextCursor: string | null }>(`/api/public/shops/${encodeURIComponent(slug)}/reviews`)
      .then((d) => {
        setRows(d.reviews);
        setNext(d.nextCursor);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [slug]);
  return (
    <Sheet open onClose={onClose} title={`Reviews of ${name}`}>
      <div className="space-y-3">
        <p className="text-xs text-stone-500">Only buyers who paid can review.</p>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {!rows && !error && <p className="text-sm text-stone-500">Loading…</p>}
        {rows?.map((r) => (
          <div key={r.id} className="space-y-1 rounded-2xl bg-stone-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex">{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`size-4 ${i <= r.rating ? "fill-amber-400 text-amber-400" : "text-stone-300"}`} />)}</span>
              <span className="text-xs text-stone-400">{r.author} · {formatDate(r.createdAt)}</span>
            </div>
            {r.body && <p className="text-sm">{r.body}</p>}
            {r.reply && <p className="rounded-xl bg-white p-2 text-sm"><span className="font-semibold">Shop:</span> {r.reply}</p>}
          </div>
        ))}
        {next && <Button variant="secondary" className="w-full" onClick={() => load(next)}>Show more</Button>}
      </div>
    </Sheet>
  );
}

const REPORT_REASONS = [
  { value: "SCAM", label: "Took money, didn't deliver / scam" },
  { value: "FAKE_PRODUCTS", label: "Fake or counterfeit products" },
  { value: "NOT_DELIVERED", label: "Never delivered my order" },
  { value: "PROHIBITED_ITEMS", label: "Selling banned items" },
  { value: "ABUSIVE", label: "Abusive or threatening" },
  { value: "OTHER", label: "Something else" },
];

// "Report this shop" for Afia to review. The shop never sees who reported.
export function ReportShop({ slug }: { slug: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("SCAM");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => (getAccessToken() ? setOpen(true) : signInToSave());
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/me/reports", { method: "POST", auth: true, body: { slug, reason, ...(details.trim() && { details: details.trim() }) } });
      setOpen(false);
      toast("Thanks. Afia will look into it.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={start} className="inline-flex items-center gap-1 font-semibold">
        <Flag className="size-3.5" /> Report this shop
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Report this shop">
        <div className="space-y-4">
          <Field label="What's wrong?">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              {REPORT_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
          </Field>
          <Field label="Details" optional>
            <Textarea rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What happened, when, order number if any" />
          </Field>
          <p className="text-xs text-stone-500">Afia reviews every report. The shop isn&apos;t told who reported. For a problem with one order, use Report a problem on your order instead.</p>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
          <Button className="w-full" loading={busy} onClick={send}>Send report</Button>
        </div>
      </Sheet>
    </>
  );
}
