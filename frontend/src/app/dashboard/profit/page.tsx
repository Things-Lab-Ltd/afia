"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { EXPENSE_LABEL, watToday } from "@/lib/expenses";
import { money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { ProfitReport } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import FitAmount from "@/components/ui/FitAmount";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Range = "today" | "week" | "month" | "lastMonth";

// Enugu calendar ranges, as YYYY-MM-DD.
const rangeFor = (r: Range) => {
  const today = watToday();
  const [y, m, d] = today.split("-").map(Number);
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  if (r === "today") return { from: today, to: today };
  if (r === "week") {
    const t = new Date(Date.UTC(y, m - 1, d));
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86_400_000);
    return { from: iso(monday), to: today };
  }
  if (r === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  const first = new Date(Date.UTC(y, m - 2, 1));
  const last = new Date(Date.UTC(y, m - 1, 0));
  return { from: iso(first), to: iso(last) };
};

export default function ProfitPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const [range, setRange] = useState<Range>("month");
  const [report, setReport] = useState<ProfitReport | null>(null);
  const allowed = can("reports.view") && can("product.cost");

  useEffect(() => {
    if (!shop || !allowed) return;
    let cancelled = false;
    const { from, to } = rangeFor(range);
    api<ProfitReport>(shopPath(`/reports/profit?from=${from}&to=${to}`), { auth: true })
      .then((r) => !cancelled && setReport(r))
      .catch((err) => toast(errorMessage(err), "error"));
    return () => {
      cancelled = true;
    };
  }, [shop, allowed, shopPath, range, toast]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="profit" />;

  const label = { today: "Today", week: "This week", month: "This month", lastMonth: "Last month" }[range];
  return (
    <div>
      <PageHeader title="Profit" subtitle="What you made after the cost of goods and expenses." />
      <Pills
        value={range}
        onChange={(r) => {
          setReport(null);
          setRange(r);
        }}
        options={[
          { value: "today", label: "Today" },
          { value: "week", label: "This week" },
          { value: "month", label: "This month" },
          { value: "lastMonth", label: "Last month" },
        ]}
      />
      {!report ? (
        <Skeleton className="mt-5 h-72" />
      ) : (
        // Desktop: the profit receipt on the left; expenses and best products on the right.
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start [&>*]:min-w-0">
          <section className="rounded-t-[28px] rounded-b-md bg-white p-6 shadow-soft">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{report.netProfitKobo >= 0 ? "Profit" : "Loss"}</p>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-400">{label}</p>
            </div>
            <FitAmount className={cn("mt-2 leading-none tracking-tight [font-stretch:78%]", report.netProfitKobo < 0 ? "text-red-700" : "text-brand-700")} max="4rem">
              {money(Math.abs(report.netProfitKobo))}
            </FitAmount>
            <div aria-hidden className="my-5 border-t-2 border-dashed border-stone-200" />
            <dl className="text-[15px] tabular">
              <Line label={`Sales (${report.salesCount})`} value={money(report.salesKobo)} />
              <Line label="Cost of goods sold" value={`− ${money(report.costKobo)}`} />
              <Line label="Gross profit" value={money(report.grossProfitKobo)} strong />
              <Line label="Expenses" value={`− ${money(report.expensesKobo)}`} />
              <Line label={report.netProfitKobo >= 0 ? "Profit" : "Loss"} value={money(report.netProfitKobo)} strong />
            </dl>
            {report.linesWithoutCost > 0 && (
              <p className="mt-4 flex gap-2 rounded-2xl bg-marigold-50 p-3 text-sm text-marigold-700">
                <TriangleAlert className="size-4 shrink-0 translate-y-0.5" />
                {money(report.salesWithoutCostKobo)} of sales had no cost price, so profit looks higher than it is. Add cost prices to your products.
              </p>
            )}
            <p className="mt-3 text-xs text-stone-500">Credit sales count on the day they’re fully paid.</p>
          </section>

          <div className="space-y-5">
            <section className="rounded-3xl bg-white p-5 shadow-soft">
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Most profitable products</h2>
              {report.topProducts.length === 0 ? (
                <p className="mt-3 text-sm text-stone-500">No product sales in this period.</p>
              ) : (
                <ol className="mt-2">
                  {report.topProducts.map((p) => (
                    <li key={p.productId} className="flex items-baseline justify-between gap-3 border-b border-dashed border-stone-200 py-2.5 text-sm last:border-0">
                      <span className="min-w-0 truncate">
                        <span className="font-semibold">{p.name}</span>
                        <span className="text-stone-500"> · {p.quantity} sold</span>
                      </span>
                      <span className="font-bold text-brand-700 tabular">{money(p.profitKobo)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="rounded-3xl bg-white p-5 shadow-soft">
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Expenses</h2>
              {report.expenses.length === 0 ? (
                <p className="mt-3 text-sm text-stone-500">No expenses recorded in this period.</p>
              ) : (
                <dl className="mt-1 text-sm tabular">
                  {report.expenses.map((e) => (
                    <Line key={e.category} label={EXPENSE_LABEL[e.category]} value={money(e.amountKobo)} />
                  ))}
                </dl>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3 border-b border-dashed border-stone-200 py-2.5 last:border-0", strong && "font-bold")}>
      <dt className={strong ? "" : "text-stone-600"}>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
