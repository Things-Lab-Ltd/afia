"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Lock } from "lucide-react";
import { useAuth } from "@/lib/auth";

// A shared phone left on the counter shouldn't stay unlocked as the last person.
const IDLE_MS = 3 * 60 * 1000;

export function ShopPhoneIdleLock() {
  const router = useRouter();
  const { onShopPhone, lock } = useAuth();

  useEffect(() => {
    if (!onShopPhone) return;
    let timer = setTimeout(fire, IDLE_MS);
    function fire() {
      lock();
      router.replace("/shop-phone");
    }
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(fire, IDLE_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [onShopPhone, lock, router]);

  return null;
}

// "Switch person" on the shop phone: back to the names and PIN pad.
export function SwitchPersonButton({ className, compact = false }: { className?: string; compact?: boolean }) {
  const router = useRouter();
  const { onShopPhone, lock, user } = useAuth();
  if (!onShopPhone) return null;
  const done = () => {
    lock();
    router.replace("/shop-phone");
  };
  if (compact) {
    return (
      <button type="button" onClick={done} className={className} aria-label="Switch person">
        <Lock className="size-5" />
      </button>
    );
  }
  return (
    <button type="button" onClick={done} className={className}>
      <Lock className="size-4.5" /> Switch person{user?.name ? ` (${user.name.split(" ")[0]})` : ""}
    </button>
  );
}
