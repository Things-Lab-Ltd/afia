"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, onSessionEnded, refreshAccessToken, refreshFailedOffline, setAccessToken } from "./api";

// The last signed-in person on this phone, so the app still opens with no network (sales made then
// wait in the outbox and are sent once the session is refreshed). Cleared on logout.
const LAST_USER = "afia:lastUser";
const rememberUser = (user: User | null) => {
  try {
    if (user) return localStorage.setItem(LAST_USER, JSON.stringify(user));
    // Logging out also drops cached shops and product lists (they can hold cost prices).
    // Unsent offline sales stay: they belong to that person and send next time they log in.
    for (const key of Object.keys(localStorage)) {
      if (key === LAST_USER || key === "afia:shops" || key.startsWith("afia:products:")) localStorage.removeItem(key);
    }
  } catch {}
};
const rememberedUser = (): User | null => {
  try {
    const raw = localStorage.getItem(LAST_USER);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
};
import type { Session, ShopPhoneInfo, User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  // Set when this phone is a shop's shared phone (it carries the device cookie).
  shopPhone: ShopPhoneInfo | null;
  // The signed-in person got here with a PIN on the shop phone.
  onShopPhone: boolean;
  requestCode: (phone: string) => Promise<void>;
  verifyCode: (phone: string, code: string) => Promise<User>;
  // Any login that answers with a session: email + password, email code, Google, password reset.
  signIn: (path: string, body: unknown) => Promise<Session>;
  setUser: (user: User) => void;
  logout: () => Promise<void>;
  unlock: (userId: string, pin: string) => Promise<void>;
  lock: () => void;
  loadShopPhone: () => Promise<ShopPhoneInfo | null>;
}

const AuthContext = createContext<AuthState | null>(null);

const fetchShopPhone = () => api<ShopPhoneInfo>("/api/device").catch(() => null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [shopPhone, setShopPhone] = useState<ShopPhoneInfo | null>(null);
  const [onShopPhone, setOnShopPhone] = useState(false);

  const loadShopPhone = useCallback(async () => {
    const info = await fetchShopPhone();
    setShopPhone(info);
    return info;
  }, []);

  // Restore the session from the refresh cookie on first load; otherwise see if this is a shop phone.
  useEffect(() => {
    refreshAccessToken()
      .then(async (data) => {
        if (data) {
          setUser(data.user);
          rememberUser(data.user);
        } else if (refreshFailedOffline() && rememberedUser()) setUser(rememberedUser());
        else setShopPhone(await fetchShopPhone());
      })
      .finally(() => setLoading(false));
  }, []);

  // The server ended the session (timed out on the shop phone, or logged out elsewhere).
  useEffect(
    () =>
      onSessionEnded(() => {
        setUser(null);
        setOnShopPhone(false);
      }),
    []
  );

  const requestCode = useCallback(async (phone: string) => {
    await api("/api/auth/otp/request", { method: "POST", body: { phone } });
  }, []);

  const verifyCode = useCallback(async (phone: string, code: string) => {
    const data = await api<{ accessToken: string; user: User }>("/api/auth/otp/verify", {
      method: "POST",
      body: { phone, code },
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    rememberUser(data.user);
    return data.user;
  }, []);

  const signIn = useCallback(async (path: string, body: unknown) => {
    const data = await api<Session>(path, { method: "POST", body });
    setAccessToken(data.accessToken);
    setUser(data.user);
    rememberUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    rememberUser(null);
    setAccessToken(null);
    setUser(null);
    setOnShopPhone(false);
  }, []);

  const unlock = useCallback(async (userId: string, pin: string) => {
    const data = await api<{ accessToken: string; user: User }>("/api/device/unlock", { method: "POST", body: { userId, pin } });
    setAccessToken(data.accessToken, { device: true });
    setOnShopPhone(true);
    setUser(data.user);
  }, []);

  // Back to the PIN screen. Nothing to tell the server: the token just stops being used.
  const lock = useCallback(() => {
    setAccessToken(null);
    setOnShopPhone(false);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, shopPhone, onShopPhone, requestCode, verifyCode, signIn, setUser, logout, unlock, lock, loadShopPhone }),
    [user, loading, shopPhone, onShopPhone, requestCode, verifyCode, signIn, logout, unlock, lock, loadShopPhone]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};
