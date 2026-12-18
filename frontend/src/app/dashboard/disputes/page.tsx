"use client";

import { useApi } from "@/lib/query";
import Link from "next/link";
import { useState } from "react";
import { Flag } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { formatDate, money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Dispute } from "@/lib/types";
import { REASON_LABEL, STATUS_LABEL, statusTone } from "@/components/trust/DisputeThread";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Badge, Card, EmptyState, Skeleton, CARD_GRID } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";

// Problems buyers raised about orders. Reply within 3 days, or the buyer can ask Afia to decide.
export default function DisputesPage() {
  const { shop, shopPath, can } = useSeller();
  const [open, setOpen] = useState<"open" | "all">("open");
  const q = useApi<{ disputes: Dispute[] }>(shop && can("order.manage") && shopPath(`/disputes${open === "open" ? "?open=1" : ""}`));
  const data = q.data ? { key: open, rows: q.data.disputes } : null;
  const error = q.error && !data ? errorMessage(q.error) : null;
  if (!shop) return null;
  if (!can("order.manage")) return <NoAccess />;
  const rows = data?.key === open ? data.rows : null;
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Problems" subtitle="Buyers' problems with orders" />
      <Pills value={open} onChange={setOpen} options={[{ value: "open", label: "Open" }, { value: "all", label: "All" }]} className="max-w-xs" />
      {!rows ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<Flag className="size-7" />} title={open === "open" ? "No open problems" : "No problems yet"} body="When a buyer reports a problem with an order, it shows here." />
      ) : (
        <div className={CARD_GRID}>
          {rows.map((d) => (
            <Link key={d.id} href={`/dashboard/disputes/${d.id}`} className="block">
            <Card className="space-y-1 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate font-semibold">{d.order.customerName ?? "Buyer"} · {d.order.number}</p>
                <Badge tone={statusTone(d.status)}>{STATUS_LABEL[d.status]}</Badge>
              </div>
              <p className="text-sm text-stone-500">{REASON_LABEL[d.reason]} · {money(d.order.paidKobo)} paid · {formatDate(d.createdAt)}</p>
            </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
