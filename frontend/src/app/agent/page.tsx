"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, MapPin, Plus, ShieldAlert, Store } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import type { AgentSummary } from "@/lib/types";
import Logo from "@/components/brand/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";

// Field agent home: shops signed up, which are trading, commission, and coverage by area.
export default function AgentHome() {
  const [data, setData] = useState<AgentSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<AgentSummary>("/api/agent/me", { auth: true }).then(setData).catch((err) => setError(errorMessage(err)));
  }, []);
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-2">
        <Logo className="text-2xl" />
        <span className="rounded-md bg-brand-100 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-brand-800">Agent</span>
      </header>
      {!data ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-60" />
      ) : !data.isAgent || !data.totals ? (
        <EmptyState icon={<ShieldAlert className="size-7" />} title="For Afia field agents" body="Ask the Afia team to add you as an agent." action={<ButtonLink href="/dashboard">Go to my shop</ButtonLink>} />
      ) : (
        <>
          {!data.agent?.active && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">Your agent account is paused. Talk to the Afia team.</p>}
          <div className="grid grid-cols-3 gap-2">
            <Card className="p-3 text-center"><p className="text-2xl font-bold">{data.totals.shops}</p><p className="text-xs text-stone-500">shops signed up</p></Card>
            <Card className="p-3 text-center"><p className="text-2xl font-bold text-brand-700">{data.totals.qualified}</p><p className="text-xs text-stone-500">trading</p></Card>
            <Card className="p-3 text-center"><p className="text-lg font-bold">{money(data.totals.owedKobo)}</p><p className="text-xs text-stone-500">to be paid</p></Card>
          </div>
          <p className="text-sm text-stone-500">
            You earn {money(data.agent!.commissionKobo)} for each shop that makes 10 paid sales on 3 different days. Paid so far: {money(data.totals.paidKobo)}.
          </p>
          {data.agent?.active && (
            <ButtonLink href="/agent/new" className="w-full" icon={<Plus className="size-4.5" />}>
              Sign up a shop
            </ButtonLink>
          )}
          {data.areas && data.areas.length > 0 && (
            <Card className="p-4">
              <p className="mb-2 flex items-center gap-1.5 font-semibold"><MapPin className="size-4 text-stone-400" /> Your coverage</p>
              <div className="flex flex-wrap gap-1.5">
                {data.areas.map((a) => <Badge key={a.area} tone="stone">{a.area} · {a.count}</Badge>)}
              </div>
            </Card>
          )}
          {!data.shops?.length ? (
            <EmptyState icon={<Store className="size-7" />} title="No shops yet" body="Sign up your first trader. Their phone gets a code: that's them agreeing." />
          ) : (
            <Card className="divide-y divide-stone-100">
              {data.shops.map((s) => (
                <Link key={s.id} href={`/s/${s.slug}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate font-semibold">{s.name}{s.status === "VERIFIED" && <BadgeCheck className="size-4 text-brand-600" />}</p>
                    <p className="text-xs text-stone-500">{[s.area, `since ${formatDate(s.createdAt)}`, `${s.sales} paid sale${s.sales === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                  </div>
                  {s.commission ? <Badge tone={s.commission.status === "PAID" ? "stone" : "green"}>{s.commission.status === "PAID" ? "Paid" : money(s.commission.amountKobo)}</Badge> : s.status === "SUSPENDED" ? <Badge tone="red">Suspended</Badge> : <Badge tone="amber">Not yet</Badge>}
                </Link>
              ))}
            </Card>
          )}
        </>
      )}
    </main>
  );
}
