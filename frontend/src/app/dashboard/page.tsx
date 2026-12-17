"use client";

import { storeUrl } from "@/lib/config";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, PackagePlus, Plus, ReceiptText, Share2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money } from "@/lib/format";
import FitAmount from "@/components/ui/FitAmount";
import { useLiveVersion } from "@/lib/realtime";
import ShiftCard from "@/components/seller/ShiftCard";
import PinCard from "@/components/seller/PinCard";
import { useSeller } from "@/lib/seller";
import type { Summary } from "@/lib/types";
import { EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import { useAttention } from "@/lib/attention";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/lib/i18n";
import { RollLine } from "@/components/seller/InvoiceRow";
import ClosedSwitch from "@/components/seller/ClosedSwitch";
import { isTemporarilyClosed } from "@/lib/hours";

const greetingKey = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Lagos" }).format(new Date()));
  return h < 12 ? "home.morning" : h < 17 ? "home.afternoon" : "home.evening";
};

export default function SellerHome() {
  const { user } = useAuth();
  const { shop, shopPath, can } = useSeller();
  const toast = useToast();
  const { t } = useT();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Reloads when a sale is recorded, paid or cancelled anywhere in this shop.
  const live = useLiveVersion("sales", shop?.id);

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<Summary>(shopPath("/summary"), { auth: true })
      .then((s) => !cancelled && setSummary(s))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath, live]);

  const link = shop ? storeUrl(shop) : "";
  const shareStore = async () => {
    if (!shop) return;
    if (navigator.share) {
      await navigator.share({ title: shop.name, text: `Visit ${shop.name} on Afia`, url: link }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(link);
      toast(t("home.linkCopied"));
    }
  };

  const attention = useAttention();
  const mine = summary?.scope === "mine";
  // Only what applies to this shop and this person; each goes to the screen that deals with it.
  const needs = [
    { n: attention?.orders, label: t("home.ordersToConfirm"), href: "/dashboard/orders" },
    { n: summary?.unpaid.count, label: t("home.waitingPaid"), amount: summary && money(summary.unpaid.salesKobo), href: "/dashboard/sales?status=UNPAID" },
    { n: summary?.lowStockCount, label: t("home.lowStock"), href: "/dashboard/products?filter=low" },
    { n: attention?.approvals, label: t("home.toApprove"), href: "/dashboard/approvals" },
    { n: attention?.questions, label: t("home.buyerQuestions"), href: "/dashboard/questions" },
    { n: attention?.disputes, label: t("home.problems"), href: "/dashboard/disputes" },
  ].filter((x): x is typeof x & { n: number } => Boolean(x.n));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
          {t(greetingKey())}
          {user?.name ? `, ${user.name.split(" ")[0]}` : ""}
        </p>
        <h1 className="mt-1 font-display text-[clamp(2rem,8vw,2.6rem)] font-bold leading-[0.95] tracking-tight text-brand-950 [font-stretch:80%]">
          {t(mine ? "home.yourSalesAt" : "home.howShopIsDoing", { shop: shop?.name ?? "" })}
        </h1>
      </div>

      {shop?.type === "PHYSICAL" && isTemporarilyClosed(shop.closedUntil) && <ClosedSwitch />}

      <ShiftCard />
      <PinCard />

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* Phones: till, then actions and "needs you", then latest sales. Desktop: actions on the right. */}
      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-start [&>*]:min-w-0">
          {/* Today's till roll: the money first, exact, never shortened. */}
          <section className="relative rounded-t-[28px] rounded-b-md bg-white px-5 pb-5 pt-4 shadow-soft lg:col-start-1 lg:row-start-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t(mine ? "home.yourTakenToday" : "home.takenToday")}</p>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-400">{todayLabel()}</p>
            </div>
            {summary ? (
              <>
                <FitAmount className="mt-2 leading-none tracking-tight text-brand-950 [font-stretch:78%]" max="3.75rem">
                  {money(summary.today.salesKobo)}
                </FitAmount>
                <p className="mt-1.5 text-sm text-stone-600">{summary.today.count === 1 ? t("home.oneSale") : t("home.salesCount", { count: summary.today.count })}</p>
              </>
            ) : (
              <Skeleton className="mt-3 h-14 w-56" />
            )}
            <div aria-hidden className="my-4 border-t-2 border-dashed border-stone-200" />
            <div className="flex items-end gap-5">
              <div className="min-w-0 flex-1">{summary ? <WeekBars days={summary.daily} label={t("home.last7Days")} /> : <Skeleton className="h-12" />}</div>
              <div className="min-w-0 text-right">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.thisWeek")}</p>
                {summary ? (
                  <FitAmount className="leading-none tracking-tight [font-stretch:80%]" max="1.6rem">
                    {money(summary.week.salesKobo)}
                  </FitAmount>
                ) : (
                  <Skeleton className="mt-1 h-6 w-24" />
                )}
              </div>
            </div>
            {/* Torn paper edge. */}
            <div
              aria-hidden
              className="absolute inset-x-0 -bottom-2.5 h-3"
              style={{ background: "linear-gradient(-45deg, transparent 6px, white 0) 0 0 / 12px 12px repeat-x, linear-gradient(45deg, transparent 6px, white 0) 0 0 / 12px 12px repeat-x" }}
            />
          </section>

        <div className="space-y-6 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {/* Recording a sale is the job most days: it gets the big button. */}
          <div>
            <Link
              href="/dashboard/sales/new?paid=1"
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-brand-700 text-lg font-semibold text-white shadow-lift transition hover:bg-brand-800 active:scale-[0.99]"
            >
              <Plus className="size-5" /> {t("home.recordSale")}
            </Link>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <SmallAction href="/dashboard/sales/new" icon={<ReceiptText className="size-4" />} label={t("home.newInvoice")} />
              {can("product.edit") ? (
                <SmallAction href="/dashboard/products/new" icon={<PackagePlus className="size-4" />} label={t("home.addProduct")} />
              ) : (
                <SmallAction href="/dashboard/products" icon={<PackagePlus className="size-4" />} label={t("home.checkStock")} />
              )}
              <SmallAction onClick={shareStore} icon={<Share2 className="size-4" />} label={t("home.shareStore")} />
            </div>
          </div>

          <section aria-label={t("home.needsYou")}>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.needsYou")}</h2>
            {!summary ? (
              <Skeleton className="h-10" />
            ) : needs.length === 0 ? (
              <p className="flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-800">
                <CheckCircle2 className="size-4" /> {t("home.allClear")}
              </p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {needs.map((x) => (
                  <li key={x.href}>
                    <Link href={x.href} className="flex h-10 items-center gap-2 rounded-full bg-white pl-3 pr-1.5 text-sm font-semibold shadow-soft ring-1 ring-stone-900/5 transition hover:ring-brand-200">
                      <span className="size-2 shrink-0 rounded-full bg-marigold-400" aria-hidden />
                      {x.label}
                      {x.amount && <span className="font-bold text-marigold-700 tabular">{x.amount}</span>}
                      <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-stone-100 px-2 text-xs font-bold tabular">{x.n}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {summary && summary.lowStock.length > 0 && (
            <section className="rounded-3xl bg-white px-4 py-3 shadow-soft">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.lowStock")}</h2>
                <Link href="/dashboard/products?filter=low" className="text-sm font-semibold text-brand-700">
                  {t("home.seeAll")}
                </Link>
              </div>
              <ul>
                {summary.lowStock.map((p) => (
                  <li key={p.id}>
                    <Link href={`/dashboard/products/${p.id}`} className="flex items-center gap-3 border-b border-dashed border-stone-200 py-2.5 last:border-0">
                      <ProductThumb src={p.images[0]?.url} name={p.name} className="size-10 rounded-xl" />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                      <span className={`font-display text-xl font-bold tabular [font-stretch:80%] ${p.quantity === 0 ? "text-stone-400" : "text-marigold-700"}`}>
                        {p.quantity === 0 ? t("home.soldOut") : p.quantity}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
          <section aria-label={t("home.latestSales")} className="rounded-3xl bg-white px-4 pb-1 pt-3 shadow-soft lg:col-start-1 lg:row-start-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.latestSales")}</h2>
              <Link href="/dashboard/sales" className="flex items-center gap-1 text-sm font-semibold text-brand-700">
                {t("home.allSales")} <ArrowRight className="size-4" />
              </Link>
            </div>
            {!summary ? (
              <div className="space-y-2 py-3">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : summary.recent.length === 0 ? (
              <EmptyState icon={<ReceiptText className="size-7" />} title={t("home.noSales")} body={t("home.noSalesBody")} />
            ) : (
              <div>
                {summary.recent.map((inv) => (
                  <RollLine key={inv.id} invoice={inv} viewerId={user?.id} />
                ))}
              </div>
            )}
          </section>
      </div>
    </div>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const todayLabel = () => dayFmt.format(new Date());
const BAR_DAY = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" });

// The last seven days as small bars, today in marigold. Exact amounts are in each bar's label.
function WeekBars({ days, label }: { days: { day: string; salesKobo: number }[]; label: string }) {
  const max = Math.max(...days.map((d) => d.salesKobo), 1);
  return (
    <div>
      <ul className="flex h-12 items-end gap-1.5" aria-label={label}>
        {days.map((d, i) => {
          const today = i === days.length - 1;
          const pct = d.salesKobo === 0 ? 0 : Math.max(10, (d.salesKobo / max) * 100);
          const name = today ? "Today" : BAR_DAY.format(new Date(`${d.day}T12:00:00Z`));
          return (
            <li key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${name}: ${money(d.salesKobo)}`}>
              <span className="sr-only">{`${name}: ${money(d.salesKobo)}`}</span>
              <span className={cn("block w-full rounded-md", today ? "bg-marigold-400" : pct ? "bg-brand-100" : "bg-stone-100")} style={{ height: pct ? `${pct}%` : 4 }} />
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[11px] font-semibold text-stone-400">{label}</p>
    </div>
  );
}

function SmallAction({ href, onClick, icon, label }: { href?: string; onClick?: () => void; icon: React.ReactNode; label: string }) {
  // Icon over label on phones (three to a row), side by side from sm up.
  const cls = "flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl bg-white px-1.5 text-xs font-semibold sm:h-12 sm:flex-row sm:gap-1.5 sm:text-sm text-stone-800 shadow-soft ring-1 ring-stone-900/5 transition hover:ring-brand-200";
  const inner = (
    <>
      <span className="shrink-0 text-brand-700">{icon}</span>
      <span className="truncate">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}
