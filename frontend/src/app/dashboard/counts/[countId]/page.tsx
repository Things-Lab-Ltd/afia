"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { StockCount } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import { COUNT_STATUS } from "@/components/seller/countStatus";

export default function CountDetail() {
  const { countId } = useParams<{ countId: string }>();
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const [count, setCount] = useState<StockCount | null>(null);
  const [busy, setBusy] = useState<"apply" | "discard" | null>(null);

  const load = useCallback(() => {
    api<{ count: StockCount }>(shopPath(`/stock-counts/${countId}`), { auth: true })
      .then((d) => setCount(d.count))
      .catch((err) => toast(errorMessage(err), "error"));
  }, [countId, shopPath, toast]);

  useEffect(() => {
    if (shop) load();
  }, [shop, load]);

  const decide = async (action: "apply" | "discard") => {
    setBusy(action);
    try {
      const d = await api<{ count: StockCount }>(shopPath(`/stock-counts/${countId}/${action}`), { method: "POST", auth: true });
      setCount(d.count);
      toast(action === "apply" ? "Stock updated" : "Count discarded");
    } catch (err) {
      toast(errorMessage(err), "error");
      load();
    } finally {
      setBusy(null);
    }
  };

  if (!count) return <Skeleton className="h-64 max-w-2xl" />;
  const reviewer = can("stock.adjust");
  const lines = [...(count.lines ?? [])].sort((a, b) => {
    const da = a.expectedQty == null ? 0 : Math.abs(a.countedQty - a.expectedQty);
    const db = b.expectedQty == null ? 0 : Math.abs(b.countedQty - b.expectedQty);
    return db - da;
  });

  const off = lines.filter((l) => l.expectedQty != null && l.countedQty !== l.expectedQty).length;

  return (
    <div className="max-w-2xl xl:max-w-none">
      <PageHeader title={`Count by ${count.countedByName}`} subtitle={formatDateTime(count.createdAt)} back="/dashboard/counts" />
      <div className="mb-4 flex items-center gap-2">
        <Badge tone={COUNT_STATUS[count.status].tone}>{COUNT_STATUS[count.status].label}</Badge>
        {count.note && <p className="text-sm italic text-stone-600">“{count.note}”</p>}
      </div>
      {/* Big screens: the items on the left, the summary and the decision beside them. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
      <Card className="divide-y divide-dashed divide-stone-200">
        <div className={cn("grid gap-2 px-4 py-2 text-xs font-semibold text-stone-500", reviewer ? "grid-cols-[1fr_4rem_4rem_4rem]" : "grid-cols-[1fr_4rem]")}>
          <span>Item</span>
          {reviewer && <span className="text-right">Afia</span>}
          <span className="text-right">Counted</span>
          {reviewer && <span className="text-right">Diff</span>}
        </div>
        {lines.map((l) => {
          const diff = l.expectedQty == null ? null : l.countedQty - l.expectedQty;
          return (
            <div key={l.id} className={cn("grid items-center gap-2 px-4 py-3 text-sm tabular", reviewer ? "grid-cols-[1fr_4rem_4rem_4rem]" : "grid-cols-[1fr_4rem]")}>
              <span className="truncate font-medium">{l.name}</span>
              {reviewer && <span className="text-right text-stone-500">{l.expectedQty}</span>}
              <span className="text-right font-semibold">{l.countedQty}</span>
              {reviewer && (
                <span className={cn("text-right font-bold", diff === 0 ? "text-brand-700" : "text-red-700")}>
                  {diff === 0 ? "✓" : `${diff! > 0 ? "+" : ""}${diff}`}
                </span>
              )}
            </div>
          );
        })}
      </Card>
      <div className="min-w-0 xl:sticky xl:top-6">
      {reviewer && (
        <Card className="mb-4 hidden p-4 xl:block">
          <p className="text-sm text-stone-500">Items counted</p>
          <p className="font-display text-3xl font-semibold tabular">{lines.length}</p>
          <p className={cn("mt-1 text-sm font-semibold", off ? "text-red-700" : "text-brand-700")}>
            {off ? `${off} don't match what Afia expected` : "Everything matches"}
          </p>
        </Card>
      )}
      {reviewer && count.status === "SUBMITTED" && (
        <div className="mt-4 flex gap-2 xl:mt-0">
          <Button variant="secondary" className="flex-1" loading={busy === "discard"} onClick={() => decide("discard")}>
            Discard
          </Button>
          <Button className="flex-1" loading={busy === "apply"} onClick={() => decide("apply")}>
            Apply to stock
          </Button>
        </div>
      )}
      {reviewer && count.status === "SUBMITTED" && (
        <p className="mt-2 text-sm text-stone-500">Applying moves each item by its difference. Sales made since the count stay counted.</p>
      )}
      </div>
      </div>
    </div>
  );
}
