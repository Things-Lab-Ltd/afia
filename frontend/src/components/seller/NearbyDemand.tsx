"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { api } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import { Badge, Card, EmptyState } from "@/components/ui/Display";

interface Demand { available: boolean; days?: number; terms: { term: string; searches: number; notFound: number; youSell: boolean }[] }

// What buyers around the shop searched for on the Afia map, and whether the shop sells it.
export default function NearbyDemand() {
  const { shop, shopPath } = useSeller();
  const [data, setData] = useState<Demand | null>(null);
  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<Demand>(shopPath("/demand"), { auth: true })
      .then((d) => !cancelled && setData(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath]);
  if (!data || !data.available) return null;
  return (
    <Card className="p-4">
      <p className="flex items-center gap-1.5 font-bold">
        <MapPin className="size-4 text-stone-400" /> Searched near your shop
      </p>
      <p className="mb-3 text-sm text-stone-500">Last 30 days, within about 3 km. Things you don&apos;t sell yet are chances.</p>
      {!data.terms.length ? (
        <EmptyState icon={<MapPin className="size-6" />} title="Not enough searches nearby yet" className="py-4" />
      ) : (
        <ol className="space-y-2">
          {data.terms.map((t) => (
            <li key={t.term} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">“{t.term}”</span>
              {t.youSell ? <Badge tone="green">You sell this</Badge> : t.notFound > 0 ? <Badge tone="amber">Not found {t.notFound}×</Badge> : <Badge tone="stone">Not in your shop</Badge>}
              <span className="w-8 text-right font-bold tabular">{t.searches}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
