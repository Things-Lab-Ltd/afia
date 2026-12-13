"use client";

import { useEffect, useState } from "react";
import { BellPlus, BellRing, MessageCircleQuestion } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { signInToSave } from "@/lib/buyer";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

const personal = (auth: ReturnType<typeof useAuth>) => (auth.onShopPhone ? null : auth.user);

// "Tell me when it's back" for a sold-out product or option.
export function StockAlertButton({ productId, variantId }: { productId: string; variantId: string | null }) {
  const auth = useAuth();
  const user = personal(auth);
  const toast = useToast();
  const key = variantId ?? "";
  const [watching, setWatching] = useState<{ productId: string; keys: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api<{ watching: string[] }>(`/api/me/stock-alerts/${productId}`, { auth: true })
      .then((d) => !cancelled && setWatching({ productId, keys: d.watching }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, productId]);
  const on = watching?.productId === productId && watching.keys.includes(key);
  const query = variantId ? `?variantId=${variantId}` : "";

  const toggle = async () => {
    if (auth.onShopPhone) return toast("Use your own phone for alerts", "error");
    if (!user) return signInToSave();
    setBusy(true);
    try {
      await api(`/api/me/stock-alerts/${productId}${query}`, { method: on ? "DELETE" : "PUT", auth: true });
      setWatching({ productId, keys: on ? (watching?.keys ?? []).filter((k) => k !== key) : [...(watching?.keys ?? []), key] });
      toast(on ? "Alert removed" : "We'll tell you when it's back");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={on ? "soft" : "secondary"} size="lg" className="w-full" loading={busy} icon={on ? <BellRing className="size-5" /> : <BellPlus className="size-5" />} onClick={toggle}>
      {on ? "We'll tell you when it's back" : "Tell me when it's back"}
    </Button>
  );
}

type Question = { id: string; askerName: string; question: string; answer: string; createdAt: string; answeredAt: string };

// Buyers' questions with the shop's answers, and a box to ask one.
export function ProductQuestions({ productId }: { productId: string }) {
  const auth = useAuth();
  const user = personal(auth);
  const toast = useToast();
  const [data, setData] = useState<{ productId: string; questions: Question[]; total: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api<{ questions: Question[]; total: number }>(`/api/public/products/${productId}/questions`)
      .then((d) => !cancelled && setData({ productId, ...d }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [productId]);
  const list = data?.productId === productId ? data : null;

  const send = async () => {
    setBusy(true);
    try {
      await api("/api/me/questions", { method: "POST", auth: true, body: { productId, question: text.trim() } });
      setText("");
      setAsking(false);
      setSent(true);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 font-bold">
        <MessageCircleQuestion className="size-5 text-stone-400" /> Questions{list && list.total > 0 ? ` (${list.total})` : ""}
      </h2>
      {list && list.questions.length > 0 && (
        <ul className="mb-3 space-y-3">
          {list.questions.map((q) => (
            <li key={q.id} className="rounded-2xl bg-stone-50 p-3">
              <p className="font-semibold">{q.question}</p>
              <p className="mt-1 text-stone-700">{q.answer}</p>
              <p className="mt-1 text-xs text-stone-400">
                Asked by {q.askerName} · {formatDate(q.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {sent ? (
        <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-900">Sent. You&apos;ll get an alert when the shop answers.</p>
      ) : asking ? (
        <div className="space-y-2">
          <Textarea rows={2} maxLength={500} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Does it come in other colours?" aria-label="Your question" />
          <div className="flex gap-2">
            <Button loading={busy} disabled={text.trim().length < 3} onClick={send}>
              Send question
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-stone-500">Questions and answers are public. Your first name is shown.</p>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => (auth.onShopPhone ? toast("Use your own phone to ask", "error") : user ? setAsking(true) : signInToSave())}>
          Ask the shop a question
        </Button>
      )}
    </section>
  );
}
