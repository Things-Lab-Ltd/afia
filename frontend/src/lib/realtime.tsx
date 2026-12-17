"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, getAccessToken, refreshAccessToken } from "./api";
import { API_URL } from "./config";
import type { AppNotification } from "./types";

// Live updates from the API (Server-Sent Events read with fetch, so the token stays in a header).
// The stream only says "look now"; the notification inbox is the source of truth, so after any
// reconnect we re-read the unread count instead of trusting that nothing was missed.

export type RealtimeEvent =
  | { type: "ready" }
  | { type: "reauth" }
  | { type: "access"; shopId: string }
  | { type: "notification"; notification: AppNotification }
  | { type: "changed"; topic: string; [key: string]: unknown };

type Listener = (event: RealtimeEvent) => void;

interface RealtimeState {
  connected: boolean;
  unread: number;
  setUnread: (n: number | ((n: number) => number)) => void;
  subscribe: (listener: Listener) => () => void;
}

const RealtimeContext = createContext<RealtimeState | null>(null);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_DELAY = 30_000;

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const listeners = useRef(new Set<Listener>());
  const [connected, setConnected] = useState(false);
  const [unread, setUnread] = useState(0);

  const client = useQueryClient();
  const staleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const emit = useCallback((event: RealtimeEvent) => {
    if (event.type === "notification") setUnread((n) => n + 1);
    // Something changed on the server (a new order, a staff sale on another phone): re-read
    // what's on screen. Bursts are merged into one refresh.
    if (event.type === "changed" || event.type === "notification") {
      clearTimeout(staleTimer.current);
      staleTimer.current = setTimeout(() => client.invalidateQueries({ queryKey: ["api"] }), 400);
    }
    for (const l of listeners.current) l(event);
  }, [client]);

  useEffect(() => {
    let stopped = false;
    let controller: AbortController | null = null;
    let delay = 1000;

    const loadUnread = () =>
      api<{ unread: number }>("/api/notifications/unread-count", { auth: true })
        .then((d) => setUnread(d.unread))
        .catch(() => {});

    const readStream = async (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          for (const line of block.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            try {
              emit(JSON.parse(line.slice(6)) as RealtimeEvent);
            } catch {
              // ignore a malformed event
            }
          }
        }
      }
    };

    const run = async () => {
      while (!stopped) {
        const startedAt = Date.now();
        controller = new AbortController();
        try {
          const token = getAccessToken() ?? (await refreshAccessToken())?.accessToken;
          if (token) {
            const res = await fetch(`${API_URL}/api/stream`, {
              headers: { Authorization: `Bearer ${token}` },
              signal: controller.signal,
              cache: "no-store",
            });
            if (res.status === 401) {
              await refreshAccessToken();
            } else if (res.ok && res.body) {
              setConnected(true);
              loadUnread();
              await readStream(res.body);
            }
          }
        } catch {
          // network drop or abort; handled below
        }
        setConnected(false);
        if (stopped) return;
        // A stream that stayed up a while (e.g. closed at token expiry) reconnects quickly;
        // repeated quick failures back off so a broken server isn't hammered.
        delay = Date.now() - startedAt > 30_000 ? 1000 : Math.min(delay * 2, MAX_DELAY);
        await sleep(delay * (0.75 + Math.random() * 0.5));
      }
    };

    run();
    return () => {
      stopped = true;
      controller?.abort();
    };
  }, [emit]);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const value = useMemo(() => ({ connected, unread, setUnread, subscribe }), [connected, unread, subscribe]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error("useRealtime must be used inside RealtimeProvider");
  return ctx;
}

// Runs handler for every live event while the component is mounted.
export function useRealtimeEvent(handler: Listener) {
  const { subscribe } = useRealtime();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => subscribe((e) => latest.current(e)), [subscribe]);
}

// A number that goes up shortly after something changes on the server for this topic and shop.
// Put it in a data-loading effect's dependencies to reload live. Bursts are merged into one reload.
export function useLiveVersion(topic: string, shopId: string | null | undefined) {
  const [version, setVersion] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useRealtimeEvent((e) => {
    if (e.type !== "changed" || e.topic !== topic || (shopId && e.shopId !== shopId)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setVersion((v) => v + 1), 400);
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  return version;
}
