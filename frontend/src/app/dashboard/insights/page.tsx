"use client";

import { useEffect, useState } from "react";
import { Eye, MapPinned, MessageCircle, Phone, Search, Share2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import NearbyDemand from "@/components/seller/NearbyDemand";
import { Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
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
const DAY = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", timeZone: "UTC" });

// How buyers find and contact the shop: visits, product views, taps and searches.
export default function InsightsPage() {
  const { shop, shopPath, can } = useSeller();
  const [days, setDays] = useState<"7" | "30" | "90">("7");
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!shop || !can("reports.view")) return;
    let cancelled = false;
    api<Insights>(shopPath(`/insights?days=${days}`), { auth: true })
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath, can, days]);

  if (!shop) return null;
  if (!can("reports.view")) return <NoAccess />;
  const current = data && String(data.days) === days ? data : null;
  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Insights" subtitle="How buyers find and contact you" />
      <Pills
        value={days}
        onChange={setDays}
        options={[
          { value: "7", label: "7 days" },
          { value: "30", label: "30 days" },
          { value: "90", label: "90 days" },
        ]}
      />
      {!current ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-64" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {TILES.map((t) => {
              const now = current.totals[t.kind] ?? 0;
              const before = current.previous[t.kind] ?? 0;
              const change = before ? Math.round(((now - before) / before) * 100) : null;
              return (
                <Card key={t.kind} className="p-4">
                  <p className="flex items-center gap-1.5 text-sm text-stone-500">
                    {t.icon} {t.label}
                  </p>
                  <p className="mt-1 font-display text-[2.4rem] font-bold leading-none tracking-tight tabular [font-stretch:80%]">{now.toLocaleString("en-NG")}</p>
                  {change != null && (
                    <p className={cn("text-xs font-semibold", change >= 0 ? "text-brand-700" : "text-red-600")}>
                      {change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs the {days} days before
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
          {/* Desktop: the chart beside the most viewed products, searches beside nearby demand. */}
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
          <Card className="p-5 lg:col-span-2">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Visits and views per day</p>
            <ViewsChart series={current.series} />
          </Card>
            <Card className="p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Most viewed products</p>
              {current.topProducts.length === 0 ? (
                <p className="text-sm text-stone-500">No product views yet. Share your store link to get buyers in.</p>
              ) : (
                <ol className="space-y-2">
                  {current.topProducts.map((p) => (
                    <li key={p.id} className="flex items-center gap-3">
                      <ProductThumb src={p.image} name={p.name} className="size-9 shrink-0 rounded-lg" />
                      <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                      <span className="text-sm font-bold tabular">{p.views}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card className="p-4">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
                <Search className="size-4 text-stone-400" /> What buyers searched in your store
              </p>
              {current.topSearches.length === 0 ? (
                <EmptyState icon={<Search className="size-6" />} title="No searches yet" className="py-4" />
              ) : (
                <ol className="space-y-1.5">
                  {current.topSearches.map((s) => (
                    <li key={s.term} className="flex justify-between text-sm">
                      <span className="truncate">“{s.term}”</span>
                      <span className="font-bold tabular">{s.count}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          <div className="min-w-0 lg:col-span-2">
            <NearbyDemand />
          </div>
          </div>
        </>
      )}
    </div>
  );
}

function ViewsChart({ series }: { series: Insights["series"] }) {
  const max = Math.max(1, ...series.map((d) => d.views));
  // 90 days of bars is too thin to label; label about 7 of them.
  const every = Math.ceil(series.length / 7);
  return (
    <div>
      <div className="flex h-36 items-end gap-[2px]">
        {series.map((d) => (
          <div
            key={d.day}
            title={`${DAY.format(new Date(`${d.day}T00:00:00Z`))}: ${d.views}`}
            className={cn("flex-1 rounded-t-md", d.views ? "bg-brand-500" : "bg-stone-100")}
            style={{ height: d.views ? `${Math.max(4, (d.views / max) * 100)}%` : 4 }}
          />
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10px] text-stone-400">
        {series.map((d, i) => (
          <span key={d.day} className="flex-1 overflow-visible whitespace-nowrap">
            {i % every === 0 ? DAY.format(new Date(`${d.day}T00:00:00Z`)) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
