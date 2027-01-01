"use client";

import { useRealtimeEvent } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import { useToast } from "@/components/ui/Toast";

// When an owner changes or suspends this person's access, reload their shops at once so the app
// stops showing a branch they can no longer use.
export default function AccessWatcher() {
  const { shops, refresh } = useSeller();
  const toast = useToast();
  useRealtimeEvent((e) => {
    // Access may have changed while this page was asleep.
    if (e.type === "resumed") refresh().catch(() => {});
    if (e.type !== "access") return;
    const name = shops.find((s) => s.id === e.shopId)?.name ?? "a shop";
    refresh()
      .then((next) => {
        if (!next.some((s) => s.id === e.shopId)) toast(`Your access to ${name} has ended`, "error");
        else toast(`Your access to ${name} changed`);
      })
      .catch(() => {});
  });
  return null;
}
