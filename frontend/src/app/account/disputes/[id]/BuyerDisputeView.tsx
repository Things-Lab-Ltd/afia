"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Dispute } from "@/lib/types";
import DisputeThread from "@/components/trust/DisputeThread";
import { Skeleton } from "@/components/ui/Display";

export default function BuyerDisputeView() {
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useAuth();
  const router = useRouter();
  const [dispute, setDispute] = useState<Dispute | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(`/account/disputes/${id}`)}`);
  }, [loading, user, router, id]);
  useEffect(() => {
    if (!user) return;
    api<{ dispute: Dispute }>(`/api/me/disputes/${encodeURIComponent(id)}`, { auth: true })
      .then((d) => setDispute(d.dispute))
      .catch((err) => setError(errorMessage(err)));
  }, [user, id]);

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-3">
        <Link href="/account?tab=problems" className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft" aria-label="Back">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Problem with an order</p>
          <h1 className="truncate font-display text-[34px] font-bold leading-none tracking-tight [font-stretch:80%]">{dispute ? dispute.shop.name : "Your order"}</h1>
        </div>
      </header>
      {error ? (
        <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>
      ) : !dispute ? (
        <Skeleton className="h-80 rounded-3xl" />
      ) : (
        <DisputeThread dispute={dispute} side="BUYER" path={`/api/me/disputes/${dispute.id}`} onChange={setDispute} />
      )}
    </main>
  );
}
