"use client";

import { cn } from "@/components/ui/cn";
import { useApi } from "@/lib/query";
import Link from "next/link";
import { Megaphone } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { MarketRequest } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Badge, EmptyState, Skeleton, LIST, LIST_LINK, COL } from "@/components/ui/Display";

// Buyers asking "who has it?" that matched this shop's products.
export default function MarketRequestsPage() {
  const { shop, shopPath } = useSeller();
  const q = useApi<{ requests: MarketRequest[] }>(shop && shopPath("/market-requests"));
  const rows = q.data?.requests ?? null;
  const error = q.error && !rows ? errorMessage(q.error) : null;
  if (!shop) return null;
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Buyer requests" subtitle="People nearby looking for things you sell" />
      {!rows ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<Megaphone className="size-7" />} title="No requests yet" body="When a buyer asks for something you list, it shows here and you get a notification. Answer fast to win the sale." />
      ) : (
        <div className={LIST}>
          {rows.map((r) => (
            <Link key={r.id} href={`/dashboard/market/${r.id}`} className={LIST_LINK}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">“{r.text}”</p>
                <p className="text-xs text-stone-500 md:hidden">{[r.area, formatDateTime(r.createdAt)].filter(Boolean).join(" · ")}</p>
              </div>
              <p className={cn(COL, "w-40 truncate")}>{r.area ?? ""}</p>
              <p className={cn(COL, "w-44 text-right tabular")}>{formatDateTime(r.createdAt)}</p>
              {r.answered ? <Badge tone="green">Answered</Badge> : r.status === "OPEN" ? <Badge tone="amber">Answer</Badge> : <Badge tone="stone">Closed</Badge>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
