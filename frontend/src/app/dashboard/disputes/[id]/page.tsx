"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { Dispute } from "@/lib/types";
import DisputeThread from "@/components/trust/DisputeThread";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Skeleton } from "@/components/ui/Display";

export default function DisputePage() {
  const { id } = useParams<{ id: string }>();
  const { shop, shopPath, can } = useSeller();
  const [dispute, setDispute] = useState<Dispute | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!shop || !can("order.manage")) return;
    api<{ dispute: Dispute }>(shopPath(`/disputes/${id}`), { auth: true })
      .then((d) => setDispute(d.dispute))
      .catch((err) => setError(errorMessage(err)));
  }, [shop, can, shopPath, id]);
  if (!shop) return null;
  if (!can("order.manage")) return <NoAccess />;
  return (
    <div className="max-w-2xl space-y-4 pb-24 xl:max-w-none">
      <PageHeader title={dispute ? `Problem with ${dispute.order.number}` : "Problem"} back="/dashboard/disputes" />
      {error ? <p className="text-sm text-red-700">{error}</p> : !dispute ? <Skeleton className="h-80" /> : <DisputeThread dispute={dispute} side="SELLER" path={shopPath(`/disputes/${dispute.id}`)} onChange={setDispute} wide />}
    </div>
  );
}
