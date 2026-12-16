"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, errorMessage } from "./api";
import { useAuth } from "./auth";
import { mainUrl } from "./config";

// What the signed-in buyer has saved (shops, following, wishlist), shared by every button on the page.
type Saved = { userId: string; shops: Map<string, boolean>; products: Set<string> };

let saved: Saved | null = null;
// The load in flight, shared so several buttons on a page make one request.
let pending: { userId: string; promise: Promise<Saved> } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const set = (next: Saved | null) => {
  saved = next;
  emit();
};

// Loads what this person has saved. A failed load isn't remembered: the next call (a tap, the
// tab coming back into view) tries again, so the buttons never get stuck.
const load = (userId: string, fresh = false): Promise<Saved> => {
  if (!fresh && saved?.userId === userId) return Promise.resolve(saved);
  if (pending?.userId === userId) return pending.promise;
  const promise = api<{ shops: { id: string; follow: boolean }[]; products: string[] }>("/api/me/saved", { auth: true })
    .then((d) => {
      const next = { userId, shops: new Map(d.shops.map((s) => [s.id, s.follow])), products: new Set(d.products) };
      set(next);
      return next;
    })
    .finally(() => {
      if (pending?.promise === promise) pending = null;
    });
  pending = { userId, promise };
  return promise;
};

// Not signed in: go to sign in (on the main site) and come back here after.
export const signInToSave = () => window.location.assign(mainUrl(`/login?next=${encodeURIComponent(window.location.href)}`));

const update = (change: (s: Saved) => void) => {
  if (!saved) return;
  const next = { ...saved, shops: new Map(saved.shops), products: new Set(saved.products) };
  change(next);
  set(next);
};

export function useSaved() {
  const { user: account, loading, onShopPhone } = useAuth();
  // A shared shop phone isn't a person's own: nothing is saved from it.
  const user = onShopPhone ? null : account;
  const userId = user?.id ?? null;
  const state = useSyncExternalStore(subscribe, () => saved, () => null);
  useEffect(() => {
    if (!userId) {
      if (!loading) set(null);
      return;
    }
    load(userId).catch(() => {});
    // Coming back to the tab: pick up anything followed or saved in another tab or on another phone.
    const refresh = () => document.visibilityState === "visible" && load(userId, true).catch(() => {});
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [userId, loading]);
  const mine = state && userId && state.userId === userId ? state : null;

  // Optimistic: the button changes at once and goes back if the server says no. `plan` reads the
  // saved list as it is at the tap (loading it first if it isn't here yet), so it never acts on a
  // stale guess. Resolves to the new state (true = now saved / following / in the wishlist), or
  // null when nothing happened because they went off to sign in.
  type Plan = { now: boolean; apply: (s: Saved) => void; undo: (s: Saved) => void; request: () => Promise<unknown> };
  const run = async (plan: (s: Saved) => Plan): Promise<boolean | null> => {
    if (onShopPhone) throw new Error("Use your own phone to save shops and items");
    if (!userId) {
      signInToSave();
      return null;
    }
    // If it fails, the toast says why (no connection, session ended…) and the next tap tries again.
    const current = await load(userId).catch((err) => {
      throw new Error(errorMessage(err));
    });
    const { now, apply, undo, request } = plan(current);
    update(apply);
    try {
      await request();
      return now;
    } catch (err) {
      update(undo);
      throw err;
    }
  };

  return {
    signedIn: Boolean(user),
    // The saved list has loaded (lists can show it instead of their own copy).
    ready: !loading && (!user || Boolean(mine)),
    isSaved: (shopId: string) => mine?.shops.has(shopId) ?? false,
    follows: (shopId: string) => mine?.shops.get(shopId) ?? false,
    inWishlist: (productId: string) => mine?.products.has(productId) ?? false,
    // Save / unsave a shop. Unsaving also stops following it.
    toggleShop: (shopId: string) =>
      run((s) => {
        const was = s.shops.get(shopId);
        return was === undefined
          ? { now: true, apply: (n) => n.shops.set(shopId, false), undo: (n) => n.shops.delete(shopId), request: () => api(`/api/me/saved-shops/${shopId}`, { method: "PUT", auth: true, body: {} }) }
          : { now: false, apply: (n) => n.shops.delete(shopId), undo: (n) => n.shops.set(shopId, was), request: () => api(`/api/me/saved-shops/${shopId}`, { method: "DELETE", auth: true }) };
      }),
    // Following saves the shop too. Pass nothing to flip whatever it is now.
    setFollow: (shopId: string, follow?: boolean) =>
      run((s) => {
        const was = s.shops.get(shopId);
        const to = follow ?? !was;
        return {
          now: to,
          apply: (n) => n.shops.set(shopId, to),
          undo: (n) => (was === undefined ? n.shops.delete(shopId) : n.shops.set(shopId, was)),
          request: () => api(`/api/me/saved-shops/${shopId}`, { method: "PUT", auth: true, body: { follow: to } }),
        };
      }),
    toggleWishlist: (productId: string) =>
      run((s) => {
        const was = s.products.has(productId);
        return {
          now: !was,
          apply: (n) => (was ? n.products.delete(productId) : n.products.add(productId)),
          undo: (n) => (was ? n.products.add(productId) : n.products.delete(productId)),
          request: () => api(`/api/me/wishlist/${productId}`, { method: was ? "DELETE" : "PUT", auth: true }),
        };
      }),
  };
}
