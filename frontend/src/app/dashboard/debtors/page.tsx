"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { daysSince } from "@/lib/debt";
import { money, relativeDay } from "@/lib/format";
import { useLiveVersion } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { Debtor } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";
import FitAmount from "@/components/ui/FitAmount";
import { useToast } from "@/components/ui/Toast";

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

  // Oldest debt first: the longer it's been, the more it needs a reminder.
  const debtors = [...(data?.debtors ?? [])].sort((x, y) => new Date(x.oldestAt).getTime() - new Date(y.oldestAt).getTime());
  const oldest = debtors[0] ? daysSince(debtors[0].oldestAt) : 0;

  return (
    <div>
      <PageHeader
        title="Who owes me"
        subtitle={can("sale.viewAll") ? "Customers who took goods on credit, oldest first." : "Customers you sold to on credit."}
        action={<ButtonLink href="/dashboard/sales/new" variant="secondary">Sell on credit</ButtonLink>}
      />
      {!data ? (
        <Skeleton className="h-48" />
      ) : debtors.length === 0 ? (
        <div className="rounded-3xl bg-white shadow-soft">
          <EmptyState icon={<HandCoins className="size-7" />} title="Nobody owes you" body="When you sell on credit, the customer shows here until they pay it all." />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
          <section className="relative overflow-hidden rounded-[28px] bg-brand-950 p-6 text-white lg:sticky lg:top-6">
            <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-brand-600/30 blur-3xl" />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.16em] text-marigold-400">Owed to you</p>
            <FitAmount className="relative mt-2 leading-none tracking-tight [font-stretch:78%]" max="3.5rem">
              {money(data.totalOwedKobo)}
            </FitAmount>
            <p className="relative mt-2 text-sm text-brand-200">
              {debtors.length === 1 ? "1 customer" : `${debtors.length} customers`}
              {oldest > 0 && ` · oldest ${oldest === 1 ? "1 day" : `${oldest} days`}`}
            </p>
          </section>

          <ul className="rounded-3xl bg-white px-5 py-1 shadow-soft">
            {debtors.map((d) => {
              const days = daysSince(d.oldestAt);
              const old = days >= 30;
              const row = (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{d.customer.name}</p>
                    <p className="truncate text-sm text-stone-500">
                      since {sinceFmt.format(new Date(d.oldestAt))}
                      {d.invoices > 1 && ` · ${d.invoices} sales`}
                      {d.lastRemindedAt && ` · reminded ${relativeDay(d.lastRemindedAt).toLowerCase()}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-2xl font-bold leading-none tracking-tight text-marigold-700 tabular [font-stretch:80%]">{money(d.owedKobo)}</p>
                    {old ? (
                      <span className="mt-1 inline-block rounded bg-marigold-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-brand-950">{days} days</span>
                    ) : (
                      <p className="mt-1 text-[11px] font-semibold text-stone-400">{days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`}</p>
                    )}
                  </div>
                </>
              );
              return (
                <li key={d.customer.id ?? "removed"} className="border-b border-dashed border-stone-200 last:border-0">
                  {d.customer.id ? (
                    <Link href={`/dashboard/debtors/${d.customer.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3.5 transition hover:bg-stone-50">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 py-3.5">{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

const sinceFmt = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
