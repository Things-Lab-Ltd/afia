"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, ShoppingBag, Smartphone, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { signInToSave } from "@/lib/buyer";
import { CART_ADDED } from "@/lib/cart";
import { Button } from "@/components/ui/Button";

// After a signed-out buyer adds to a cart: make a free account to keep it. Not a wall: the cart
// works without one. "Not now" hides it for a few days.
const DISMISSED = "afia:cartPromptAt";
const QUIET_FOR_MS = 3 * 24 * 60 * 60 * 1000;

const quiet = () => {
  try {
    return Date.now() - Number(localStorage.getItem(DISMISSED) || 0) < QUIET_FOR_MS;
  } catch {
    return false;
  }
};

export default function CartSavePrompt() {
  const { user, loading, onShopPhone } = useAuth();
  const [open, setOpen] = useState(false);
  const signedOut = !loading && !user && !onShopPhone;
  // It belongs to the page where the item was added: moving on closes it, and it never covers the
  // cart's Place order button.
  const pathname = usePathname();
  const [shownOn, setShownOn] = useState<string | null>(null);
  const onCart = pathname.endsWith("/cart");

  useEffect(() => {
    if (!signedOut) return;
    const onAdded = () => {
      if (quiet()) return;
      setShownOn(pathname);
      setOpen(true);
    };
    window.addEventListener(CART_ADDED, onAdded);
    return () => window.removeEventListener(CART_ADDED, onAdded);
  }, [signedOut, pathname]);

  if (!open || !signedOut || onCart || (shownOn && shownOn !== pathname)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, String(Date.now()));
    } catch {}
    setOpen(false);
  };

  return (
    <aside
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md animate-sheet-up overflow-hidden rounded-[28px] bg-white shadow-float ring-1 ring-stone-900/5 sm:bottom-5"
      role="dialog"
      aria-label="Keep your cart"
    >
      <div className="relative bg-brand-800 px-5 pb-4 pt-5 text-white">
        <span className="absolute -right-10 -top-10 size-36 rounded-full bg-brand-600/50 blur-xl" aria-hidden />
        <span className="absolute bottom-0 left-0 h-1 w-full bg-marigold-400" aria-hidden />
        <button type="button" onClick={dismiss} className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25" aria-label="Close">
          <X className="size-4" />
        </button>
        <span className="relative flex size-11 items-center justify-center rounded-2xl bg-marigold-400 text-brand-900">
          <ShoppingBag className="size-5" />
        </span>
        <p className="relative mt-3 text-lg font-bold">Added to your cart</p>
        <p className="relative text-sm text-brand-100">Sign up free so you don&apos;t lose it.</p>
      </div>
      <div className="px-5 pb-5 pt-4">
        <ul className="space-y-2.5 text-sm text-stone-700">
          <li className="flex items-center gap-2.5">
            <Smartphone className="size-4 shrink-0 text-brand-700" /> Your cart, saved on any phone you sign in on
          </li>
          <li className="flex items-center gap-2.5">
            <Bell className="size-4 shrink-0 text-brand-700" /> Follow shops and hear about their sales first
          </li>
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={dismiss}>
            Not now
          </Button>
          <Button onClick={signInToSave}>Sign up free</Button>
        </div>
      </div>
    </aside>
  );
}
