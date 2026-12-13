"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { mainUrl } from "./config";

// What the signed-in buyer has saved (shops, following, wishlist), shared by every button on the page.
type Saved = { userId: string; shops: Map<string, boolean>; products: Set<string> };

let saved: Saved | null = null;
let loadingFor: string | null = null;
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

const load = (userId: string) => {
  if (saved?.userId === userId || loadingFor === userId) return;
  loadingFor = userId;
  api<{ shops: { id: string; follow: boolean }[]; products: string[] }>("/api/me/saved", { auth: true })
    .then((d) => set({ userId, shops: new Map(d.shops.map((s) => [s.id, s.follow])), products: new Set(d.products) }))
    .catch(() => {})
    .finally(() => {
      loadingFor = null;
    });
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
  const state = useSyncExternalStore(subscribe, () => saved, () => null);
  useEffect(() => {
    if (user) load(user.id);
    else if (!loading) set(null);
  }, [user, loading]);
  const mine = state && user && state.userId === user.id ? state : null;

  // Optimistic: the button changes at once and goes back if the server says no.
  // Resolves true when it was saved, false when nothing happened (e.g. off to sign in).
  const run = async (apply: (s: Saved) => void, undo: (s: Saved) => void, request: () => Promise<unknown>): Promise<boolean> => {
    if (onShopPhone) throw new Error("Use your own phone to save shops and items");
    if (!user) {
      signInToSave();
      return false;
    }
    if (!mine) return false;
    update(apply);
    try {
      await request();
      return true;
    } catch (err) {
      update(undo);
      throw err;
    }
  };

  return {
    signedIn: Boolean(user),
    ready: !loading && (!user || Boolean(mine)),
    isSaved: (shopId: string) => mine?.shops.has(shopId) ?? false,
    follows: (shopId: string) => mine?.shops.get(shopId) ?? false,
    inWishlist: (productId: string) => mine?.products.has(productId) ?? false,
    // Save / unsave a shop. Unsaving also stops following it.
    toggleShop: (shopId: string) => {
      const was = mine?.shops.get(shopId);
      return was === undefined
        ? run((s) => s.shops.set(shopId, false), (s) => s.shops.delete(shopId), () => api(`/api/me/saved-shops/${shopId}`, { method: "PUT", auth: true, body: {} }))
        : run((s) => s.shops.delete(shopId), (s) => s.shops.set(shopId, was), () => api(`/api/me/saved-shops/${shopId}`, { method: "DELETE", auth: true }));
    },
    // Following saves the shop too.
    setFollow: (shopId: string, follow: boolean) => {
      const was = mine?.shops.get(shopId);
      return run(
        (s) => s.shops.set(shopId, follow),
        (s) => (was === undefined ? s.shops.delete(shopId) : s.shops.set(shopId, was)),
        () => api(`/api/me/saved-shops/${shopId}`, { method: "PUT", auth: true, body: { follow } })
      );
    },
    toggleWishlist: (productId: string) => {
      const was = mine?.products.has(productId) ?? false;
      return run(
        (s) => (was ? s.products.delete(productId) : s.products.add(productId)),
        (s) => (was ? s.products.add(productId) : s.products.delete(productId)),
        () => api(`/api/me/wishlist/${productId}`, { method: was ? "DELETE" : "PUT", auth: true })
      );
    },
  };
}
