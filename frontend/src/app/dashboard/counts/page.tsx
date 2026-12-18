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
import { Badge, EmptyState, Skeleton, CARD_GRID, ROW_CARD } from "@/components/ui/Display";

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
        <div className={CARD_GRID}>
          {counts.map((c) => (
            <Link key={c.id} href={`/dashboard/counts/${c.id}`} className={cn(ROW_CARD, "flex items-center gap-3 p-4 transition hover:ring-stone-900/15")}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {c._count?.lines ?? 0} item{c._count?.lines === 1 ? "" : "s"} by {c.countedByName}
                </p>
                <p className="text-sm text-stone-500">
                  {formatDateTime(c.createdAt)}
                  {c.differences != null && ` · ${c.differences ? `${c.differences} different` : "all matched"}`}
                </p>
              </div>
              <Badge tone={COUNT_STATUS[c.status].tone}>{COUNT_STATUS[c.status].label}</Badge>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
