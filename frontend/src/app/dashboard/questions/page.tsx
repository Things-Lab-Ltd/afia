"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EyeOff, MessageCircleQuestion } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Textarea } from "@/components/ui/Field";
import { Pills } from "@/components/ui/Pills";
import { useToast } from "@/components/ui/Toast";

type Q = {
  id: string;
  askerName: string;
  question: string;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
  product: { id: string; name: string; images: { url: string }[] };
};

// Buyers' questions on products. Answers show on the product page for everyone.
export default function QuestionsPage() {
  const { shop, shopPath, can } = useSeller();
  const [status, setStatus] = useState<"open" | "answered">("open");
  const [data, setData] = useState<{ status: string; list: Q[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ questions: Q[] }>(shopPath(`/questions?status=${status}`), { auth: true })
      .then((d) => setData({ status, list: d.questions }))
      .catch((err) => setError(errorMessage(err)));
  }, [shopPath, status]);
  useEffect(() => {
    if (shop && can("question.answer")) load();
  }, [shop, can, load]);

  if (!shop) return null;
  if (!can("question.answer")) return <NoAccess />;
  const list = data?.status === status ? data.list : null;
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Questions" subtitle="What buyers ask about your products" />
      <Pills
        value={status}
        onChange={setStatus}
        options={[
          { value: "open", label: "To answer" },
          { value: "answered", label: "Answered" },
        ]}
        className="max-w-xs"
      />
      {!list ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion className="size-7" />}
          title={status === "open" ? "No questions waiting" : "No answers yet"}
          body="Buyers can ask about a product from its page. Answers help the next buyer too."
        />
      ) : (
        list.map((q) => <QuestionCard key={q.id} q={q} onDone={load} />)
      )}
    </div>
  );
}

function QuestionCard({ q, onDone }: { q: Q; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [text, setText] = useState(q.answer ?? "");
  const [editing, setEditing] = useState(!q.answer);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api(shopPath(`/questions/${q.id}/answer`), { method: "POST", auth: true, body: { answer: text.trim() } });
      toast(q.answer ? "Answer updated" : "Answered. The buyer has been told.");
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const hide = async () => {
    if (!confirm("Hide this question? It won't be shown or answered.")) return;
    try {
      await api(shopPath(`/questions/${q.id}/hide`), { method: "POST", auth: true });
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <Card className="space-y-3 p-4">
      <Link href={`/p/${q.product.id}`} className="flex items-center gap-3">
        <ProductThumb src={q.product.images[0]?.url} name={q.product.name} className="size-10 shrink-0 rounded-lg" />
        <p className="truncate text-sm font-semibold text-stone-600">{q.product.name}</p>
      </Link>
      <div>
        <p className="font-semibold">{q.question}</p>
        <p className="text-xs text-stone-400">
          {q.askerName} · {formatDateTime(q.createdAt)}
        </p>
      </div>
      {editing ? (
        <>
          <Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer (everyone can see it)" aria-label="Your answer" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={busy} disabled={!text.trim()} onClick={send}>
              {q.answer ? "Save answer" : "Answer"}
            </Button>
            {q.answer ? (
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : (
              <Button size="sm" variant="ghost" icon={<EyeOff className="size-4" />} onClick={hide}>
                Hide
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="flex items-start justify-between gap-3 rounded-xl bg-brand-50 p-3">
          <p className="text-sm text-brand-900">{q.answer}</p>
          <button type="button" className="shrink-0 text-sm font-semibold text-brand-800" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}
    </Card>
  );
}
