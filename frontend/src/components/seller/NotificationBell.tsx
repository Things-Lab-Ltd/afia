"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useRealtime, useRealtimeEvent } from "@/lib/realtime";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

export default function NotificationBell({ className }: { className?: string }) {
  const { unread } = useRealtime();
  return (
    <Link
      href="/dashboard/notifications"
      className={cn("relative flex size-10 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100", className)}
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
    >
      <Bell className="size-5" />
      {unread > 0 && (
        <span className="absolute right-1 top-1 flex min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4.5 text-white tabular">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

// Shows each new notification as a toast while the app is open. Mounted once in the shell.
export function LiveToasts() {
  const toast = useToast();
  useRealtimeEvent((event) => {
    if (event.type === "notification") toast(event.notification.title);
  });
  return null;
}
