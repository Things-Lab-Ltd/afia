"use client";

import { useEffect } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { type Cart, type CartLine, listCarts, mergeLines, onCartChange, putCartFromAccount, readCart, removeAllCarts } from "@/lib/cart";
import { useToast } from "@/components/ui/Toast";

// Keeps a signed-in buyer's carts with their account, so they follow them to any phone and any
// store link (each store address keeps its own copy on the phone).
//  - First sign-in on this phone: carts made before signing in join the ones on the account.
//  - After that, the account's copy wins when a page opens, except carts changed here that
//    never reached the server (no network): those are sent again.
//  - Signing out removes the account's carts from this phone; they're safe on the account.
// Not on a shop's shared phone: carts belong to a person.

type AccountCart = { shop: { id: string; slug: string; name: string }; lines: CartLine[] };

const OWNER = "afia:cartOwner";
const UNSENT = "afia:cartUnsent";
const SEND_AFTER_MS = 700;

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {}
  },
};
const unsent = (): Set<string> => {
  try {
    return new Set(JSON.parse(store.get(UNSENT) || "[]") as string[]);
  } catch {
    return new Set();
  }
};
const markUnsent = (shopId: string, on: boolean) => {
  const set = unsent();
  if (on) set.add(shopId);
  else set.delete(shopId);
  store.set(UNSENT, set.size ? JSON.stringify([...set]) : null);
};
const linesKey = (lines: CartLine[] | undefined) => JSON.stringify(lines ?? []);

export default function CartSync() {
  const { user, loading, onShopPhone } = useAuth();
  const toast = useToast();
  const userId = onShopPhone ? null : (user?.id ?? null);

  useEffect(() => {
    if (loading || onShopPhone) return;
    const owner = store.get(OWNER);
    if (!userId) {
      // Signed out since the last visit: the carts were theirs, and stay on their account.
      if (owner) {
        removeAllCarts();
        store.set(OWNER, null);
        store.set(UNSENT, null);
      }
      return;
    }

    let stopped = false;
    // What the account holds for each shop, as last seen, so only real changes are sent.
    const onAccount = new Map<string, string>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    const send = async (shopId: string) => {
      const lines = readCart(shopId)?.lines ?? [];
      const k = linesKey(lines);
      if (onAccount.get(shopId) === k || (!onAccount.has(shopId) && !lines.length)) return markUnsent(shopId, false);
      try {
        if (lines.length) await api(`/api/me/carts/${shopId}`, { method: "PUT", auth: true, body: { lines } });
        else await api(`/api/me/carts/${shopId}`, { method: "DELETE", auth: true });
        if (lines.length) onAccount.set(shopId, k);
        else onAccount.delete(shopId);
        markUnsent(shopId, false);
      } catch (err) {
        // Kept on this phone either way, and sent again next time a page opens. No network is
        // quiet; the server saying no (too many carts, say) is worth telling.
        if (!stopped && err instanceof ApiError && err.status < 500 && err.status !== 401) {
          toast(`Your cart is saved on this phone only. ${errorMessage(err)}`, "error");
        }
      }
    };
    const queue = (shopId: string) => {
      markUnsent(shopId, true);
      clearTimeout(timers.get(shopId));
      timers.set(shopId, setTimeout(() => send(shopId), SEND_AFTER_MS));
    };

    const start = async () => {
      // Someone else's carts (signed out while offline, say) never join this account.
      if (owner && owner !== userId) {
        removeAllCarts();
        store.set(UNSENT, null);
      }
      const firstHere = owner !== userId;
      let remote: AccountCart[];
      try {
        remote = (await api<{ carts: AccountCart[] }>("/api/me/carts", { auth: true })).carts;
      } catch {
        return; // Offline or signed out meanwhile: try again on the next page.
      }
      if (stopped) return;
      store.set(OWNER, userId);
      const pending = unsent();
      const toSend = new Set<string>();

      for (const r of remote) {
        onAccount.set(r.shop.id, linesKey(r.lines));
        const local = readCart(r.shop.id);
        const keepLocal = local && (firstHere || pending.has(r.shop.id));
        const lines = keepLocal ? (firstHere ? mergeLines(r.lines, local.lines) : local.lines) : r.lines;
        const next: Cart = { shopId: r.shop.id, slug: r.shop.slug, name: r.shop.name, lines };
        if (linesKey(local?.lines) !== linesKey(lines) || local?.slug !== r.shop.slug || local?.name !== r.shop.name) putCartFromAccount(next);
        if (linesKey(lines) !== linesKey(r.lines)) toSend.add(r.shop.id);
      }
      // Carts only on this phone: new before signing in, or not sent yet. Anything else was emptied
      // on another phone, so it goes here too.
      for (const local of listCarts()) {
        if (onAccount.has(local.shopId)) continue;
        if (firstHere || pending.has(local.shopId)) toSend.add(local.shopId);
        else putCartFromAccount({ ...local, lines: [] });
      }
      await Promise.all([...toSend].map(send));
    };

    const stop = onCartChange(queue);
    start();
    return () => {
      stopped = true;
      stop();
      // Leaving the page or signing out: send what's waiting now rather than drop it.
      for (const [shopId, t] of timers) {
        clearTimeout(t);
        if (userId) void send(shopId);
      }
    };
  }, [userId, loading, onShopPhone, toast]);

  return null;
}
