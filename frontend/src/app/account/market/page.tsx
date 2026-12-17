"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Megaphone } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { nairaToKobo } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Field, Input, MoneyInput, Textarea } from "@/components/ui/Field";

export default function AskMarketPage() {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-80" />}>
      <AskMarket />
    </Suspense>
  );
}

// "Who has it?": the buyer describes what they want; nearby shops that sell it answer.
function AskMarket() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [text, setText] = useState(params.get("ask") ?? "");
  const [area, setArea] = useState("");
  const [max, setMax] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  const located = params.has("lat") && Number.isFinite(lat) && Number.isFinite(lng);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(`/account/market?${params.toString()}`)}`);
  }, [loading, user, router, params]);
  if (!user) return null;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = {
        text: text.trim(),
        ...(area.trim() && { area: area.trim() }),
        ...(max.trim() && { maxPriceKobo: nairaToKobo(max) }),
        ...(located && { latitude: lat, longitude: lng }),
      };
      const r = await api<{ id: string; notified: number }>("/api/me/market", { method: "POST", auth: true, body });
      router.replace(`/account/market/${r.id}?sent=${r.notified}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-3">
        <Link href="/account?tab=requests" className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft" aria-label="Back">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Your account</p>
          <h1 className="truncate font-display text-[34px] font-bold leading-none tracking-tight [font-stretch:80%]">Ask the market</h1>
        </div>
      </header>
      <Card className="space-y-4 p-4">
        <p className="flex gap-2 text-sm text-stone-600">
          <Megaphone className="size-5 shrink-0 text-brand-700" />
          Tell shops what you&apos;re looking for. Shops {located ? "near you" : "in Enugu"} that sell it will answer with a price. Your phone number isn&apos;t shared.
        </p>
        <Field label="What are you looking for?" htmlFor="ask-text">
          <Textarea id="ask-text" rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. HP laptop charger 65W, or size 42 black Clarks shoes" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Area" optional htmlFor="ask-area">
            <Input id="ask-area" maxLength={80} value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. New Haven" />
          </Field>
          <Field label="Budget" optional htmlFor="ask-max">
            <MoneyInput id="ask-max" value={max} onChange={(e) => setMax(e.target.value)} placeholder="Up to" />
          </Field>
        </div>
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Button className="w-full" loading={busy} disabled={text.trim().length < 3} onClick={send}>
          Ask shops
        </Button>
      </Card>
    </main>
  );
}
