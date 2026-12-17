"use client";

import { ArrowDownRight, ArrowUpRight, Banknote, CalendarRange, Download, Eye, HandCoins, ShoppingBag, TrendingUp, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { errorMessage } from "@/lib/api";
import { EXPENSE_LABEL } from "@/lib/expenses";
import { money } from "@/lib/format";
import { useApi } from "@/lib/query";
import { addDays, bucket, change, daysBetween, grainFor, prettyRange, RANGES, rangeDates, type RangeKey } from "@/lib/reportRange";
import { useSeller } from "@/lib/seller";
import type { ExpenseCategory } from "@/lib/types";
import { ChartCard, downloadCsv } from "@/components/charts/ChartCard";
import { Bars, CHART, Donut, InOutChart, Spark, TrendChart } from "@/components/charts/Charts";
import NoAccess from "@/components/seller/NoAccess";
import { Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import { cn } from "@/components/ui/cn";

type Day = { day: string; salesKobo: number; sales: number; orders: number; visits: number; expensesKobo: number; profitKobo?: number; costKobo?: number; noCostKobo?: number };
type Totals = Omit<Day, "day">;
interface Overview {
  from: string;
  to: string;
  days: number;
  withCost: boolean;
  totals: Totals;
  previous: Totals;
  series: Day[];
  previousSeries: { day: string; salesKobo: number; profitKobo?: number }[];
  methods: { method: string; kobo: number; count: number }[];
  hours: { hour: number; kobo: number; count: number }[];
  expenses: { category: ExpenseCategory; kobo: number }[];
  topProducts: { id: string | null; name: string; quantity: number; salesKobo: number; profitKobo: number | null; missingCost?: boolean }[];
  owed: { kobo: number; count: number };
}

const METHOD: Record<string, string> = { CASH: "Cash", TRANSFER: "Bank transfer", POS: "POS", ONLINE: "Paid online", OTHER: "Other" };
type Metric = "sales" | "profit" | "orders" | "visits";
const naira = (kobo: number) => (kobo / 100).toFixed(2);
const hourLabel = (h: number) => (h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`);

// The business at a glance for any stretch of days: the big figures against the period before,
// sales over time, how people paid, money in and out, what sold, and when the shop is busiest.
// Every chart downloads as a picture or a spreadsheet.
export default function ReportsOverview() {
  const { shop, shopPath, can } = useSeller();
  const [range, setRange] = useState<RangeKey>("30d");
  const [custom, setCustom] = useState(() => rangeDates("30d"));
  const [metric, setMetric] = useState<Metric>("sales");
  const { from, to } = rangeDates(range, custom);
  const q = useApi<Overview>(shop && can("reports.view") && shopPath(`/reports/overview?from=${from}&to=${to}`), { keepPrevious: true });
  const data = q.data;

  if (!shop) return null;
  if (!can("reports.view")) return <NoAccess what="reports" />;

  const days = daysBetween(from, to);
  const grain = grainFor(days);
  const loading = q.isPlaceholderData;

  return (
    <div className="space-y-6 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-stone-500">{shop.name}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-[2.5rem] sm:leading-[1.1]">Overview</h1>
          <p className="mt-1.5 text-sm text-stone-500">
            {prettyRange(from, to)} <span className="text-stone-400">· compared with {prettyRange(addDays(from, -days), addDays(from, -1))}</span>
          </p>
        </div>
        {data && (
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${shop.name} ${from} to ${to}`,
                data.series.map((d) => ({
                  date: d.day,
                  sales_naira: naira(d.salesKobo),
                  sales_count: d.sales,
                  ...(data.withCost && { cost_of_goods_naira: naira(d.costKobo ?? 0) }),
                  expenses_naira: naira(d.expensesKobo),
                  ...(data.withCost && { profit_naira: naira(d.profitKobo ?? 0) }),
                  online_orders: d.orders,
                  store_visits: d.visits,
                }))
              )
            }
            className="flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-stone-900/10 transition hover:ring-stone-900/25"
          >
            <Download className="size-4" /> Download all days
          </button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Pills value={range === "custom" ? ("" as RangeKey) : range} onChange={(v) => setRange(v)} options={RANGES} label="Period" />
        <label className={cn("flex h-9 items-center gap-2 rounded-full px-3 text-sm ring-1 transition", range === "custom" ? "bg-ink text-white ring-ink" : "bg-white text-stone-600 ring-stone-900/10")}>
          <CalendarRange className="size-4 shrink-0" />
          <input
            type="date"
            aria-label="From"
            value={custom.from}
            max={custom.to}
            onChange={(e) => {
              if (!e.target.value) return;
              setCustom((c) => ({ ...c, from: e.target.value }));
              setRange("custom");
            }}
            className="w-[7.5rem] bg-transparent outline-none [color-scheme:light]"
          />
          <span aria-hidden>–</span>
          <input
            type="date"
            aria-label="To"
            value={custom.to}
            min={custom.from}
            max={rangeDates("7d").to}
            onChange={(e) => {
              if (!e.target.value) return;
              setCustom((c) => ({ ...c, to: e.target.value }));
              setRange("custom");
            }}
            className="w-[7.5rem] bg-transparent outline-none [color-scheme:light]"
          />
        </label>
      </div>

      {q.error && !data ? (
        <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{errorMessage(q.error)}</p>
      ) : !data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-40 rounded-3xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-3xl" />
        </div>
      ) : (
        <div className={cn("space-y-5 transition-opacity", loading && "opacity-60")}>
          <Figures data={data} grain={grain} metric={metric} onPick={setMetric} />
          {data.withCost && data.totals.noCostKobo! > 0 && (
            <Link href="/dashboard/products" className="flex items-start gap-3 rounded-2xl bg-marigold-50 p-4 text-sm text-marigold-700 ring-1 ring-marigold-100">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                <b className="font-semibold">{money(data.totals.noCostKobo!)}</b> of these sales had no cost price, so profit looks higher than it is. Add cost prices to your products →
              </span>
            </Link>
          )}
          <Body data={data} grain={grain} metric={metric} onMetric={setMetric} shopName={shop.name} />
        </div>
      )}
    </div>
  );
}

