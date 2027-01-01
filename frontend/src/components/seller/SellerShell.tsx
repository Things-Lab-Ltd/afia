"use client";

import { storeUrl } from "@/lib/config";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ExternalLink, LayoutGrid, LogOut, Plus, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useSeller } from "@/lib/seller";
import { useT } from "@/lib/i18n";
import { useClaimReferral } from "@/lib/referral";
import { useAttention } from "@/lib/attention";
import { currentPage, groupCount, pageCount, visibleNav, type Attention, type NavGroup, type NavPage } from "@/lib/nav";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/Sheet";
import BranchSwitcher from "./BranchSwitcher";
import NotificationBell, { LiveToasts } from "./NotificationBell";
import AccessWatcher from "./AccessWatcher";
import Outbox from "./Outbox";
import { ShopPhoneIdleLock, SwitchPersonButton } from "./ShopPhoneLock";
import Logo from "@/components/brand/Logo";
import ParentCredit from "@/components/brand/ParentCredit";
import { useState } from "react";

// Phone bottom bar: these two groups either side of the centre "New sale" button, then
// Sales, then "More" for everything else.
const PHONE_LEFT = ["home", "products"];
const PHONE_RIGHT = "sales";

// Screens that aren't menu pages but still want the whole width on desktop (the till).
const WIDE = new Set(["/dashboard/sales/new", "/dashboard/notifications", "/dashboard/products/categories"]);

