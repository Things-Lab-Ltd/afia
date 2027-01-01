"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { isAwake } from "./presence";
import { useRealtimeEvent } from "./realtime";
import { useSeller } from "./seller";
import type { Attention } from "./nav";

// Menu badge counts for the active shop. Reloads when anything changes live (merged into one
// call), when the tab comes back into view, and every few minutes as a fallback
// while someone is using the page.
export function useAttention(): Attention | null {
  const { shop, shopPath } = useSeller();
  // Kept with the shop it belongs to, so switching branch never shows the old branch's counts.
  const [state, setState] = useState<{ shopId: string; counts: Attention } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shopId = shop?.id;

  const load = useCallback(() => {
    if (!shopId) return;
    api<Attention>(shopPath("/attention"), { auth: true })
      .then((counts) => setState({ shopId, counts }))
      // Badges are a convenience: keep the last counts if this call fails.
      .catch(() => {});
  }, [shopId, shopPath]);

  useEffect(() => {
    load();
    const every = setInterval(() => isAwake() && load(), 5 * 60_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer.current);
    };
  }, [load]);

  useRealtimeEvent((e) => {
    if (e.type === "changed" && e.shopId && e.shopId !== shopId) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 800);
  });

  return state && state.shopId === shopId ? state.counts : null;
}
