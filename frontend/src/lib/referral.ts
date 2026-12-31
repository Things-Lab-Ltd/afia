"use client";

import { useEffect } from "react";
import { api, ApiError } from "./api";
import { useAuth } from "./auth";

// An invite link (/join/CODE) saves the code on this phone; once the new seller is signed in it's
// sent once. Kept 14 days, the same as the server's window for new accounts.
const KEY = "afia:ref";
const DAYS = 14;

export const saveReferral = (code: string) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), at: Date.now() }));
  } catch {}
};

export const savedReferral = (): string | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as { code: string; at: number } | null;
    if (v && /^[A-Z0-9]{6}$/.test(v.code) && Date.now() - v.at < DAYS * 86_400_000) return v.code;
    localStorage.removeItem(KEY);
  } catch {}
  return null;
};

export const forgetReferral = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {}
};

export function useClaimReferral() {
  const { user, onShopPhone } = useAuth();
  useEffect(() => {
    if (!user || onShopPhone) return;
    const code = savedReferral();
    if (!code) return;
    api("/api/me/referral/claim", { method: "POST", auth: true, body: { code } })
      .then(() => localStorage.removeItem(KEY))
      .catch((err) => {
        // Refused for good (own code, too old, already claimed): forget it. Network errors: try later.
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) localStorage.removeItem(KEY);
      });
  }, [user, onShopPhone]);
}
