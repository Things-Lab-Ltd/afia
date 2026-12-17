"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Clock } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, money } from "@/lib/format";
import type { MarketRequest } from "@/lib/types";
import MarketResponses from "@/components/market/MarketResponses";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";

export default function MarketRequestPage() {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-80" />}>
      <RequestView />
    </Suspense>
  );
}

function RequestView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const [req, setReq] = useState<MarketRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const load = useCallback(() => api<{ request: MarketRequest }>(`/api/me/market/${id}`, { auth: true }).then((d) => setReq(d.request)), [id]);
  useEffect(() => {
    load().catch((err) => setError(errorMessage(err)));
  }, [load]);
  const sent = params.get("sent");
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-3">
        <Link href="/account?tab=requests" className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft" aria-label="Back">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Ask the market</p>
          <h1 className="truncate font-display text-[34px] font-bold leading-none tracking-tight [font-stretch:80%]">Your request</h1>
        </div>
      </header>
      {!req ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-60" />
      ) : (
        <>
          <Card className="space-y-2 p-4">
            <div className="flex items-start gap-2">
              <p className="flex-1 font-semibold">“{req.text}”</p>
              <Badge tone={req.status === "OPEN" ? "green" : "stone"}>{req.status === "OPEN" ? "Open" : "Closed"}</Badge>
            </div>
            <p className="text-sm text-stone-500">
              {[req.area, req.maxPriceKobo ? `up to ${money(req.maxPriceKobo)}` : null, `asked ${formatDateTime(req.createdAt)}`].filter(Boolean).join(" · ")}
            </p>
            {sent != null && <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-800">{Number(sent) ? `Sent to ${sent} shop${sent === "1" ? "" : "s"} that sell something like it. We'll tell you when they answer.` : "No shop on Afia lists anything like it yet. We've kept your request open in case one does."}</p>}
          </Card>
          {req.responses.length ? (
            <MarketResponses responses={req.responses} ask={req.text} />
          ) : (
            <EmptyState icon={<Clock className="size-7" />} title="No answers yet" body="Shops usually answer within a few hours. Requests stay open for 3 days." />
          )}
          {req.status === "OPEN" && (
            <Button
              variant="secondary"
              className="w-full"
              loading={closing}
              onClick={async () => {
                setClosing(true);
                await api(`/api/me/market/${req.id}/close`, { method: "POST", auth: true }).catch(() => {});
                await load().catch(() => {});
                setClosing(false);
              }}
            >
              I found it, close this request
            </Button>
          )}
        </>
      )}
    </main>
  );
}
