"use client";

import { useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Review } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

const StarRow = ({ n }: { n: number }) => (
  <span className="inline-flex" aria-label={`${n} of 5 stars`}>
    {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`size-4 ${i <= n ? "fill-amber-400 text-amber-400" : "text-stone-300"}`} />)}
  </span>
);

// Reviews from buyers who paid. Replies are public.
export default function ReviewsPage() {
  const { shop, shopPath } = useSeller();
  const [rows, setRows] = useState<Review[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const page = useCallback(
    (cursor?: string) =>
      api<{ reviews: Review[]; nextCursor: string | null }>(shopPath(`/reviews${cursor ? `?cursor=${cursor}` : ""}`), { auth: true }).then((d) => {
        setRows((r) => (cursor && r ? [...r, ...d.reviews] : d.reviews));
        setNext(d.nextCursor);
      }),
    [shopPath]
  );
  useEffect(() => {
    if (shop) page().catch((err) => setError(errorMessage(err)));
  }, [shop, page]);
  if (!shop) return null;
  const visible = rows?.filter((r) => !r.hidden) ?? [];
  const avg = visible.length ? visible.reduce((s, r) => s + r.rating, 0) / visible.length : 0;
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Reviews" subtitle="Only buyers who paid can review you" />
      {!rows ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<Star className="size-7" />} title="No reviews yet" body="After a buyer pays, they can rate your shop from their receipt. Good reviews show on your store." />
      ) : (
        <>
          {visible.length > 0 && rows.length < 20 && (
            <Card className="flex items-center gap-3 p-4">
              <p className="text-3xl font-bold">{avg.toFixed(1)}</p>
              <div>
                <StarRow n={Math.round(avg)} />
                <p className="text-sm text-stone-500">{visible.length} review{visible.length === 1 ? "" : "s"}</p>
              </div>
            </Card>
          )}
          <div className="space-y-3">
            {rows.map((r) => (
              <ReviewCard key={r.id} review={r} onSaved={(u) => setRows((all) => all!.map((x) => (x.id === u.id ? { ...x, ...u } : x)))} />
            ))}
          </div>
          {next && <Button variant="secondary" className="w-full" onClick={() => page(next)}>Show more</Button>}
        </>
      )}
    </div>
  );
}

function ReviewCard({ review, onSaved }: { review: Review; onSaved: (r: Review) => void }) {
  const { shopPath, can } = useSeller();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(review.reply ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { review: r } = await api<{ review: Review }>(shopPath(`/reviews/${review.id}/reply`), { method: "PUT", auth: true, body: { reply: text.trim() } });
      onSaved(r);
      setEditing(false);
      toast("Reply saved");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    // Phones: stacked. Laptop and up: the review on the left, your reply beside it.
    <Card className="space-y-2 p-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-6 md:space-y-0 md:p-5">
      <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <StarRow n={review.rating} />
        <span className="text-xs text-stone-400">{review.author} · {formatDate(review.createdAt)}</span>
      </div>
      {review.hidden && <Badge tone="stone">Hidden by Afia</Badge>}
      {review.body && <p className="text-sm">{review.body}</p>}
      </div>
      <div className="min-w-0 space-y-2">
      {editing ? (
        <>
          <Textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your public reply" />
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={save}>Save reply</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </>
      ) : review.reply ? (
        <div className="flex items-start justify-between gap-3 rounded-xl bg-brand-50 p-3">
          <p className="text-sm text-brand-900"><span className="font-semibold">Your reply:</span> {review.reply}</p>
          {can("review.reply") && <button type="button" className="shrink-0 text-sm font-semibold text-brand-800" onClick={() => setEditing(true)}>Edit</button>}
        </div>
      ) : (
        can("review.reply") && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Reply</Button>
      )}
      </div>
    </Card>
  );
}
