"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, api, onWrite } from "./api";
import type { Permission, Shop, ShopRole } from "./types";

const STORAGE_KEY = "afia.activeShop";

interface SellerState {
  shops: Shop[];
  shop: Shop | null;
  /** The signed-in user's role in the active shop. */
  role: ShopRole | null;
  /** Mirrors the server's permission check, for showing or hiding UI. The server still enforces it. */
  can: (permission: Permission) => boolean;
  /** True if the user owns at least one shop (can add branches). */
  ownsAShop: boolean;
  loading: boolean;
  error: string | null;
  setActiveShop: (id: string) => void;
  refresh: () => Promise<Shop[]>;
  // Path under the active shop, e.g. shopPath("/invoices") -> /api/shops/<id>/invoices
  shopPath: (path: string) => string;
}

const SellerContext = createContext<SellerState | null>(null);

const readStored = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const linkedShop = () => {
  try {
    return new URLSearchParams(window.location.search).get("shop");
  } catch {
    return null;
  }
};

// Last shop list on this phone, for opening the app offline. Cleared with the remembered user.
const SHOPS_KEY = "afia:shops";
const cacheShops = (shops: Shop[]) => {
  try {
    localStorage.setItem(SHOPS_KEY, JSON.stringify(shops));
  } catch {}
};
const cachedShops = (): Shop[] | null => {
  try {
    const raw = localStorage.getItem(SHOPS_KEY);
    return raw ? (JSON.parse(raw) as Shop[]) : null;
  } catch {
    return null;
  }
};

// Loads the shops (branches) the user owns or works in and remembers which one they're working in on this device.
export function SellerProvider({ children }: { children: React.ReactNode }) {
  const [shops, setShops] = useState<Shop[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((shops: Shop[]) => {
    setShops(shops);
    setActiveId((current) => {
      // A link to one shop (?shop=<id>, e.g. from a push alert) opens in that shop and stays there.
      const linked = linkedShop();
      if (linked && shops.some((s) => s.id === linked)) {
        try {
          localStorage.setItem(STORAGE_KEY, linked);
        } catch {}
        return linked;
      }
      const wanted = current ?? readStored();
      return shops.some((s) => s.id === wanted) ? wanted : (shops[0]?.id ?? null);
    });
    return shops;
  }, []);

  const refresh = useCallback(() => api<{ shops: Shop[] }>("/api/shops", { auth: true }).then((d) => apply(d.shops)), [apply]);

  useEffect(() => {
    api<{ shops: Shop[] }>("/api/shops", { auth: true })
      .then((d) => {
        // Not on a shared shop phone: that phone always asks for a PIN first.
        if (!d.shops.some((x) => x.onShopPhone)) cacheShops(d.shops);
        apply(d.shops);
      })
      .catch((err) => {
        const cached = !(err instanceof ApiError) ? cachedShops() : null;
        if (cached?.length) apply(cached);
        else setError("Couldn't load your shops. Check your connection.");
      })
      .finally(() => setLoading(false));
  }, [apply]);

  // A change saved anywhere (shop settings, closed switch, staff) shows in the shop list without a reload.
  useEffect(() => onWrite((path) => {
    if (path.startsWith("/api/shops")) refresh().catch(() => {});
  }), [refresh]);

  const setActiveShop = useCallback((id: string) => {
    setActiveId(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {}
  }, []);

  const shop = shops.find((s) => s.id === activeId) ?? null;
  const shopPath = useCallback((path: string) => `/api/shops/${activeId}${path}`, [activeId]);
  const role = shop?.myRole ?? null;
  const can = useCallback((permission: Permission) => Boolean(shop?.permissions?.includes(permission)), [shop]);
  const ownsAShop = shops.some((s) => s.myRole === "OWNER");

  const value = useMemo(
    () => ({ shops, shop, role, can, ownsAShop, loading, error, setActiveShop, refresh, shopPath }),
    [shops, shop, role, can, ownsAShop, loading, error, setActiveShop, refresh, shopPath]
  );
  return <SellerContext.Provider value={value}>{children}</SellerContext.Provider>;
}

export const useSeller = () => {
  const ctx = useContext(SellerContext);
  if (!ctx) throw new Error("useSeller must be used inside SellerProvider");
  return ctx;
};
