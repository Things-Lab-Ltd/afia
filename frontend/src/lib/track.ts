"use client";

import { useEffect } from "react";
import { API_URL } from "./config";

// Views and taps for a shop's insights. Batched, sent in the background, and counted once per
// thing per browser tab per day, so refreshing a page doesn't inflate a shop's numbers.

export type TrackKind = "STORE_VIEW" | "PRODUCT_VIEW" | "WHATSAPP_TAP" | "CALL_TAP" | "DIRECTIONS_TAP" | "SHARE";
type Event = { kind: TrackKind | "POST_VISIT"; shopId: string; productId?: string; code?: string };

// Daily Post links carry ?dp=<code>. The visit is counted for the post, and an order placed in the
// next 7 days on this phone is credited to it.
const POST_CODE = /^[A-Za-z0-9_-]{6,16}$/;
const POST_KEY = (shopId: string) => `afia:dp:${shopId}`;
const POST_DAYS = 7;
const notePostVisit = (shopId: string) => {
  const code = new URLSearchParams(window.location.search).get("dp");
  if (!code || !POST_CODE.test(code)) return;
  try {
    localStorage.setItem(POST_KEY(shopId), JSON.stringify({ code, at: Date.now() }));
    const key = `afia:ev:${new Date().toDateString()}:POST_VISIT:${code}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {}
  queue.push({ kind: "POST_VISIT", shopId, code });
  timer ??= setTimeout(flush, 1500);
};
export const postCodeFor = (shopId: string): string | undefined => {
  try {
    const saved = JSON.parse(localStorage.getItem(POST_KEY(shopId)) || "null") as { code: string; at: number } | null;
    if (saved && POST_CODE.test(saved.code) && Date.now() - saved.at < POST_DAYS * 86_400_000) return saved.code;
  } catch {}
  return undefined;
};

let queue: Event[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

const flush = () => {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const events = queue.slice(0, 20);
  queue = queue.slice(20);
  // keepalive lets it finish when the buyer is leaving for WhatsApp or the dialler.
  fetch(`${API_URL}/api/public/events`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }) }).catch(() => {});
  if (queue.length) flush();
};

export const track = (kind: TrackKind, shopId: string, productId?: string) => {
  if (typeof window === "undefined") return;
  const key = `afia:ev:${new Date().toDateString()}:${kind}:${shopId}:${productId ?? ""}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Private mode without storage: count it anyway.
  }
  queue.push({ kind, shopId, ...(productId && { productId }) });
  if (queue.length >= 20) flush();
  else timer ??= setTimeout(flush, 1500);
};

// What kind of contact a link is, from its address.
const tapKind = (href: string): TrackKind | null => {
  if (href.startsWith("tel:")) return "CALL_TAP";
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(href)) return "WHATSAPP_TAP";
  if (href.startsWith("https://www.google.com/maps/dir/")) return "DIRECTIONS_TAP";
  return null;
};

// Counts a view of this shop (or product) and any WhatsApp, call or directions link tapped
// while it's on screen. Pass null to turn it off (e.g. the design preview).
export function useTrackShop(shopId: string | null, productId?: string) {
  useEffect(() => {
    if (!shopId) return;
    track(productId ? "PRODUCT_VIEW" : "STORE_VIEW", shopId, productId);
    notePostVisit(shopId);
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      const kind = link ? tapKind(link.getAttribute("href") ?? "") : null;
      if (kind) track(kind, shopId);
    };
    const onHide = () => flush();
    document.addEventListener("click", onClick, true);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pagehide", onHide);
    };
  }, [shopId, productId]);
}
