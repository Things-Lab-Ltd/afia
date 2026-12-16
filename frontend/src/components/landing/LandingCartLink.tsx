"use client";

import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { cartCount, useAllCarts } from "@/lib/cart";

// Shown only once the shopper has something in a cart, so the header stays short for everyone else.
export default function LandingCartLink() {
  const count = useAllCarts().reduce((n, c) => n + cartCount(c), 0);
  if (!count) return null;
  return (
    <Link href="/cart" className="relative flex size-10 items-center justify-center rounded-full text-stone-700 hover:bg-stone-100" aria-label={`Cart, ${count} items`}>
      <ShoppingBag className="size-5" />
      <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-marigold-400 px-1 text-[11px] font-bold text-brand-950 tabular-nums">{count > 99 ? "99+" : count}</span>
    </Link>
  );
}
