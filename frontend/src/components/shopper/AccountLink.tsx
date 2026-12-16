"use client";

import { UserRound } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { mainUrl } from "@/lib/config";
import { cn } from "@/components/ui/cn";

const noop = () => () => {};

// The way back to "my account" from pages outside the main site's header: stores (often on their
// own subdomain), product pages, carts and orders. Signed out, it offers sign in and comes back here.
// Hidden on a shared shop phone, where the account isn't a shopper's own.
export default function AccountLink({ variant = "text", className }: { variant?: "text" | "icon"; className?: string }) {
  const { user, loading, onShopPhone } = useAuth();
  // The page's address is only known in the browser.
  const here = useSyncExternalStore(noop, () => window.location.href, () => "");
  if (loading || onShopPhone) return null;
  const href = user ? mainUrl("/account") : mainUrl(`/login?next=${encodeURIComponent(here || mainUrl("/account"))}`);
  const label = user ? "Your account" : "Sign in";

  if (variant === "icon")
    return (
      <a
        href={href}
        className={cn("flex size-10 items-center justify-center rounded-full bg-white/90 text-stone-900 shadow-soft backdrop-blur", className)}
        aria-label={user ? "Your account: orders, saved shops" : "Sign in"}
        title={user ? "Your orders, saved shops and carts" : "Sign in or sign up"}
      >
        <UserRound className="size-4.5" />
      </a>
    );
  return (
    <a href={href} className={cn("inline-flex items-center gap-1.5 font-semibold", className)}>
      <UserRound className="size-4" /> {label}
      {user && <span className="font-normal opacity-70">· orders, saved shops</span>}
    </a>
  );
}