// Seller app frame: sidebar on desktop, top bar + bottom tabs with a centre "Sell" button on phones.
export default function SellerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout, user, onShopPhone } = useAuth();
  const { shop, role, can } = useSeller();
  const { t } = useT();
  const attention = useAttention();
  const [moreOpen, setMoreOpen] = useState(false);
  useClaimReferral();
  const groups = visibleNav(can, role);
  const here = currentPage(groups, pathname);
  const phoneLeft = PHONE_LEFT.map((k) => groups.find((g) => g.key === k)).filter((g): g is NavGroup => !!g);
  const phoneRight = groups.find((g) => g.key === PHONE_RIGHT);
  const inMore = groups.filter((g) => !PHONE_LEFT.includes(g.key) && g.key !== PHONE_RIGHT);
  const moreCount = inMore.reduce((n, g) => n + groupCount(g, attention), 0);
  // Section tabs: only on a section's own pages (not a sale's detail or "new" screen), and only
  // when the section has more than one page for this person.
  const sectionTabs = here && here.group.pages.length > 1 && here.group.pages.some((p) => p.href === pathname) ? here.group : null;

  const signOut = async () => {
    await logout();
    router.replace("/");
  };

  return (
    <div className="min-h-dvh lg:pl-72">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r border-stone-200/70 bg-white px-4 py-5 lg:flex">
        <div className="flex items-center justify-between">
          <Link href="/" className="px-2 text-2xl">
            <Logo />
          </Link>
          <NotificationBell />
        </div>
        <div className="mt-6">
          <BranchSwitcher />
        </div>
        <Link
          href="/dashboard/sales/new?paid=1"
          className="mt-4 flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-brand-700 font-semibold text-white shadow-soft transition hover:bg-brand-800"
        >
          <Plus className="size-5" /> {t("nav.newSale")}
        </Link>
        <nav className="mt-6 space-y-1">
          {groups.map((group) => {
            const active = here?.group.key === group.key;
            const count = groupCount(group, attention);
            return (
              <Link
                key={group.key}
                href={group.pages[0].href}
                className={cn(
                  "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] font-semibold transition",
                  active ? "bg-brand-50 text-brand-800" : "text-stone-600 hover:bg-stone-50 hover:text-ink"
                )}
              >
                <group.icon className="size-5" strokeWidth={active ? 2.4 : 2} />
                <span className="flex-1">{t(group.label)}</span>
                <CountBadge count={count} />
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-1 border-t border-stone-100 pt-4">
          {shop && (
            <a href={storeUrl(shop)} target="_blank" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50" rel="noopener">
              <ExternalLink className="size-4.5" /> {t("nav.viewStore")}
            </a>
          )}
          {user?.role === "ADMIN" && (
            <Link href="/admin" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50">
              <ShieldCheck className="size-4.5" /> Afia admin
            </Link>
          )}
          {onShopPhone ? (
            <SwitchPersonButton className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50" />
          ) : (
            <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50">
              <LogOut className="size-4.5" /> {t("nav.logout")}
            </button>
          )}
          <ParentCredit className="px-3 pt-2" />
        </div>
      </aside>

      {/* Phone top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-stone-200/60 bg-canvas/90 px-3 py-2 backdrop-blur-lg lg:hidden">
        <div className="min-w-0 flex-1">
          <BranchSwitcher compact />
        </div>
        <NotificationBell />
        <SwitchPersonButton compact className="flex size-10 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100" />
        {shop && !onShopPhone && (
          <a href={storeUrl(shop)} target="_blank" className="flex size-10 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100" aria-label="View my store" rel="noopener">
            <ExternalLink className="size-5" />
          </a>
        )}
      </header>
      <Outbox />
      <LiveToasts />
      <AccessWatcher />
      <ShopPhoneIdleLock />

      {/* Every page starts at the same left edge beside the sidebar, so the title never jumps when you
          open something. Section pages use the whole width; detail and "new" pages under them stop at
          88rem, and forms inside them are narrower still (their own max-w), never centred. */}
      <main
        className={cn(
          "px-4 pb-32 pt-4 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8",
          here?.page.width === "fill" && here.page.href === pathname ? "max-w-none" : here?.page.width === "fill" || here?.page.width === "wide" || here?.page.width === "full" || WIDE.has(pathname) ? "max-w-[88rem]" : "max-w-5xl"
        )}
      >
        {sectionTabs && here && <SectionTabs group={sectionTabs} pathname={pathname} attention={attention} label={(k) => t(k)} width={here.page.width} />}
        {children}
      </main>

      {/* Phone bottom tabs */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-stone-200/70 bg-white/95 backdrop-blur-lg lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5 items-end px-2">
          {phoneLeft.map((g) => (
            <TabLink key={g.key} href={g.pages[0].href} icon={g.icon} label={t(g.label)} active={here?.group.key === g.key} count={groupCount(g, attention)} />
          ))}
          <div className="flex justify-center">
            <Link
              href="/dashboard/sales/new?paid=1"
              className="-mt-6 flex size-15 items-center justify-center rounded-full bg-brand-700 text-white shadow-lift ring-4 ring-canvas transition active:scale-95"
              aria-label={t("nav.newSale")}
            >
              <Plus className="size-7" strokeWidth={2.5} />
            </Link>
          </div>
          {phoneRight && (
            <TabLink href={phoneRight.pages[0].href} icon={phoneRight.icon} label={t(phoneRight.label)} active={here?.group.key === phoneRight.key} count={groupCount(phoneRight, attention)} />
          )}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn("relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold", here && inMore.some((g) => g.key === here.group.key) ? "text-brand-800" : "text-stone-500")}
          >
            <span className="relative">
              <LayoutGrid className="size-6" strokeWidth={1.9} />
              <CountBadge count={moreCount} dot />
            </span>
            {t("nav.more")}
          </button>
        </div>
      </nav>
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("nav.more")}>
        <div className="grid grid-cols-2 gap-2">
          {inMore.map((g) => (
            <Link
              key={g.key}
              href={g.pages[0].href}
              onClick={() => setMoreOpen(false)}
              className="relative flex flex-col gap-3 rounded-3xl bg-stone-50 p-4 font-semibold ring-1 ring-stone-900/5 transition active:scale-[0.98]"
            >
              <span className="flex size-10 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-soft">
                <g.icon className="size-5" />
              </span>
              {t(g.label)}
              <span className="absolute right-3 top-3">
                <CountBadge count={groupCount(g, attention)} />
              </span>
            </Link>
          ))}
        </div>
        {shop && !onShopPhone && (
          <a href={storeUrl(shop)} target="_blank" rel="noopener" className="mt-3 flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-stone-600">
            <ExternalLink className="size-4" /> {t("nav.viewStore")}
          </a>
        )}
        <ParentCredit className="mt-3 text-center" />
      </Sheet>
    </div>
  );
}

function TabLink({ href, icon: Icon, label, active, count }: { href: string; icon: LucideIcon; label: string; active: boolean; count: number }) {
  return (
    <Link href={href} className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold", active ? "text-brand-800" : "text-stone-500")}>
      <span className="relative">
        <Icon className="size-6" strokeWidth={active ? 2.4 : 1.9} />
        <CountBadge count={count} dot />
      </span>
      {label}
    </Link>
  );
}

// Waiting count. "dot" sits on the corner of an icon; otherwise it's an inline pill.
function CountBadge({ count, dot }: { count: number; dot?: boolean }) {
  if (!count) return null;
  const text = count > 99 ? "99+" : String(count);
  return (
    <span
      className={cn(
        "flex min-w-5 items-center justify-center rounded-full bg-marigold-500 px-1.5 text-[11px] font-bold leading-5 text-white",
        dot && "absolute -right-2.5 -top-1.5 ring-2 ring-white"
      )}
      aria-label={`${count} waiting`}
    >
      {text}
    </span>
  );
}

// The pages of the current section, as tabs above the page.
function SectionTabs({
  group,
  pathname,
  attention,
  label,
  width,
}: {
  group: NavGroup;
  pathname: string;
  attention: Attention | null;
  label: (k: NavGroup["label"]) => string;
  width: NavPage["width"];
}) {
  return (
    <div
      className={cn(
        "-mx-4 mb-5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0",
        width === "fill" || width === "full" || width === "wide" ? "sm:max-w-none" : width === "3xl" ? "sm:max-w-3xl" : "sm:max-w-2xl"
      )}
    >
      <div className="flex w-max gap-1.5">
        {group.pages.map((p) => {
          const active = p.href === pathname;
          const count = pageCount(p, attention);
          return (
            <Link
              key={p.href}
              href={p.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition",
                active ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-900/5 hover:text-ink"
              )}
            >
              {label(p.label)}
              <CountBadge count={count} />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
