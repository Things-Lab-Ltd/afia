"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { MarketRequest } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";

// Buyers asking "who has it?" that matched this shop's products.
export default function MarketRequestsPage() {
  const { shop, shopPath } = useSeller();
  const [rows, setRows] = useState<MarketRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (shop) api<{ requests: MarketRequest[] }>(shopPath("/market-requests"), { auth: true }).then((d) => setRows(d.requests)).catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath]);
  if (!shop) return null;
  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <PageHeader title="Buyer requests" subtitle="People nearby looking for things you sell" />
      {!rows ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<Megaphone className="size-7" />} title="No requests yet" body="When a buyer asks for something you list, it shows here and you get a notification. Answer fast to win the sale." />
      ) : (
        <Card className="divide-y divide-stone-100">
          {rows.map((r) => (
            <Link key={r.id} href={`/dashboard/market/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">“{r.text}”</p>
                <p className="text-xs text-stone-500">{[r.area, formatDateTime(r.createdAt)].filter(Boolean).join(" · ")}</p>
              </div>
              {r.answered ? <Badge tone="green">Answered</Badge> : r.status === "OPEN" ? <Badge tone="amber">Answer</Badge> : <Badge tone="stone">Closed</Badge>}
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
