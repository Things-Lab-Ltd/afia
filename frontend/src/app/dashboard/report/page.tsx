"use client";

import { ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, Copy, ImageDown, MessageCircle, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { money } from "@/lib/format";
import { useApi } from "@/lib/query";
import { change, prettyDay, prettyRange } from "@/lib/reportRange";
import { useSeller } from "@/lib/seller";
import { downloadPng } from "@/components/charts/ChartCard";
import { Bars } from "@/components/charts/Charts";
import { Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Period = "day" | "week";
interface OwnerReport {
  period: Period;
  from: string;
  to: string;
  salesKobo: number;
  salesCount: number;
  previousSalesKobo: number;
  profitKobo: number | null;
  expensesKobo: number | null;
  missingCost: boolean;
  top: { name: string; quantity: number }[];
  owed: { kobo: number; customers: number };
  waitingOrders: number;
  lowStock: number;
  visits: number;
  text: string;
}
interface Overview {
  series: { day: string; salesKobo: number }[];
  hours: { hour: number; kobo: number }[];
}

const hourLabel = (h: number) => (h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`);
const weekday = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" });

export default function ReportPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <ReportView />
    </Suspense>
  );
}

// The day or the week as one card: made to be saved as a picture and posted to the owner's own
// WhatsApp, with the same figures as plain text for anyone who prefers a message.
function ReportView() {
  const params = useSearchParams();
  const router = useRouter();
  const period: Period = params.get("period") === "week" ? "week" : "day";
  const { shop, shopPath } = useSeller();
  const { user } = useAuth();
  const toast = useToast();
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  const reportQ = useApi<{ report: OwnerReport }>(shop && shopPath(`/owner-report?period=${period}`));
  const report = reportQ.data?.report.period === period ? reportQ.data.report : null;
  const chartQ = useApi<Overview>(report && shopPath(`/reports/overview?from=${report.from}&to=${report.to}`));

  if (!shop) return null;
  const ownNumber = user?.phone?.replace(/\D/g, "") ?? "";
  const filename = `${shop.name} report ${report?.from ?? ""}`;

  const picture = async (share: boolean) => {
    if (!card.current) return;
    setBusy(true);
    try {
      if (share && typeof navigator.share === "function") {
        const { toBlob } = await import("html-to-image");
        const blob = await toBlob(card.current, { pixelRatio: 2, backgroundColor: "#f7f6f2" });
        const file = blob && new File([blob], `${filename}.png`, { type: "image/png" });
        if (file && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: `${shop.name} report` }).catch(() => {});
          return;
        }
      }
      await downloadPng(card.current, filename);
      if (share) toast("Saved the picture. Send it from your gallery.");
    } catch {
      toast("Couldn't make the picture. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <header>
        <p className="text-sm font-medium text-stone-500">{shop.name}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-[2.5rem] sm:leading-[1.1]">Shop report</h1>
        <p className="mt-1.5 text-sm text-stone-500">Your {period === "day" ? "day" : "week"} on one card. Save it, or send it to your own WhatsApp to keep it.</p>
      </header>
      <Pills value={period} onChange={(p) => router.replace(`/dashboard/report?period=${p}`)} options={[{ value: "day", label: "Today" }, { value: "week", label: "Last week" }]} label="Period" />

      {!report ? (
        reportQ.error ? <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{errorMessage(reportQ.error)}</p> : <Skeleton className="h-[36rem] max-w-[30rem] rounded-3xl" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,30rem)_minmax(0,22rem)] lg:items-start 2xl:grid-cols-[minmax(0,30rem)_minmax(0,22rem)_minmax(0,1fr)]">
          <div ref={card} className="overflow-hidden rounded-3xl bg-white shadow-soft ring-1 ring-stone-900/5">
            <ReportCard report={report} shopName={shop.name} chart={chartQ.data ?? null} />
          </div>

          <aside className="space-y-3 lg:sticky lg:top-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => picture(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-700 px-4 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:opacity-60"
            >
              <Share2 className="size-4" /> Share the picture
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => picture(false)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold ring-1 ring-stone-900/10 transition hover:ring-stone-900/25 disabled:opacity-60"
            >
              <ImageDown className="size-4" /> Save as picture
            </button>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/${ownNumber}?text=${encodeURIComponent(report.text)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-white px-3 text-sm font-semibold ring-1 ring-stone-900/10 transition hover:ring-stone-900/25"
              >
                <MessageCircle className="size-4 text-[#1da851]" /> Send as text
              </a>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(report.text).then(
                    () => toast("Copied"),
                    () => toast("Couldn't copy", "error")
                  )
                }
                className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-white px-3 text-sm font-semibold ring-1 ring-stone-900/10 transition hover:ring-stone-900/25"
              >
                <Copy className="size-4" /> Copy text
              </button>
            </div>
            <Link
              href="/dashboard/reports"
              className="flex items-center gap-3 rounded-2xl bg-white p-4 text-sm ring-1 ring-stone-900/5 transition hover:ring-stone-900/15"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <ChartNoAxesCombined className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">See the full overview</span>
                <span className="block text-xs text-stone-500">Charts for any dates, with downloads</span>
              </span>
            </Link>
            <p className="px-1 text-xs text-stone-500">Get this every day or every Monday: Alerts settings, “Shop report”.</p>
          </aside>

          {/* Big screens: the text version beside the card, as it will read in WhatsApp. */}
          <section className="hidden rounded-3xl bg-white p-5 shadow-soft ring-1 ring-stone-900/5 2xl:block">
            <h2 className="font-semibold">The text version</h2>
            <p className="mt-0.5 text-sm text-stone-500">What &ldquo;Send as text&rdquo; and &ldquo;Copy text&rdquo; give you.</p>
            <div className="mt-4 rounded-2xl bg-[#e7f6e0] p-4">
              <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-stone-800">{report.text}</p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function ReportCard({ report, shopName, chart }: { report: OwnerReport; shopName: string; chart: Overview | null }) {
  const pct = change(report.salesKobo, report.previousSalesKobo);
  const day = report.period === "day";
  const bars = chart
    ? day
      ? chart.hours.filter((h) => h.hour >= 7 && h.hour <= 21).map((h) => ({ label: hourLabel(h.hour), title: `${hourLabel(h.hour)} – ${hourLabel(h.hour + 1)}`, value: h.kobo }))
      : chart.series.map((d) => ({ label: weekday.format(Date.parse(`${d.day}T00:00:00Z`)), title: prettyDay(d.day), value: d.salesKobo }))
    : null;
  const afterExpenses = report.profitKobo != null && report.expensesKobo ? report.profitKobo - report.expensesKobo : null;

  const tiles: { label: string; value: string; note?: string; tone?: "warn" }[] = [
    ...(report.profitKobo != null
      ? [{ label: "Profit on goods", value: money(report.profitKobo), note: report.missingCost ? "Some items have no cost price" : afterExpenses != null ? `${money(afterExpenses)} after expenses` : undefined }]
      : []),
    ...(report.expensesKobo ? [{ label: "Expenses", value: money(report.expensesKobo) }] : []),
    { label: "Owed to you", value: money(report.owed.kobo), note: report.owed.customers ? `${report.owed.customers} customer${report.owed.customers === 1 ? "" : "s"}` : "Nobody owes you", tone: report.owed.kobo ? ("warn" as const) : undefined },
    { label: "Store visits", value: report.visits.toLocaleString("en-NG") },
    ...(report.waitingOrders ? [{ label: "Orders waiting", value: String(report.waitingOrders), tone: "warn" as const }] : []),
    ...(report.lowStock ? [{ label: "Running low", value: `${report.lowStock} product${report.lowStock === 1 ? "" : "s"}`, tone: "warn" as const }] : []),
  ];

  return (
    <>
      <div className="bg-brand-950 px-6 pb-6 pt-5 text-white">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="truncate font-semibold">{shopName}</span>
          <span className="shrink-0 text-white/60">{day ? prettyDay(report.from) : prettyRange(report.from, report.to)}</span>
        </div>
        <p className="mt-6 text-sm text-white/70">{day ? "Sales today" : "Sales last week"}</p>
        <div className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-2">
          <p className="text-[2.6rem] font-semibold leading-none tracking-tight tabular">{money(report.salesKobo)}</p>
          {pct != null && (
            <span className={cn("mb-1 flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular", pct >= 0 ? "bg-brand-500/25 text-brand-200" : "bg-red-500/20 text-red-200")}>
              {pct >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(pct)}% vs {day ? "yesterday" : "the week before"}
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-white/70">
          {report.salesCount.toLocaleString("en-NG")} sale{report.salesCount === 1 ? "" : "s"}
          {report.salesCount ? ` · ${money(Math.round(report.salesKobo / report.salesCount))} on average` : ""}
        </p>
      </div>

      <div className="px-6 pt-5">
        <p className="text-xs font-medium text-stone-500">{day ? "Sales by the hour" : "Sales each day"}</p>
        <div className="mt-2">{bars ? <Bars data={bars} format="money" height={120} name="Sales" /> : <div className="h-[120px] animate-pulse rounded-xl bg-stone-100" />}</div>
      </div>

      <dl className="grid grid-cols-2 gap-px border-y border-stone-100 bg-stone-100 mt-5">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 bg-white px-6 py-4">
            <dt className="text-xs text-stone-500">{t.label}</dt>
            <dd className={cn("mt-1 truncate text-lg font-semibold tracking-tight tabular", t.tone === "warn" ? "text-marigold-700" : "text-ink")}>{t.value}</dd>
            {t.note && <dd className="mt-0.5 truncate text-[11px] text-stone-500">{t.note}</dd>}
          </div>
        ))}
      </dl>

      <div className="px-6 py-5">
        <p className="text-xs font-medium text-stone-500">Best sellers</p>
        {report.top.length ? (
          <ol className="mt-2 divide-y divide-dashed divide-stone-200">
            {report.top.map((t, i) => (
              <li key={t.name} className="flex items-center gap-3 py-2 text-sm">
                <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-stone-100 text-xs font-semibold tabular text-stone-600">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                <span className="shrink-0 tabular text-stone-500">{t.quantity} sold</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-stone-500">Nothing sold yet.</p>
        )}
      </div>
      <p className="border-t border-stone-100 px-6 py-3 text-[11px] text-stone-400">
        Made with <span className="font-semibold text-brand-700">{BRAND}</span>
      </p>
    </>
  );
}
