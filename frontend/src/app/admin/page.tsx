"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import FitAmount from "@/components/ui/FitAmount";
import type { AdminShopRow as Row, AdminStats } from "@/lib/types";
import AdminShopRow from "@/components/admin/AdminShopRow";
import { Card, EmptyState, Skeleton } from "@/components/ui/Display";

export default function AdminOverview() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [queue, setQueue] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<AdminStats>("/api/admin/stats", { auth: true }),
      api<{ shops: Row[] }>("/api/admin/shops?queue=1&limit=5", { auth: true }),
    ])
      .then(([s, q]) => {
        setStats(s);
        setQueue(q.shops);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>;

  const tiles = stats
    ? [
        { label: "Shops", value: stats.shops.total, sub: `${stats.shops.physical} physical · ${stats.shops.online} online` },
        { label: "New this week", value: stats.newShopsThisWeek, sub: "shops" },
        { label: "Verified", value: stats.shops.verified, sub: `${stats.shops.suspended} suspended` },
        { label: "Waiting for check", value: stats.verificationQueue, sub: "physical shops", href: "/admin/shops?queue=1" },
        { label: "Sales today", value: money(stats.sales.today.salesKobo), sub: `${stats.sales.today.count} receipts` },
        { label: "Sales this week", value: money(stats.sales.week.salesKobo), sub: `${stats.sales.week.count} receipts` },
        { label: "Users", value: stats.users, sub: `${stats.activeStaff} active staff` },
        { label: "Products", value: stats.products, sub: `${money(stats.sales.allTime.salesKobo)} sold all time` },
      ]
    : [];

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Overview</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!stats
          ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)
          : tiles.map((t) => {
              const body = (
                <Card className="h-full p-4">
                  <p className="text-sm font-medium text-stone-500">{t.label}</p>
                  <FitAmount className="mt-1" max="1.5rem">{String(t.value)}</FitAmount>
                  <p className="truncate text-xs text-stone-500">{t.sub}</p>
                </Card>
              );
              return t.href ? (
                <Link key={t.label} href={t.href} className="block transition hover:-translate-y-0.5">
                  {body}
                </Link>
              ) : (
                <div key={t.label}>{body}</div>
              );
            })}
      </div>

      <Card>
        <div className="flex items-center justify-between p-4 pb-2">
          <h2 className="text-lg font-bold">Next in the verification queue</h2>
          <Link href="/admin/shops?queue=1" className="flex items-center gap-1 text-sm font-semibold text-brand-700">
            See all <ArrowRight className="size-4" />
          </Link>
        </div>
        {queue === null ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : queue.length === 0 ? (
          <EmptyState icon={<ShieldCheck className="size-7" />} title="Queue is clear" body="Every physical shop has been checked." />
        ) : (
          <div className="divide-y divide-stone-100">
            {queue.map((s) => (
              <AdminShopRow key={s.id} shop={s} />
            ))}
          </div>
        )}
      </Card>

      <MapSearches />
    </div>
  );
}

type Searches = { top: { term: string; count: number; notFound: number }[]; notFound: { term: string; count: number }[] };

// What people search for on the map. "Found nothing" is a list of shops and products to bring on.
function MapSearches() {
  const [data, setData] = useState<Searches | null>(null);
  useEffect(() => {
    api<Searches>("/api/admin/searches?days=30", { auth: true })
      .then(setData)
      .catch(() => setData({ top: [], notFound: [] }));
  }, []);
  const list = (rows: { term: string; count: number }[], empty: string) =>
    rows.length === 0 ? (
      <p className="text-sm text-stone-500">{empty}</p>
    ) : (
      <ol className="space-y-1.5">
        {rows.slice(0, 15).map((r) => (
          <li key={r.term} className="flex justify-between gap-3 text-sm">
            <span className="truncate">“{r.term}”</span>
            <span className="font-bold tabular">{r.count}</span>
          </li>
        ))}
      </ol>
    );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Card className="p-4">
        <h2 className="mb-2 text-lg font-bold">Top map searches · 30 days</h2>
        {data ? list(data.top, "No searches yet.") : <Skeleton className="h-32" />}
      </Card>
      <Card className="p-4">
        <h2 className="mb-2 text-lg font-bold">Searched, found nothing</h2>
        {data ? list(data.notFound, "Every search found something.") : <Skeleton className="h-32" />}
      </Card>
    </div>
  );
}
