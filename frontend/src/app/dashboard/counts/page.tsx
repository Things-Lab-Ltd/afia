"use client";

import { cn } from "@/components/ui/cn";
import { useApi } from "@/lib/query";
import Link from "next/link";
import { ClipboardList, Plus } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { StockCount } from "@/lib/types";
import { COUNT_STATUS } from "@/components/seller/countStatus";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { Badge, EmptyState, Skeleton, LIST, LIST_LINK, COL } from "@/components/ui/Display";

export default function CountsPage() {
  const { shop, can, shopPath } = useSeller();
  const allowed = can("stock.count");
  const counts = useApi<{ counts: StockCount[] }>(shop && allowed && shopPath("/stock-counts?limit=50")).data?.counts ?? null;


  if (!shop) return null;
  if (!allowed) return <NoAccess what="stock counts" />;

  return (
    <div >
      <PageHeader
        title="Stock count"
        subtitle={can("stock.adjust") ? "Spot-check what's on the shelf against what Afia thinks." : "Count what's on the shelf. The owner checks it."}
        action={
          <ButtonLink href="/dashboard/counts/new" icon={<Plus className="size-4.5" />}>
            New count
          </ButtonLink>
        }
      />
      {counts === null ? (
        <Skeleton className="h-40" />
      ) : counts.length === 0 ? (
        <EmptyState
          className="mt-10"
          icon={<ClipboardList className="size-7" />}
          title="No counts yet"
          body="Pick a few products, count them, and see if anything is missing."
          action={<ButtonLink href="/dashboard/counts/new">Start counting</ButtonLink>}
        />
      ) : (
        <div className={LIST}>
          {counts.map((c) => {
            const diff = c.differences != null ? (c.differences ? `${c.differences} different` : "All matched") : "";
            return (
              <Link key={c.id} href={`/dashboard/counts/${c.id}`} className={LIST_LINK}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {c._count?.lines ?? 0} item{c._count?.lines === 1 ? "" : "s"} by {c.countedByName}
                  </p>
                  <p className="text-sm text-stone-500 md:hidden">
                    {formatDateTime(c.createdAt)}
                    {diff && ` · ${diff.toLowerCase()}`}
                  </p>
                </div>
                <p className={cn(COL, "w-36", c.differences ? "font-semibold text-red-700" : "")}>{diff}</p>
                <p className={cn(COL, "w-44 text-right tabular")}>{formatDateTime(c.createdAt)}</p>
                <span className="flex w-28 shrink-0 justify-end"><Badge tone={COUNT_STATUS[c.status].tone}>{COUNT_STATUS[c.status].label}</Badge></span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
