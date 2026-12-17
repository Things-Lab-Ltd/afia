"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/lib/api";
import { EXPENSE_LABEL, watToday } from "@/lib/expenses";
import { money } from "@/lib/format";
import { useApi } from "@/lib/query";
import { bucket, daysBetween, grainFor, prettyRange, RANGES, rangeDates, type RangeKey } from "@/lib/reportRange";
import { useSeller } from "@/lib/seller";
import type { ProfitReport } from "@/lib/types";
import { ChartCard } from "@/components/charts/ChartCard";
import { CHART, Donut, InOutChart } from "@/components/charts/Charts";
import NoAccess from "@/components/seller/NoAccess";
import { Skeleton } from "@/components/ui/Display";
import FitAmount from "@/components/ui/FitAmount";
import { Pills } from "@/components/ui/Pills";
import { cn } from "@/components/ui/cn";

type Range = "today" | Exclude<RangeKey, "custom">;
type Day = { day: string; salesKobo: number; expensesKobo: number; profitKobo?: number; costKobo?: number };

const naira = (kobo: number) => (kobo / 100).toFixed(2);

// What the shop made: sales, less what the goods cost, less expenses. The statement on the left,
// the same money day by day on the right, then where it came from and where it went.
export default function ProfitPage() {
  const { shop, can, shopPath } = useSeller();
  const [range, setRange] = useState<Range>("month");
  const allowed = can("reports.view") && can("product.cost");
  const { from, to } = range === "today" ? { from: watToday(), to: watToday() } : rangeDates(range);
  const reportQ = useApi<ProfitReport>(shop && allowed && shopPath(`/reports/profit?from=${from}&to=${to}`), { keepPrevious: true });
  const daysQ = useApi<{ series: Day[] }>(shop && allowed && shopPath(`/reports/overview?from=${from}&to=${to}`), { keepPrevious: true });
  const report = reportQ.data;

  if (!shop) return null;
  if (!allowed) return <NoAccess what="profit" />;

  const grain = grainFor(daysBetween(from, to));
  const points = daysQ.data ? bucket(daysQ.data.series, grain, ["salesKobo", "expensesKobo", "profitKobo"]) : null;
  const filename = (what: string) => `${shop.name} ${what} ${from} to ${to}`;
  const loss = (report?.netProfitKobo ?? 0) < 0;

  return (
    <div className="space-y-5 pb-24">
      <header>
        <p className="text-sm font-medium text-stone-500">{shop.name}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-[2.5rem] sm:leading-[1.1]">Profit</h1>
        <p className="mt-1.5 text-sm text-stone-500">{prettyRange(from, to)} · what you made after the cost of goods and expenses</p>
      </header>
      <Pills value={range} onChange={setRange} options={[{ value: "today" as Range, label: "Today" }, ...RANGES]} label="Period" />

      {reportQ.error && !report ? (
        <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{errorMessage(reportQ.error)}</p>
      ) : !report ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <Skeleton className="h-96 rounded-3xl" />
          <Skeleton className="h-96 rounded-3xl" />
        </div>
      ) : (
        <div className={cn("space-y-5 transition-opacity", reportQ.isPlaceholderData && "opacity-60")}>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] [&>*]:min-w-0">
            <section className="rounded-3xl bg-white p-6 shadow-soft ring-1 ring-stone-900/5">
              <p className="text-sm font-medium text-stone-500">{loss ? "Loss" : "Profit"}</p>
              <FitAmount className={cn("mt-1 font-semibold leading-none tracking-tight", loss ? "text-red-700" : "text-brand-800")} max="3.25rem">
                {money(Math.abs(report.netProfitKobo))}
              </FitAmount>
              {report.salesKobo > 0 && (
                <p className="mt-2 text-sm text-stone-500">
                  {Math.round((report.netProfitKobo / report.salesKobo) * 100)}% of every naira you sold for
                </p>
              )}
              <Split report={report} />
              <dl className="mt-5 text-[15px] tabular">
                <Line label={`Sales (${report.salesCount})`} value={money(report.salesKobo)} color={CHART.green} />
                <Line label="Cost of goods sold" value={`− ${money(report.costKobo)}`} color={CHART.muted} />
                <Line label="Gross profit" value={money(report.grossProfitKobo)} strong />
                <Line label="Expenses" value={`− ${money(report.expensesKobo)}`} color={CHART.marigold} />
                <Line label={loss ? "Loss" : "Profit"} value={money(report.netProfitKobo)} strong color={CHART.deep} />
              </dl>
              {report.linesWithoutCost > 0 && (
                <Link href="/dashboard/products" className="mt-4 flex gap-2 rounded-2xl bg-marigold-50 p-3 text-sm text-marigold-700">
                  <TriangleAlert className="size-4 shrink-0 translate-y-0.5" />
                  {money(report.salesWithoutCostKobo)} of sales had no cost price, so profit looks higher than it is. Add cost prices →
                </Link>
              )}
              <p className="mt-3 text-xs text-stone-500">Credit sales count on the day they’re fully paid.</p>
            </section>

            <ChartCard
              title={`Profit per ${grain}`}
              subtitle="Bars: sales and expenses. Line: what was left."
              filename={filename("profit")}
              csv={() => (points ?? []).map((p) => ({ period: p.title, sales_naira: naira(p.salesKobo), expenses_naira: naira(p.expensesKobo), profit_naira: naira(p.profitKobo ?? 0) }))}
            >
              {points ? (
                <InOutChart data={points.map((p) => ({ label: p.label, title: p.title, sales: p.salesKobo, expenses: p.expensesKobo, profit: p.profitKobo }))} withProfit height={380} />
              ) : (
                <Skeleton className="h-[380px] rounded-2xl" />
              )}
            </ChartCard>
          </div>

          <div className="grid gap-5 xl:grid-cols-2 [&>*]:min-w-0">
            <ChartCard
              title="Most profitable products"
              subtitle="Only products with a cost price"
              filename={filename("profitable products")}
              csv={() => report.topProducts.map((p) => ({ product: p.name, quantity: p.quantity, sales_naira: naira(p.salesKobo), profit_naira: naira(p.profitKobo) }))}
            >
              {report.topProducts.length ? (
                <ol className="space-y-3.5">
                  {report.topProducts.map((p) => {
                    const max = Math.max(1, ...report.topProducts.map((x) => x.profitKobo));
                    return (
                      <li key={p.productId} className="text-sm">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate">
                            <span className="font-medium">{p.name}</span>
                            <span className="text-stone-500"> · {p.quantity} sold</span>
                          </span>
                          <span className={cn("shrink-0 font-semibold tabular", p.profitKobo < 0 ? "text-red-700" : "text-brand-700")}>{money(p.profitKobo)}</span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-100">
                          <div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.max(0, (p.profitKobo / max) * 100)}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="grid h-40 place-content-center rounded-2xl border border-dashed border-stone-200 text-sm text-stone-500">No product sales with a cost price in this period.</p>
              )}
            </ChartCard>

            <ChartCard
              title="Expenses"
              subtitle={report.expenses.length ? `${money(report.expensesKobo)} spent` : undefined}
              filename={filename("expenses")}
              csv={() => report.expenses.map((e) => ({ category: EXPENSE_LABEL[e.category], amount_naira: naira(e.amountKobo) }))}
            >
              {report.expenses.length ? (
                <Donut slices={report.expenses.map((e) => ({ label: EXPENSE_LABEL[e.category], value: e.amountKobo }))} centerLabel="Spent" />
              ) : (
                <div className="grid h-40 place-content-center justify-items-center gap-3 rounded-2xl border border-dashed border-stone-200 text-sm text-stone-500">
                  No expenses recorded in this period.
                  <Link href="/dashboard/expenses" className="rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white">
                    Record an expense
                  </Link>
                </div>
              )}
            </ChartCard>
          </div>
        </div>
      )}
    </div>
  );
}

// One bar split into what the goods cost, expenses, and what was left, as parts of sales.
function Split({ report }: { report: ProfitReport }) {
  const total = Math.max(1, report.salesKobo);
  const parts = [
    { label: "Goods", value: Math.min(report.costKobo, total), color: CHART.muted },
    { label: "Expenses", value: Math.min(report.expensesKobo, Math.max(0, total - report.costKobo)), color: CHART.marigold },
    { label: "Left", value: Math.max(0, report.netProfitKobo), color: CHART.green },
  ];
  if (!report.salesKobo) return null;
  return (
    <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-stone-100" role="img" aria-label="How sales split between goods, expenses and profit">
      {parts.map((p) => (
        <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
      ))}
    </div>
  );
}

function Line({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  return (
    <div className={cn("flex justify-between gap-3 border-b border-dashed border-stone-200 py-2.5 last:border-0", strong && "font-semibold")}>
      <dt className={cn("flex items-center gap-2", !strong && "text-stone-600")}>
        {color && <span className="size-2.5 rounded-[3px]" style={{ background: color }} />}
        {label}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}
