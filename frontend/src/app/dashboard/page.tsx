"use client";

import { storeUrl } from "@/lib/config";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, ArrowUpRight, Clock, Copy, PackagePlus, ReceiptText, Share2, ShoppingBag } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money } from "@/lib/format";
import FitAmount from "@/components/ui/FitAmount";
import { useLiveVersion } from "@/lib/realtime";
import ShiftCard from "@/components/seller/ShiftCard";
import PinCard from "@/components/seller/PinCard";
import { useSeller } from "@/lib/seller";
import type { Summary } from "@/lib/types";
import { Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/lib/i18n";
import InvoiceRow from "@/components/seller/InvoiceRow";
import ClosedSwitch from "@/components/seller/ClosedSwitch";
import { isTemporarilyClosed } from "@/lib/hours";
import SalesChart from "@/components/seller/SalesChart";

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

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-stone-500">{t(greetingKey())}{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</p>
        <h1 className="text-[28px] font-bold leading-tight sm:text-3xl">
          {t(summary?.scope === "mine" ? "home.yourSalesAt" : "home.howShopIsDoing", { shop: shop?.name ?? "" })}
        </h1>
      </div>

      {shop?.type === "PHYSICAL" && isTemporarilyClosed(shop.closedUntil) && <ClosedSwitch />}

      <ShiftCard />
      <PinCard />

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* Headline numbers */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="relative overflow-hidden bg-brand-800 p-5 text-white ring-0 sm:col-span-1">
          <div className="absolute -right-8 -top-8 size-32 rounded-full bg-brand-600/40" />
          <p className="relative text-sm font-medium text-brand-100">{t(summary?.scope === "mine" ? "home.yourSalesToday" : "home.salesToday")}</p>
          {summary ? (
            <>
              <FitAmount className="relative mt-1" max="2.25rem">
                {money(summary.today.salesKobo)}
              </FitAmount>
              <p className="relative mt-1 text-sm text-brand-200">
                {summary.today.count === 1 ? t("home.oneSale") : t("home.salesCount", { count: summary.today.count })}
              </p>
            </>
          ) : (
            <Skeleton className="mt-2 h-10 w-40 bg-white/15" />
          )}
        </Card>
        <StatCard label={t("home.thisWeek")} value={summary && money(summary.week.salesKobo)} sub={summary && (summary.week.count === 1 ? t("home.oneSale") : t("home.salesCount", { count: summary.week.count }))} />
        <Link href="/dashboard/sales?status=UNPAID" className="block">
          <StatCard
            label={t("home.waitingPaid")}
            value={summary && money(summary.unpaid.salesKobo)}
            sub={summary && t("home.unpaidCount", { count: summary.unpaid.count })}
            icon={<Clock className="size-4 text-marigold-500" />}
            link
          />
        </Link>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <QuickAction href="/dashboard/sales/new?paid=1" icon={<ShoppingBag className="size-5" />} label={t("home.recordSale")} />
        <QuickAction href="/dashboard/sales/new" icon={<ReceiptText className="size-5" />} label={t("home.newInvoice")} />
        {can("product.edit") ? (
          <QuickAction href="/dashboard/products/new" icon={<PackagePlus className="size-5" />} label={t("home.addProduct")} />
        ) : (
          <QuickAction href="/dashboard/products" icon={<PackagePlus className="size-5" />} label={t("home.checkStock")} />
        )}
        <QuickAction onClick={shareStore} icon={<Share2 className="size-5" />} label={t("home.shareStore")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-5 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">{t("home.last7Days")}</h2>
            {summary && <span className="text-sm font-semibold text-stone-500 tabular">{money(summary.daily.reduce((s, d) => s + d.salesKobo, 0))}</span>}
          </div>
          {summary ? <SalesChart days={summary.daily} /> : <Skeleton className="h-40" />}
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <AlertTriangle className="size-5 text-marigold-500" /> {t("home.lowStock")}
            </h2>
            <Link href="/dashboard/products?filter=low" className="text-sm font-semibold text-brand-700">
              {t("home.seeAll")}
            </Link>
          </div>
          {!summary ? (
            <div className="space-y-2">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : summary.lowStock.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500">{t("home.wellStocked")}</p>
          ) : (
            <ul className="-mx-2">
              {summary.lowStock.map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/products/${p.id}`} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-stone-50">
                    <ProductThumb src={p.images[0]?.url} name={p.name} className="size-11 rounded-xl" />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${p.quantity === 0 ? "bg-red-50 text-red-700" : "bg-marigold-50 text-marigold-700"}`}>
                      {p.quantity === 0 ? t("home.soldOut") : t("home.left", { count: p.quantity })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="p-2 sm:p-3">
        <div className="flex items-center justify-between px-3 pb-1 pt-2">
          <h2 className="text-lg font-bold">{t("home.recentSales")}</h2>
          <Link href="/dashboard/sales" className="flex items-center gap-1 text-sm font-semibold text-brand-700">
            {t("home.allSales")} <ArrowRight className="size-4" />
          </Link>
        </div>
        {!summary ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : summary.recent.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="size-7" />}
            title={t("home.noSales")}
            body={t("home.noSalesBody")}
          />
        ) : (
          summary.recent.map((inv) => <InvoiceRow key={inv.id} invoice={inv} viewerId={user?.id} />)
        )}
      </Card>

      {shop && (
        <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <h2 className="font-bold">{t("home.storeLink")}</h2>
            <p className="mt-0.5 truncate text-sm text-stone-500">{link.replace(/^https?:\/\//, "")}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                toast(t("home.linkCopied"));
              }}
              className="flex h-10 items-center gap-2 rounded-xl bg-stone-100 px-4 text-sm font-semibold hover:bg-stone-200"
            >
              <Copy className="size-4" /> {t("home.copy")}
            </button>
            <a href={link} target="_blank" className="flex h-10 items-center gap-2 rounded-xl bg-stone-100 px-4 text-sm font-semibold hover:bg-stone-200" rel="noopener">
              <ArrowUpRight className="size-4" /> {t("home.open")}
            </a>
          </div>
        </Card>
      )}
    </div>
  );
}

function StatCard({ label, value, sub, icon, link }: { label: string; value: string | null | undefined; sub?: string | null; icon?: React.ReactNode; link?: boolean }) {
  return (
    <Card className={`h-full p-5 ${link ? "transition hover:shadow-lift" : ""}`}>
      <p className="flex items-center gap-1.5 text-sm font-medium text-stone-500">
        {icon}
        {label}
      </p>
      {value ? <FitAmount className="mt-1" max="1.875rem">{value}</FitAmount> : <Skeleton className="mt-2 h-9 w-28" />}
      {sub && <p className="mt-1 text-sm text-stone-500">{sub}</p>}
    </Card>
  );
}

function QuickAction({ href, onClick, icon, label }: { href?: string; onClick?: () => void; icon: React.ReactNode; label: string }) {
  const inner = (
    <>
      <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-soft ring-1 ring-stone-900/5 transition group-hover:bg-brand-50 group-active:scale-95 lg:size-10 lg:bg-brand-50 lg:shadow-none lg:ring-0">
        {icon}
      </span>
      <span className="text-center text-xs font-semibold leading-tight text-stone-700 lg:text-left lg:text-[15px] lg:text-ink">{label}</span>
    </>
  );
  // Phones and tablets: icon over label. With the sidebar (lg): a card per action filling the row.
  const cls =
    "group flex flex-col items-center gap-2 lg:flex-row lg:gap-3 lg:rounded-3xl lg:bg-white lg:p-4 lg:shadow-soft lg:ring-1 lg:ring-stone-900/5 lg:transition lg:hover:ring-brand-200";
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
