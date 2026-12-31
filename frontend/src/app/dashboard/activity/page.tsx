"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, History, Package, ReceiptText, ShieldCheck, Store, Undo2, Users, Warehouse } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { ActivityEntry } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState, Skeleton, ROW_CARD } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";

const FILTERS = [
  { value: "", label: "All" },
  { value: "sale", label: "Sales" },
  { value: "stock", label: "Stock" },
  { value: "product", label: "Products" },
  { value: "staff", label: "Staff" },
  { value: "shop", label: "Shop" },
] as const;

const STYLE: Record<string, { icon: LucideIcon; className: string }> = {
  sale: { icon: ReceiptText, className: "bg-brand-50 text-brand-700" },
  "sale.cancelled": { icon: Undo2, className: "bg-red-50 text-red-700" },
  stock: { icon: Warehouse, className: "bg-sky-50 text-sky-700" },
  product: { icon: Package, className: "bg-marigold-50 text-marigold-700" },
  staff: { icon: Users, className: "bg-violet-50 text-violet-700" },
  "staff.suspended": { icon: Ban, className: "bg-red-50 text-red-700" },
  shop: { icon: Store, className: "bg-stone-100 text-stone-700" },
  admin: { icon: ShieldCheck, className: "bg-ink text-white" },
};

const styleFor = (action: string) => STYLE[action] ?? STYLE[action.split(".")[0]] ?? { icon: History, className: "bg-stone-100 text-stone-600" };

// Day headings and times in Enugu time.
const dayKey = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" }).format(new Date(iso));
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));

type Page = { activity: ActivityEntry[]; nextCursor: string | null };

export default function ActivityPage() {
  const { shop, can, shopPath } = useSeller();
  const allowed = can("activity.view");
  const [filter, setFilter] = useState<string>("");
  const [rows, setRows] = useState<ActivityEntry[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    (after: string | null) => {
      const params = new URLSearchParams({ limit: "40" });
      if (filter) params.set("action", filter);
      if (after) params.set("cursor", after);
      return api<Page>(shopPath(`/activity?${params}`), { auth: true });
    },
    [filter, shopPath]
  );

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    fetchPage(null)
      .then((d) => {
        if (cancelled) return;
        setRows(d.activity);
        setCursor(d.nextCursor);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [allowed, fetchPage]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="the activity history" />;

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const d = await fetchPage(cursor);
      setRows((r) => [...(r ?? []), ...d.activity]);
      setCursor(d.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  const groups: { day: string; items: ActivityEntry[] }[] = [];
  for (const row of rows ?? []) {
    const day = dayKey(row.createdAt);
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1)!.items.push(row);
  }

  return (
    <div >
      <PageHeader title="Activity" subtitle="Who did what, and when. Entries can't be edited or deleted." />

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => {
              if (f.value === filter) return;
              setRows(null);
              setFilter(f.value);
            }}
            className={cn(
              "shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset transition",
              filter === f.value ? "bg-ink text-white ring-ink" : "bg-white text-stone-700 ring-stone-200 hover:bg-stone-50"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows === null ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState className="mt-10" icon={<History className="size-7" />} title="Nothing here yet" body="Sales, stock changes and edits will appear here as they happen." />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.day}>
              <h2 className="mb-2 px-1 text-sm font-semibold text-stone-500">{g.day}</h2>
              {/* A log reads top to bottom: one list per day, newest first. Wide screens show who and
                  when in their own columns so the eye can run down them. */}
              <ul className={cn(ROW_CARD, "divide-y divide-dashed divide-stone-200 overflow-hidden")}>
                {g.items.map((row) => {
                  const { icon: Icon, className } = styleFor(row.action);
                  return (
                    <li key={row.id} className="flex items-center gap-3 px-4 py-3" title={formatDateTime(row.createdAt)}>
                      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", className)}>
                        <Icon className="size-4.5" />
                      </span>
                      <div className="min-w-0 flex-1 md:flex md:items-center md:gap-6">
                        <p className="text-[15px] leading-snug md:flex-1">{row.summary}</p>
                        <p className="mt-0.5 text-sm text-stone-500 md:hidden">
                          {row.actorName ?? "System"} · {timeOf(row.createdAt)}
                        </p>
                        <p className="hidden w-48 shrink-0 truncate text-sm text-stone-600 md:block">{row.actorName ?? "System"}</p>
                        <p className="hidden w-14 shrink-0 text-right text-sm text-stone-500 tabular md:block">{timeOf(row.createdAt)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {cursor && (
            <Button variant="secondary" className="w-full" loading={loadingMore} onClick={more}>
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
