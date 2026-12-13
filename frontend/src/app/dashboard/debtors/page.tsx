"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { daysSince, owingFor } from "@/lib/debt";
import { money, relativeDay } from "@/lib/format";
import { useLiveVersion } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { Debtor } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { Avatar, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

export default function DebtorsPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const live = useLiveVersion("sales", shop?.id);
  const [data, setData] = useState<{ debtors: Debtor[]; totalOwedKobo: number } | null>(null);
  const allowed = can("customer.view");

  useEffect(() => {
    if (!shop || !allowed) return;
    let cancelled = false;
    api<{ debtors: Debtor[]; totalOwedKobo: number }>(shopPath("/debtors"), { auth: true })
      .then((d) => !cancelled && setData(d))
      .catch((err) => toast(errorMessage(err), "error"));
    return () => {
      cancelled = true;
    };
  }, [shop, allowed, shopPath, toast, live]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="debtors" />;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Who owes me"
        subtitle={can("sale.viewAll") ? "Customers who took goods on credit." : "Customers you sold to on credit."}
        action={<ButtonLink href="/dashboard/sales/new">Sell on credit</ButtonLink>}
      />
      {!data ? (
        <Skeleton className="h-48" />
      ) : data.debtors.length === 0 ? (
        <EmptyState className="mt-10" icon={<HandCoins className="size-7" />} title="Nobody owes you" body="When you sell on credit, the customer shows here until they pay it all." />
      ) : (
        <>
          <Card className="mb-4 p-5">
            <p className="text-sm font-semibold text-stone-500">Total owed to you</p>
            <p className="font-display text-3xl font-bold tabular">{money(data.totalOwedKobo)}</p>
            <p className="text-sm text-stone-500">
              {data.debtors.length} customer{data.debtors.length === 1 ? "" : "s"}
            </p>
          </Card>
          <Card className="divide-y divide-stone-100">
            {data.debtors.map((d) => {
              const old = daysSince(d.oldestAt) >= 30;
              const row = (
                <>
                  <Avatar name={d.customer.name} className="size-10" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{d.customer.name}</p>
                    <p className={cn("text-sm", old ? "font-semibold text-red-700" : "text-stone-500")}>
                      {owingFor(d.oldestAt)}
                      {d.invoices > 1 && ` · ${d.invoices} sales`}
                      {d.lastRemindedAt && ` · reminded ${relativeDay(d.lastRemindedAt).toLowerCase()}`}
                    </p>
                  </div>
                  <p className="font-bold tabular">{money(d.owedKobo)}</p>
                </>
              );
              return d.customer.id ? (
                <Link key={d.customer.id} href={`/dashboard/debtors/${d.customer.id}`} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
                  {row}
                </Link>
              ) : (
                <div key="removed" className="flex items-center gap-3 p-4">
                  {row}
                </div>
              );
            })}
          </Card>
        </>
      )}
    </div>
  );
}
