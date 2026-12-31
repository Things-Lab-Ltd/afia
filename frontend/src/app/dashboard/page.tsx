"use client";

import { useApi } from "@/lib/query";
import { storeUrl } from "@/lib/config";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2, ChevronRight, Copy, PackagePlus, Plus, ReceiptText, Share2 } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money } from "@/lib/format";
import FitAmount from "@/components/ui/FitAmount";
import ShiftCard from "@/components/seller/ShiftCard";
import PinCard from "@/components/seller/PinCard";
import { FollowerLine } from "@/components/seller/Followers";
import { useSeller } from "@/lib/seller";
import type { Summary } from "@/lib/types";
import { EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";
import { useAttention } from "@/lib/attention";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/lib/i18n";
import { RollLine, rollState, rollTime, type RollInvoice } from "@/components/seller/InvoiceRow";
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
  // Fresh after any sale recorded, paid or cancelled, here or on a staff phone.
  const summaryQuery = useApi<Summary>(shop && shopPath("/summary"));
  const summary = summaryQuery.data ?? null;
  const error = summaryQuery.error && !summary ? errorMessage(summaryQuery.error) : null;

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
  const count = (n: number) => (n === 1 ? t("home.oneSale") : t("home.salesCount", { count: n }));
  const copyLink = async () => {
    await navigator.clipboard.writeText(link);
    toast(t("home.linkCopied"));
  };

  const actions = (
    <>
      {can("product.edit") ? (
        <SmallAction href="/dashboard/products/new" icon={<PackagePlus className="size-4" />} label={t("home.addProduct")} />
      ) : (
        <SmallAction href="/dashboard/products" icon={<PackagePlus className="size-4" />} label={t("home.checkStock")} />
      )}
      <SmallAction onClick={shareStore} icon={<Share2 className="size-4" />} label={t("home.shareStore")} />
    </>
  );
  const recordSale = (
    <Link
      href="/dashboard/sales/new?paid=1"
      className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-brand-700 px-7 text-lg font-semibold text-white shadow-lift transition hover:bg-brand-800 active:scale-[0.99]"
    >
      <Plus className="size-5" /> {t("home.recordSale")}
    </Link>
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
            {todayLabel()} · {t(greetingKey())}
            {user?.name ? `, ${user.name.split(" ")[0]}` : ""}
          </p>
          <h1 className="mt-1.5 font-display text-[clamp(2.1rem,6vw,3.4rem)] font-semibold leading-[0.92] tracking-tight text-brand-950">
            {mine ? t("home.yourSalesAt", { shop: shop?.name ?? "" }) : t("home.shopToday", { shop: shop?.name ?? "" })}
          </h1>
        </div>
        {/* Desktop: the actions sit in the header. Phones get them under the figures. */}
        <div className="hidden items-center gap-2 lg:flex [&>a:not(:last-child)]:h-12 [&>button]:h-12">
          {actions}
          {recordSale}
        </div>
      </header>

      {shop?.type === "PHYSICAL" && isTemporarilyClosed(shop.closedUntil) && <ClosedSwitch />}
      <ShiftCard />
      <PinCard />
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* Phones: one short row so what needs you is on the first screen. */}
      <section aria-label={t("home.takenToday")} className="grid grid-cols-3 overflow-hidden rounded-3xl bg-brand-950 text-white lg:hidden">
        <MiniFigure label={t("home.today")} value={summary && money(summary.today.salesKobo)} />
        <MiniFigure label={t("home.thisMonth")} value={summary && money(summary.month.salesKobo)} />
        <MiniFigure
          label={t("home.unpaid")}
          value={summary && money(summary.unpaid.salesKobo)}
          href={summary?.unpaid.count ? "/dashboard/sales?status=UNPAID" : undefined}
          accent
        />
      </section>

      {/* Desktop: the ledger band, four exact figures, each in its own column so none can shrink away. */}
      <section className="relative hidden overflow-hidden lg:grid rounded-[28px] bg-brand-950 text-white lg:grid-cols-[1.5fr_1fr_1fr_1fr] lg:py-7">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-80 rounded-full bg-brand-600/30 blur-3xl" />
        <Figure className="col-span-2 lg:col-span-1" label={t(mine ? "home.yourTakenToday" : "home.takenToday")} value={summary && money(summary.today.salesKobo)} sub={summary && count(summary.today.count)} max="5.25rem" big />
        <Figure label={t("home.thisWeek")} value={summary && money(summary.week.salesKobo)} sub={summary && count(summary.week.count)} />
        <Figure label={t("home.thisMonth")} value={summary && money(summary.month.salesKobo)} sub={summary && count(summary.month.count)} />
        <Figure
          className="col-span-2 lg:col-span-1"
          label={t("home.waitingPaid")}
          value={summary && money(summary.unpaid.salesKobo)}
          sub={summary && t("home.unpaidCount", { count: summary.unpaid.count })}
          href={summary?.unpaid.count ? "/dashboard/sales?status=UNPAID" : undefined}
          linkLabel={t("home.seeWho")}
          accent
        />
      </section>

      {/* Phones: needs you, the week, latest sales, store (the columns dissolve so each card takes its own order).
          Desktop: week and sales left; needs you and store right. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.75fr_1fr] lg:items-start [&>*]:min-w-0">
        <div className="contents lg:block lg:space-y-6">
          <section className="order-2 rounded-3xl bg-white p-5 shadow-soft lg:order-none">
            {summary ? <WeekChart days={summary.daily} t={t} /> : <Skeleton className="h-52" />}
          </section>

          <section aria-label={t("home.latestSales")} className="order-3 rounded-3xl lg:order-none bg-white px-5 pb-2 pt-4 shadow-soft">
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
              <>
                {/* Phones: till lines. Desktop: a table with the number and who recorded it. */}
                <div className="lg:hidden">
                  {summary.recent.map((inv) => (
                    <RollLine key={inv.id} invoice={inv} viewerId={user?.id} />
                  ))}
                </div>
                <SalesTable rows={summary.recent} viewerId={user?.id} t={t} />
              </>
            )}
          </section>

        </div>
        <div className="contents lg:sticky lg:top-6 lg:block lg:space-y-6">
          <section aria-label={t("home.needsYou")} className="order-1 rounded-3xl lg:order-none bg-white px-5 pb-2 pt-4 shadow-soft">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.needsYou")}</h2>
            {!summary ? (
              <Skeleton className="my-3 h-24" />
            ) : needs.length === 0 ? (
              <p className="my-3 flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-800">
                <CheckCircle2 className="size-4" /> {t("home.allClear")}
              </p>
            ) : (
              <ul>
                {needs.map((x) => (
                  <li key={x.href}>
                    <Link href={x.href} className="flex items-center gap-3 border-b border-dashed border-stone-200 py-3.5 font-semibold last:border-0 hover:text-brand-800">
                      <span className="size-2 shrink-0 rounded-full bg-marigold-400" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{x.label}</span>
                      {x.amount && <span className="shrink-0 font-bold text-marigold-700 tabular">{x.amount}</span>}
                      <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-stone-100 px-2 text-xs font-bold tabular">{x.n}</span>
                      <ChevronRight className="size-4 shrink-0 text-stone-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {/* Phones record a sale with the + in the bottom bar; these are the other shortcuts. */}
          <div className="order-4 grid grid-cols-2 gap-2 lg:hidden">{actions}</div>
          <section className="order-5 rounded-3xl bg-white px-5 pb-5 pt-4 shadow-soft lg:order-none">
            {summary && summary.lowStock.length > 0 && (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.lowStock")}</h2>
                  <Link href="/dashboard/products?filter=low" className="text-sm font-semibold text-brand-700">
                    {t("home.seeAll")}
                  </Link>
                </div>
                <ul className="mb-4">
                  {summary.lowStock.map((p) => (
                    <li key={p.id}>
                      <Link href={`/dashboard/products/${p.id}`} className="flex items-center gap-3 border-b border-dashed border-stone-200 py-2.5 last:border-0">
                        <ProductThumb src={p.images[0]?.url} name={p.name} className="size-10 rounded-xl" />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                        <span className={cn("font-display text-2xl font-semibold tabular", p.quantity === 0 ? "text-xl text-stone-400" : "text-marigold-700")}>
                          {p.quantity === 0 ? t("home.soldOut") : p.quantity}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.storeLink")}</h2>
            <div className="mt-2 flex items-center gap-2 rounded-2xl bg-brand-50 p-3">
              <p className="min-w-0 flex-1 truncate text-sm font-bold text-brand-900">{link.replace(/^https?:\/\//, "")}</p>
              <button type="button" onClick={copyLink} className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold shadow-soft">
                <Copy className="size-4" /> {t("home.copy")}
              </button>
              <a href={link} target="_blank" rel="noopener" className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold shadow-soft">
                <ArrowUpRight className="size-4" /> {t("home.open")}
              </a>
            </div>
            <FollowerLine href="/dashboard/promotions?tab=flash" flat />
          </section>
        </div>
      </div>
    </div>
  );
}

type T = ReturnType<typeof useT>["t"];
const dayFmt = new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const todayLabel = () => dayFmt.format(new Date());
const BAR_DAY = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" });

// One figure in the phone money row: label over an exact amount that shrinks to fit.
function MiniFigure({ label, value, href, accent }: { label: string; value: string | null | undefined; href?: string; accent?: boolean }) {
  const body = (
    <>
      <p className={cn("truncate text-[10px] font-bold uppercase tracking-[0.14em]", accent ? "text-marigold-400" : "text-brand-200")}>
        {label}
        {href && " →"}
      </p>
      {value ? (
        <FitAmount className={cn("mt-1 leading-none", accent && "text-marigold-400")} max="1.375rem">
          {value}
        </FitAmount>
      ) : (
        <Skeleton className="mt-1.5 h-5 w-16 bg-white/10" />
      )}
    </>
  );
  const cls = "min-w-0 border-l-2 border-dashed border-white/10 px-3.5 py-3.5 first:border-l-0";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

// One figure in the ledger band. The amount sizes itself to its column (FitAmount), never shortened.
function Figure({
  label,
  value,
  sub,
  max = "2.75rem",
  big,
  accent,
  href,
  linkLabel,
  className,
}: {
  label: string;
  value: string | null | undefined;
  sub?: string | null;
  max?: string;
  big?: boolean;
  accent?: boolean;
  href?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative min-w-0 border-t-2 border-dashed border-white/10 px-5 py-5 first:border-t-0 lg:border-l-2 lg:border-t-0 lg:px-7 lg:py-0 lg:first:border-l-0",
        className
      )}
    >
      <p className={cn("text-[11px] font-bold uppercase tracking-[0.16em]", accent ? "text-marigold-400" : "text-brand-200")}>{label}</p>
      {value ? (
        <FitAmount className={cn("mt-2 leading-none tracking-tight", accent && "text-marigold-400")} max={big ? max : "2.75rem"}>
          {value}
        </FitAmount>
      ) : (
        <Skeleton className={cn("mt-3 bg-white/10", big ? "h-14 w-56" : "h-9 w-32")} />
      )}
      {sub && (
        <p className="mt-2 text-sm text-brand-200">
          {sub}
          {href && (
            <Link href={href} className="ml-2 font-semibold text-white underline-offset-2 hover:underline">
              {linkLabel} →
            </Link>
          )}
        </p>
      )}
    </div>
  );
}

// The last seven days, with the exact amount over each bar where there's room.
function WeekChart({ days, t }: { days: { day: string; salesKobo: number }[]; t: T }) {
  const max = Math.max(...days.map((d) => d.salesKobo), 1);
  const best = days.reduce((a, b) => (b.salesKobo > a.salesKobo ? b : a), days[0]);
  const name = (d: { day: string }, i: number) => (i === days.length - 1 ? "Today" : BAR_DAY.format(new Date(`${d.day}T12:00:00Z`)));
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{t("home.last7Days")}</h2>
        {best.salesKobo > 0 && (
          <p className="text-sm text-stone-500">
            {t("home.bestDay", { day: name(best, days.indexOf(best)), amount: "" }).replace(/,\s*$/, ",")}{" "}
            <span className="font-bold text-ink tabular">{money(best.salesKobo)}</span>
          </p>
        )}
      </div>
      <div className="relative">
      {best.salesKobo === 0 && (
        <p className="absolute inset-x-0 top-1/2 z-10 mx-auto max-w-xs -translate-y-1/2 px-4 text-center text-sm text-stone-500">{t("home.noSalesWeek")}</p>
      )}
      <ul className="mt-4 flex h-32 items-end gap-1 sm:h-48 sm:gap-3">
        {days.map((d, i) => {
          const today = i === days.length - 1;
          const pct = d.salesKobo === 0 ? 0 : Math.max(6, (d.salesKobo / max) * 100);
          return (
            <li key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
              {d.salesKobo > 0 && <span className={cn("hidden whitespace-nowrap text-[11px] font-bold tabular xl:block", today ? "text-ink" : "text-stone-500")}>{money(d.salesKobo)}</span>}
              <span className="sr-only xl:hidden">{`${name(d, i)}: ${money(d.salesKobo)}`}</span>
              <span className={cn("block w-full rounded-xl", today ? "bg-marigold-400" : pct ? "bg-brand-100" : "bg-stone-100")} style={{ height: pct ? `${pct}%` : 4 }} title={`${name(d, i)}: ${money(d.salesKobo)}`} />
            </li>
          );
        })}
      </ul>
      </div>
      <div className="mt-2 flex gap-1 sm:gap-3">
        {days.map((d, i) => (
          <span key={d.day} className={cn("min-w-0 flex-1 text-center text-[11px] sm:text-xs", i === days.length - 1 ? "font-bold text-ink" : "text-stone-400")}>
            {name(d, i)}
          </span>
        ))}
      </div>
    </div>
  );
}

// Latest sales as a table on desktop: time, customer, number, who recorded it, amount, status.
function SalesTable({ rows, viewerId, t }: { rows: RollInvoice[]; viewerId?: string; t: T }) {
  return (
    <table className="mt-2 hidden w-full text-sm lg:table">
      <thead>
        <tr className="text-left text-[10.5px] font-bold uppercase tracking-[0.14em] text-stone-400">
          <th className="py-2 font-bold">{t("home.colTime")}</th>
          <th className="py-2 font-bold">{t("home.colCustomer")}</th>
          <th className="py-2 font-bold">{t("home.colNumber")}</th>
          <th className="py-2 font-bold">{t("home.colBy")}</th>
          <th className="py-2 text-right font-bold">{t("home.colAmount")}</th>
          <th className="py-2 text-right font-bold">{t("home.colStatus")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((inv) => {
          const state = rollState(inv);
          const by = !inv.createdBy ? "" : inv.createdBy.id === viewerId ? t("home.you") : inv.createdBy.name || "Staff";
          return (
            <tr key={inv.id} className="relative border-t border-dashed border-stone-200 hover:bg-stone-50/70">
              <td className="py-3 font-mono text-xs text-stone-400 tabular">{rollTime(inv.paidAt ?? inv.issuedAt)}</td>
              <td className="max-w-48 truncate py-3 font-semibold">
                {/* The whole row opens the sale. */}
                <Link href={`/dashboard/sales/${inv.id}`} className="after:absolute after:inset-0">
                  {inv.customerName || "Walk-in"}
                </Link>
              </td>
              <td className="py-3 font-mono text-xs text-stone-400">{inv.status === "PAID" ? (inv.receiptRef ?? inv.invoiceRef) : inv.invoiceRef}</td>
              <td className="py-3 text-stone-600">{by}</td>
              <td className={cn("py-3 text-right font-bold tabular", state.tone === "off" && "text-stone-400 line-through")}>{money(inv.totalKobo)}</td>
              <td className={cn("py-3 text-right text-[10.5px] font-extrabold uppercase tracking-wide", state.tone === "paid" ? "text-brand-700" : state.tone === "due" ? "text-marigold-700" : "text-stone-400")}>
                {state.word}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SmallAction({ href, onClick, icon, label }: { href?: string; onClick?: () => void; icon: React.ReactNode; label: string }) {
  // Icon over label on phones (three to a row), side by side from sm up.
  const cls =
    "flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl bg-white px-1.5 text-xs font-semibold text-stone-800 shadow-soft ring-1 ring-stone-900/5 transition hover:ring-brand-200 sm:h-12 sm:flex-row sm:gap-1.5 sm:px-4 sm:text-sm";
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