function Figures({ data, grain, metric, onPick }: { data: Overview; grain: ReturnType<typeof grainFor>; metric: Metric; onPick: (m: Metric) => void }) {
  const points = bucket(data.series, grain, ["salesKobo", "profitKobo", "orders", "visits"]);
  const cards: { key: Metric; label: string; value: string; now: number; before: number; spark: number[]; icon: React.ReactNode; color: string; note: string }[] = [
    {
      key: "sales",
      label: "Sales",
      value: money(data.totals.salesKobo),
      now: data.totals.salesKobo,
      before: data.previous.salesKobo,
      spark: points.map((p) => p.salesKobo),
      icon: <Banknote className="size-4" />,
      color: CHART.green,
      note: `${data.totals.sales.toLocaleString("en-NG")} paid sale${data.totals.sales === 1 ? "" : "s"}${data.totals.sales ? ` · ${money(Math.round(data.totals.salesKobo / data.totals.sales))} each on average` : ""}`,
    },
    ...(data.withCost
      ? [
          {
            key: "profit" as const,
            label: "Profit",
            value: money(data.totals.profitKobo ?? 0),
            now: data.totals.profitKobo ?? 0,
            before: data.previous.profitKobo ?? 0,
            spark: points.map((p) => p.profitKobo),
            icon: <TrendingUp className="size-4" />,
            color: CHART.deep,
            note: `After ${money(data.totals.costKobo ?? 0)} cost of goods and ${money(data.totals.expensesKobo)} expenses`,
          },
        ]
      : []),
    {
      key: "orders",
      label: "Online orders",
      value: data.totals.orders.toLocaleString("en-NG"),
      now: data.totals.orders,
      before: data.previous.orders,
      spark: points.map((p) => p.orders),
      icon: <ShoppingBag className="size-4" />,
      color: CHART.marigoldDeep,
      note: "Placed on your online store",
    },
    {
      key: "visits",
      label: "Store visits",
      value: data.totals.visits.toLocaleString("en-NG"),
      now: data.totals.visits,
      before: data.previous.visits,
      spark: points.map((p) => p.visits),
      icon: <Eye className="size-4" />,
      color: CHART.greenLight,
      note: data.totals.visits && data.totals.orders ? `${((data.totals.orders / data.totals.visits) * 100).toFixed(1)}% of visits became orders` : "People who opened your store page",
    },
  ];
  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", cards.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
      {cards.map((c) => {
        const pct = change(c.now, c.before);
        const up = pct != null && pct >= 0;
        const active = metric === c.key;
        return (
          <button
            key={c.key}
            type="button"
            onClick={() => onPick(c.key)}
            aria-pressed={active}
            className={cn(
              "group min-w-0 rounded-3xl p-5 text-left shadow-soft ring-1 transition",
              active ? "bg-brand-950 text-white ring-brand-950" : "bg-white ring-stone-900/5 hover:ring-stone-900/15"
            )}
          >
            <div className="flex items-center gap-2.5">
              <span className={cn("grid size-8 place-items-center rounded-xl", active ? "bg-white/10 text-marigold-300" : "bg-stone-100 text-stone-600")}>{c.icon}</span>
              <span className={cn("text-sm font-medium", active ? "text-white/80" : "text-stone-600")}>{c.label}</span>
              {pct != null && (
                <span
                  className={cn(
                    "ml-auto flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular",
                    up ? (active ? "bg-brand-500/25 text-brand-200" : "bg-brand-50 text-brand-700") : active ? "bg-red-500/20 text-red-200" : "bg-red-50 text-red-700"
                  )}
                >
                  {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                  {Math.abs(pct)}%
                </span>
              )}
            </div>
            <p className="mt-4 truncate text-[1.75rem] font-semibold leading-none tracking-tight tabular">{c.value}</p>
            <p className={cn("mt-2 line-clamp-2 min-h-8 text-xs", active ? "text-white/60" : "text-stone-500")}>{c.note}</p>
            <div className="mt-3">
              <Spark values={c.spark} color={active ? CHART.marigold : c.color} height={40} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Body({ data, grain, metric, onMetric, shopName }: { data: Overview; grain: ReturnType<typeof grainFor>; metric: Metric; onMetric: (m: Metric) => void; shopName: string }) {
  const points = bucket(data.series, grain, ["salesKobo", "profitKobo", "orders", "visits", "expensesKobo", "sales"]);
  const prev = bucket(data.previousSeries, grain, ["salesKobo", "profitKobo"]);
  const field = { sales: "salesKobo", profit: "profitKobo", orders: "orders", visits: "visits" } as const;
  const trend = points.map((p, i) => ({
    label: p.label,
    title: p.title,
    value: p[field[metric]] ?? 0,
    previous: metric === "sales" || metric === "profit" ? (prev[i]?.[field[metric] as "salesKobo" | "profitKobo"] ?? undefined) : undefined,
  }));
  const metricName = { sales: "Sales", profit: "Profit", orders: "Online orders", visits: "Store visits" }[metric];
  const per = grain === "day" ? "day" : grain;
  const best = points.reduce((b, p) => (p.salesKobo > (b?.salesKobo ?? -1) ? p : b), points[0]);
  const file = (what: string) => `${shopName} ${what} ${data.from} to ${data.to}`;
  const metrics: { value: Metric; label: string }[] = [
    { value: "sales", label: "Sales" },
    ...(data.withCost ? [{ value: "profit" as const, label: "Profit" }] : []),
    { value: "orders", label: "Orders" },
    { value: "visits", label: "Visits" },
  ];
  const busiest = data.hours.reduce((b, h) => (h.kobo > b.kobo ? h : b), data.hours[0]);
  const open = data.hours.filter((h) => h.hour >= 6 && h.hour <= 22);
  const topMax = Math.max(1, ...data.topProducts.map((p) => p.salesKobo));

  return (
    <>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title={`${metricName} per ${per}`}
          subtitle={
            best && best.salesKobo > 0 && metric === "sales" ? (
              <>
                Best {per}: <span className="font-medium text-ink">{best.title}</span>, {money(best.salesKobo)}
              </>
            ) : (
              "The dashed line is the period before"
            )
          }
          filename={file(metricName.toLowerCase())}
          csv={() =>
            trend.map((t) => ({
              period: t.title,
              [metricName.toLowerCase()]: metric === "sales" || metric === "profit" ? naira(t.value) : t.value,
              ...(t.previous != null && { period_before: naira(t.previous) }),
            }))
          }
          controls={
            <div className="hidden rounded-xl bg-stone-100 p-1 sm:flex" role="radiogroup" aria-label="Show">
              {metrics.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={metric === m.value}
                  onClick={() => onMetric(m.value)}
                  className={cn("h-7 rounded-lg px-3 text-xs font-semibold transition", metric === m.value ? "bg-white text-ink shadow-sm" : "text-stone-500 hover:text-ink")}
                >
                  {m.label}
                </button>
              ))}
            </div>
          }
        >
          <TrendChart
            data={trend}
            format={metric === "sales" || metric === "profit" ? "money" : "count"}
            color={{ sales: CHART.green, profit: CHART.deep, orders: CHART.marigoldDeep, visits: CHART.greenLight }[metric]}
            name={metricName}
            height={340}
          />
        </ChartCard>

        <ChartCard
          title="How people paid"
          subtitle={`${data.totals.sales.toLocaleString("en-NG")} paid sales`}
          filename={file("payment methods")}
          csv={() => data.methods.map((m) => ({ method: METHOD[m.method] ?? m.method, sales: m.count, amount_naira: naira(m.kobo) }))}
        >
          {data.methods.length ? (
            <Donut slices={data.methods.map((m) => ({ label: METHOD[m.method] ?? m.method, value: m.kobo }))} centerLabel="Paid" />
          ) : (
            <Empty text="No paid sales in this period." />
          )}
          {data.owed.kobo > 0 && (
            <Link href="/dashboard/debtors" className="mt-5 flex items-center gap-3 rounded-2xl bg-marigold-50 p-3.5 text-sm ring-1 ring-marigold-100">
              <span className="grid size-8 place-items-center rounded-xl bg-white text-marigold-700">
                <HandCoins className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold tabular text-ink">{money(data.owed.kobo)} still owed</span>
                <span className="block text-xs text-stone-500">
                  From {data.owed.count} credit sale{data.owed.count === 1 ? "" : "s"} in this period
                </span>
              </span>
            </Link>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="Money in and out"
          subtitle={
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Key color={CHART.green} label={`Sales ${money(data.totals.salesKobo)}`} />
              <Key color={CHART.marigold} label={`Expenses ${money(data.totals.expensesKobo)}`} />
              {data.withCost && <Key color={CHART.deep} label={`Profit ${money(data.totals.profitKobo ?? 0)}`} line />}
            </span>
          }
          filename={file("money in and out")}
          csv={() =>
            points.map((p) => ({ period: p.title, sales_naira: naira(p.salesKobo), expenses_naira: naira(p.expensesKobo), ...(data.withCost && { profit_naira: naira(p.profitKobo ?? 0) }) }))
          }
        >
          <InOutChart data={points.map((p) => ({ label: p.label, title: p.title, sales: p.salesKobo, expenses: p.expensesKobo, profit: data.withCost ? p.profitKobo : undefined }))} withProfit={data.withCost} height={360} />
        </ChartCard>

        <ChartCard
          title="Where the money went"
          subtitle={data.expenses.length ? `${money(data.totals.expensesKobo)} in expenses` : undefined}
          filename={file("expenses")}
          csv={() => data.expenses.map((e) => ({ category: EXPENSE_LABEL[e.category] ?? e.category, amount_naira: naira(e.kobo) }))}
        >
          {data.expenses.length ? (
            <Donut slices={data.expenses.map((e) => ({ label: EXPENSE_LABEL[e.category] ?? e.category, value: e.kobo }))} centerLabel="Spent" />
          ) : (
            <Empty text="No expenses recorded in this period." action={{ href: "/dashboard/expenses", label: "Record an expense" }} />
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="What sold"
          subtitle="Your top products by money taken"
          filename={file("top products")}
          csv={() => data.topProducts.map((p) => ({ product: p.name, quantity: p.quantity, sales_naira: naira(p.salesKobo), ...(data.withCost && { profit_naira: p.profitKobo == null ? "" : naira(p.profitKobo) }) }))}
        >
          {data.topProducts.length ? (
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[34rem] table-fixed text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium text-stone-500">
                    <th className="px-5 pb-3 font-medium">Product</th>
                    <th className="w-16 pb-3 text-right font-medium">Sold</th>
                    <th className="w-36 pb-3 pl-4 text-right font-medium">Sales</th>
                    {data.withCost && <th className="w-40 px-5 pb-3 text-right font-medium">Profit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-dashed divide-stone-200 border-t border-stone-100">
                  {data.topProducts.map((p, i) => (
                    <tr key={`${p.id}-${p.name}`}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="w-4 shrink-0 text-xs tabular text-stone-400">{i + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{p.name}</p>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                              <div className="h-full rounded-full bg-brand-700" style={{ width: `${(p.salesKobo / topMax) * 100}%` }} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-right tabular text-stone-600">{p.quantity.toLocaleString("en-NG")}</td>
                      <td className="py-3 pl-4 text-right font-medium tabular">{money(p.salesKobo)}</td>
                      {data.withCost && (
                        <td className={cn("px-5 py-3 text-right tabular", p.profitKobo == null ? "text-stone-400" : p.profitKobo < 0 ? "text-red-700" : "text-brand-700")}>
                          {p.profitKobo == null ? "No cost price" : money(p.profitKobo)}
                          {p.profitKobo != null && p.missingCost && <span className="block text-[11px] text-stone-400">Some sold without cost</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty text="Nothing sold in this period yet." />
          )}
        </ChartCard>

        <ChartCard
          title="Busiest hours"
          subtitle={busiest.kobo > 0 ? `Most money comes in around ${hourLabel(busiest.hour)}` : "When paid sales happen"}
          filename={file("busiest hours")}
          csv={() => data.hours.map((h) => ({ hour: hourLabel(h.hour), sales: h.count, amount_naira: naira(h.kobo) }))}
        >
          <Bars data={open.map((h) => ({ label: hourLabel(h.hour), title: `${hourLabel(h.hour)} – ${hourLabel((h.hour + 1) % 24)}`, value: h.kobo }))} format="money" height={240} name="Sales" />
        </ChartCard>
      </div>
    </>
  );
}

function Key({ color, label, line }: { color: string; label: string; line?: boolean }) {
  return (
    <span className="flex items-center gap-1.5 tabular">
      <span className={line ? "h-0.5 w-3 rounded" : "size-2.5 rounded-[3px]"} style={{ background: color }} />
      {label}
    </span>
  );
}

function Empty({ text, action }: { text: string; action?: { href: string; label: string } }) {
  return (
    <div className="grid h-44 place-content-center justify-items-center gap-3 rounded-2xl border border-dashed border-stone-200 text-center text-sm text-stone-500">
      {text}
      {action && (
        <Link href={action.href} className="rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white">
          {action.label}
        </Link>
      )}
    </div>
  );
}
