"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardList, Plus } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { StockCount } from "@/lib/types";
import { COUNT_STATUS } from "@/components/seller/countStatus";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

export default function CountsPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const [counts, setCounts] = useState<StockCount[] | null>(null);
  const allowed = can("stock.count");

  useEffect(() => {
    if (!shop || !allowed) return;
    let cancelled = false;
    api<{ counts: StockCount[] }>(shopPath("/stock-counts?limit=50"), { auth: true })
      .then((d) => !cancelled && setCounts(d.counts))
      .catch((err) => toast(errorMessage(err), "error"));
    return () => {
      cancelled = true;
    };
  }, [shop, allowed, shopPath, toast]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="stock counts" />;

  return (
    <div className="mx-auto max-w-2xl">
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
        <Card className="divide-y divide-stone-100">
          {counts.map((c) => (
            <Link key={c.id} href={`/dashboard/counts/${c.id}`} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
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
        </Card>
      )}
    </div>
  );
}
