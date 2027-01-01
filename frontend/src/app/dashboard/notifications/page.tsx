"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useRealtime, useRealtimeEvent } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { AppNotification } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import AlertSettings from "@/components/seller/AlertSettings";
import PushToggle from "@/components/seller/PushToggle";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Page = { notifications: AppNotification[]; nextCursor: string | null };

// Only app paths are followed, whatever a notification says.
const safePath = (url: string | null) => (url && url.startsWith("/") && !url.startsWith("//") ? url : null);

export default function NotificationsPage() {
  const router = useRouter();
  const toast = useToast();
  const { setUnread, unread } = useRealtime();
  const { shop, shops, setActiveShop } = useSeller();
  const [rows, setRows] = useState<AppNotification[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(() => {
    api<Page>("/api/notifications?limit=30", { auth: true })
      .then((d) => {
        setRows(d.notifications);
        setCursor(d.nextCursor);
      })
      .catch((err) => toast(errorMessage(err), "error"));
  }, [toast]);

  useEffect(load, [load]);
  useRealtimeEvent((e) => {
    if (e.type === "resumed") load();
    if (e.type === "notification") setRows((r) => (r ? [e.notification, ...r] : r));
  });

  const markRead = async (body: { ids?: string[]; all?: true }) => {
    const d = await api<{ unread: number }>("/api/notifications/read", { method: "POST", auth: true, body });
    setUnread(d.unread);
    const now = new Date().toISOString();
    setRows((r) => r?.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)) ?? r);
  };

  const open = async (n: AppNotification) => {
    if (!n.readAt) await markRead({ ids: [n.id] }).catch(() => {});
    const path = safePath(n.url);
    // An alert from another branch opens in that branch.
    if (path && n.shopId && n.shopId !== shop?.id && shops.some((s) => s.id === n.shopId)) setActiveShop(n.shopId);
    if (path) router.push(path);
  };

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const d = await api<Page>(`/api/notifications?limit=30&cursor=${cursor}`, { auth: true });
      setRows((r) => [...(r ?? []), ...d.notifications]);
      setCursor(d.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Notifications"
        action={
          unread > 0 ? (
            <Button variant="ghost" size="sm" icon={<CheckCheck className="size-4" />} onClick={() => markRead({ all: true })}>
              Mark all read
            </Button>
          ) : undefined
        }
      />
      {/* Phones: the settings summary, then the list. Wide screens: the list, settings beside it. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <aside className="space-y-4 lg:sticky lg:top-6 lg:order-2">
        <PushToggle />
        <AlertSettings />
      </aside>
      <section className="min-w-0 lg:order-1">
      {rows === null ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState className="py-12" icon={<Bell className="size-7" />} title="No notifications yet" body="Approvals, sales and alerts for your shops show up here." />
        </Card>
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {rows.map((n) => (
            <button key={n.id} type="button" onClick={() => open(n)} className="flex w-full gap-3 p-4 text-left transition hover:bg-stone-50">
              <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-600")} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className={cn("block", n.readAt ? "text-stone-700" : "font-semibold")}>{n.title}</span>
                <span className="block text-sm text-stone-500">{n.body}</span>
                <span className="mt-0.5 block text-xs text-stone-400">{formatDateTime(n.createdAt)}</span>
              </span>
            </button>
          ))}
        </Card>
      )}
      {cursor && (
        <Button variant="secondary" className="mt-4 w-full" loading={loadingMore} onClick={more}>
          Load more
        </Button>
      )}
      </section>
      </div>
    </div>
  );
}
