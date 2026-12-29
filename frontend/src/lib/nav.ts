import type { LucideIcon } from "lucide-react";
import { ChartNoAxesCombined, Contact, House, Megaphone, Package, ReceiptText, ShoppingBag, Store, UserRound } from "lucide-react";
import type { MessageKey } from "./i18n/en";
import type { Permission, ShopRole } from "./types";

// What's waiting, from GET /shops/:id/attention. null: this person can't act on it.
export interface Attention {
  orders: number | null;
  approvals: number | null;
  transfers: number | null;
  disputes: number | null;
  questions: number | null;
  requests: number | null;
}

export interface NavPage {
  href: string;
  label: MessageKey;
  needs?: Permission;
  // Which count shows on this page's tab (and adds to its group's badge).
  badge?: keyof Attention;
  // The page's own content width, so the section tabs line up with it. Default: max-w-2xl.
  // "wide": the page also lets the frame grow past its usual 5xl on big screens (the home dashboard).
  // "fill": dashboards and grids that use the whole space beside the sidebar on big screens.
  width?: "fill" | "full" | "3xl" | "wide";
  // Other paths that belong to this page (its detail and "new" pages share the href prefix already).
  also?: string[];
}

export interface NavGroup {
  key: string;
  label: MessageKey;
  icon: LucideIcon;
  pages: NavPage[];
}

// The seller menu: a few groups, each with its pages as tabs. Addresses never change, so links in
// notifications and bookmarks keep working; this only decides how they're grouped.
export const NAV: NavGroup[] = [
  { key: "home", label: "nav.home", icon: House, pages: [{ href: "/dashboard", label: "nav.home", width: "fill" }] },
  { key: "orders", label: "nav.orders", icon: ShoppingBag, pages: [{ href: "/dashboard/orders", label: "nav.orders", needs: "order.manage", badge: "orders", width: "fill" }] },
  {
    key: "sales",
    label: "nav.sales",
    icon: ReceiptText,
    pages: [
      { href: "/dashboard/sales", label: "nav.sales", badge: "transfers", width: "fill" },
      { href: "/dashboard/approvals", label: "nav.approvals", badge: "approvals", width: "fill" },
      { href: "/dashboard/close", label: "nav.close", needs: "day.close", width: "fill" },
      { href: "/dashboard/disputes", label: "nav.disputes", needs: "order.manage", badge: "disputes", width: "fill" },
    ],
  },
  {
    key: "products",
    label: "nav.products",
    icon: Package,
    pages: [
      { href: "/dashboard/products", label: "nav.products", width: "fill" },
      { href: "/dashboard/counts", label: "nav.counts", needs: "stock.count", width: "fill" },
      { href: "/dashboard/suppliers", label: "nav.suppliers", needs: "purchase.manage", also: ["/dashboard/purchases"], width: "fill" },
      { href: "/dashboard/products/prices", label: "nav.prices", needs: "product.edit", width: "fill" },
      { href: "/dashboard/products/categories", label: "nav.collections" },
    ],
  },
  {
    key: "customers",
    label: "nav.customers",
    icon: Contact,
    pages: [
      { href: "/dashboard/customers", label: "nav.customers", needs: "customer.view", width: "fill" },
      { href: "/dashboard/debtors", label: "nav.debtors", needs: "customer.view", width: "fill" },
      { href: "/dashboard/questions", label: "nav.questions", needs: "question.answer", badge: "questions", width: "fill" },
      { href: "/dashboard/market", label: "nav.market", needs: "question.answer", badge: "requests", width: "fill" },
      { href: "/dashboard/reviews", label: "nav.reviews", needs: "shop.view", width: "fill" },
    ],
  },
  {
    key: "marketing",
    label: "nav.marketing",
    icon: Megaphone,
    pages: [
      { href: "/dashboard/post", label: "nav.post", needs: "promo.manage", width: "fill" },
      { href: "/dashboard/promotions", label: "nav.promotions", needs: "promo.manage", width: "fill" },
      { href: "/dashboard/invite", label: "nav.invite", needs: "shop.edit", width: "fill" },
    ],
  },
  {
    key: "reports",
    label: "nav.reports",
    icon: ChartNoAxesCombined,
    pages: [
      { href: "/dashboard/reports", label: "nav.overview", needs: "reports.view", width: "fill" },
      { href: "/dashboard/profit", label: "nav.profit", needs: "product.cost", width: "fill" },
      { href: "/dashboard/expenses", label: "nav.expenses", needs: "expense.record", width: "fill" },
      { href: "/dashboard/report", label: "nav.report", needs: "reports.view", width: "fill" },
      { href: "/dashboard/insights", label: "nav.insights", needs: "reports.view", width: "fill" },
      { href: "/dashboard/shifts", label: "nav.shifts", needs: "reports.view", width: "fill" },
    ],
  },
  {
    key: "store",
    label: "nav.store",
    icon: Store,
    pages: [
      { href: "/dashboard/store", label: "nav.store", also: ["/dashboard/shops"], width: "fill" },
      { href: "/dashboard/payments", label: "nav.payments", needs: "sale.confirmTransfer", width: "fill" },
      { href: "/dashboard/staff", label: "nav.staff", needs: "staff.manage", width: "fill" },
      { href: "/dashboard/activity", label: "nav.activity", needs: "activity.view", width: "fill" },
    ],
  },
];

// The menu this person sees: pages they can use, groups with at least one. Sales staff get
// "Me" for the store group (their own settings page).
export const visibleNav = (can: (p: Permission) => boolean, role: ShopRole | null): NavGroup[] =>
  NAV.map((g) => {
    const pages = g.pages.filter((p) => !p.needs || can(p.needs));
    if (g.key === "store" && role === "STAFF") return { ...g, label: "nav.me" as const, icon: UserRound, pages: pages.map((p) => (p.href === "/dashboard/store" ? { ...p, label: "nav.me" as const } : p)) };
    return { ...g, pages };
  }).filter((g) => g.pages.length > 0);

const owns = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

// The page the current address belongs to: the longest matching prefix wins, so
// /dashboard/products/prices is "Prices to check", not "Products". Home matches only itself.
export const currentPage = (groups: NavGroup[], pathname: string) => {
  let best: { group: NavGroup; page: NavPage; length: number } | null = null;
  for (const group of groups) {
    for (const page of group.pages) {
      for (const prefix of [page.href, ...(page.also ?? [])]) {
        const hit = prefix === "/dashboard" ? pathname === prefix : owns(pathname, prefix);
        if (hit && (!best || prefix.length > best.length)) best = { group, page, length: prefix.length };
      }
    }
  }
  return best;
};

export const pageCount = (page: NavPage, attention: Attention | null) => (page.badge && attention ? (attention[page.badge] ?? 0) : 0);
export const groupCount = (group: NavGroup, attention: Attention | null) => group.pages.reduce((n, p) => n + pageCount(p, attention), 0);
