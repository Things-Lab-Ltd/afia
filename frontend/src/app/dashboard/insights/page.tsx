"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Eye, MapPinned, MessageCircle, MousePointerClick, Phone, Share2 } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { useApi } from "@/lib/query";
import { bucket, change, grainFor } from "@/lib/reportRange";
import { ChartCard } from "@/components/charts/ChartCard";
import { CHART, Donut, Spark, TrendChart } from "@/components/charts/Charts";
import { useSeller } from "@/lib/seller";
import NoAccess from "@/components/seller/NoAccess";
import NearbyDemand from "@/components/seller/NearbyDemand";
import { ProductThumb, Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import { cn } from "@/components/ui/cn";

type Kind = "STORE_VIEW" | "PRODUCT_VIEW" | "WHATSAPP_TAP" | "CALL_TAP" | "DIRECTIONS_TAP" | "SHARE" | "SEARCH";
interface Insights {
  days: number;
  totals: Partial<Record<Kind, number>>;
  previous: Partial<Record<Kind, number>>;
  series: { day: string; views: number }[];
  topProducts: { id: string; name: string; image: string | null; views: number }[];
  topSearches: { term: string; count: number }[];
}

const TILES: { kind: Kind; label: string; icon: React.ReactNode }[] = [
  { kind: "STORE_VIEW", label: "Store visits", icon: <Eye className="size-4" /> },
  { kind: "PRODUCT_VIEW", label: "Product views", icon: <Eye className="size-4" /> },
  { kind: "WHATSAPP_TAP", label: "WhatsApp taps", icon: <MessageCircle className="size-4" /> },
  { kind: "CALL_TAP", label: "Calls", icon: <Phone className="size-4" /> },
  { kind: "DIRECTIONS_TAP", label: "Directions", icon: <MapPinned className="size-4" /> },
  { kind: "SHARE", label: "Shares", icon: <Share2 className="size-4" /> },
];

// How buyers find and contact the shop online: visits over time against the period before, how
// they got in touch, the products they looked at and what they searched for.
export default function InsightsPage() {
  const { shop, shopPath, can } = useSeller();
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const q = useApi<Insights>(shop && can("reports.view") && shopPath(`/insights?days=${days}`), { keepPrevious: true });

  if (!shop) return null;
  if (!can("reports.view")) return <NoAccess />;
  const current = q.data;
  const filename = (what: string) => `${shop.name} ${what} last ${days} days`;

  return (
    <div className="space-y-5 pb-24">
      <header>
        <p className="text-sm font-medium text-stone-500">{shop.name}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-[2.5rem] sm:leading-[1.1]">Online store</h1>
        <p className="mt-1.5 text-sm text-stone-500">How buyers find you and get in touch, against the {days} days before</p>
      </header>
      <Pills
        value={days}
        onChange={setDays}
        label="Period"
        options={[
          { value: "7", label: "7 days" },
          { value: "30", label: "30 days" },
          { value: "90", label: "90 days" },
        ]}
      />
      {!current ? (
        q.error ? <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{errorMessage(q.error)}</p> : <Skeleton className="h-96 rounded-3xl" />
      ) : (
        <Body data={current} filename={filename} loading={q.isPlaceholderData} />
      )}
    </div>
  );
}

function Body({ data, filename, loading }: { data: Insights; filename: (what: string) => string; loading: boolean }) {
  const grain = grainFor(data.days);
  const points = bucket(data.series.map((d) => ({ ...d })), grain, ["views"]);
  const visits = data.totals.STORE_VIEW ?? 0;
  const taps = TILES.filter((t) => ["WHATSAPP_TAP", "CALL_TAP", "DIRECTIONS_TAP", "SHARE"].includes(t.kind));
  const tapTotal = taps.reduce((n, t) => n + (data.totals[t.kind] ?? 0), 0);
  const topMax = Math.max(1, ...data.topProducts.map((p) => p.views));
  const searchMax = Math.max(1, ...data.topSearches.map((s) => s.count));
  const cards = [
    { kind: "STORE_VIEW" as Kind, label: "Store visits", icon: <Eye className="size-4" />, spark: points.map((p) => p.views) },
    { kind: "PRODUCT_VIEW" as Kind, label: "Product views", icon: <MousePointerClick className="size-4" /> },
    { kind: "WHATSAPP_TAP" as Kind, label: "WhatsApp taps", icon: <MessageCircle className="size-4" /> },
    { kind: "CALL_TAP" as Kind, label: "Calls", icon: <Phone className="size-4" /> },
  ];
  return (
    <div className={cn("space-y-5 transition-opacity", loading && "opacity-60")}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => {
          const now = data.totals[c.kind] ?? 0;
          const pct = change(now, data.previous[c.kind] ?? 0);
          return (
            <div key={c.kind} className="min-w-0 rounded-3xl bg-white p-5 shadow-soft ring-1 ring-stone-900/5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-xl bg-stone-100 text-stone-600">{c.icon}</span>
                <span className="text-sm font-medium text-stone-600">{c.label}</span>
                {pct != null && (
                  <span className={cn("ml-auto flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular", pct >= 0 ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700")}>
                    {pct >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                    {Math.abs(pct)}%
                  </span>
                )}
              </div>
              <p className="mt-4 text-[1.75rem] font-semibold leading-none tracking-tight tabular">{now.toLocaleString("en-NG")}</p>
              <p className="mt-2 text-xs text-stone-500">
                {c.kind === "STORE_VIEW" ? "People who opened your store" : visits ? `${((now / visits) * 100).toFixed(1)}% of visits` : "—"}
              </p>
              {c.spark && (
                <div className="mt-3">
                  <Spark values={c.spark} color={CHART.greenLight} height={36} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title={`Visits and product views per ${grain}`}
          subtitle={`${(visits + (data.totals.PRODUCT_VIEW ?? 0)).toLocaleString("en-NG")} in all`}
          filename={filename("visits")}
          csv={() => data.series.map((d) => ({ date: d.day, visits_and_views: d.views }))}
        >
          <TrendChart data={points.map((p) => ({ label: p.label, title: p.title, value: p.views }))} format="count" color={CHART.green} name="Visits and views" height={300} />
        </ChartCard>
        <ChartCard
          title="How buyers got in touch"
          subtitle={tapTotal ? `${tapTotal.toLocaleString("en-NG")} taps from your store` : undefined}
          filename={filename("contacts")}
          csv={() => taps.map((t) => ({ how: t.label, count: data.totals[t.kind] ?? 0 }))}
        >
          {tapTotal ? (
            <Donut format="count" centerLabel="Taps" slices={taps.map((t, i) => ({ label: t.label, value: data.totals[t.kind] ?? 0, color: [CHART.green, CHART.deep, CHART.greenLight, CHART.marigold][i] }))} />
          ) : (
            <p className="grid h-40 place-content-center rounded-2xl border border-dashed border-stone-200 px-6 text-center text-sm text-stone-500">No WhatsApp taps, calls or directions yet.</p>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartCard title="Most viewed products" filename={filename("viewed products")} csv={() => data.topProducts.map((p) => ({ product: p.name, views: p.views }))}>
          {data.topProducts.length === 0 ? (
            <p className="grid h-40 place-content-center rounded-2xl border border-dashed border-stone-200 px-6 text-center text-sm text-stone-500">No product views yet. Share your store link to get buyers in.</p>
          ) : (
            <ol className="space-y-3">
              {data.topProducts.map((p) => (
                <li key={p.id} className="flex items-center gap-3">
                  <ProductThumb src={p.image} name={p.name} className="size-10 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="shrink-0 tabular text-stone-600">{p.views.toLocaleString("en-NG")}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                      <div className="h-full rounded-full bg-brand-700" style={{ width: `${(p.views / topMax) * 100}%` }} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </ChartCard>
        <ChartCard title="What buyers searched in your store" filename={filename("searches")} csv={() => data.topSearches.map((s) => ({ search: s.term, count: s.count }))}>
          {data.topSearches.length === 0 ? (
            <p className="grid h-40 place-content-center rounded-2xl border border-dashed border-stone-200 px-6 text-center text-sm text-stone-500">No searches yet.</p>
          ) : (
            <ol className="space-y-3">
              {data.topSearches.map((s) => (
                <li key={s.term} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate">“{s.term}”</span>
                    <span className="shrink-0 tabular text-stone-600">{s.count}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-marigold-400" style={{ width: `${(s.count / searchMax) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </ChartCard>
      </div>
      <NearbyDemand />
    </div>
  );
}
