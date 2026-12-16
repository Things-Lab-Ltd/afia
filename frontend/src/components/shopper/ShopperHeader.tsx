"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search, ShoppingBag, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cartCount, useAllCarts } from "@/lib/cart";
import Logo from "@/components/brand/Logo";

// Top bar for buyers' pages: search, the cart (every shop's), and their account.
export default function ShopperHeader({ query = "" }: { query?: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const carts = useAllCarts();
  const count = carts.reduce((n, c) => n + cartCount(c), 0);
  const [text, setText] = useState(query);
  // A new search from elsewhere (Back, a link) shows in the box.
  const [shownQuery, setShownQuery] = useState(query);
  if (shownQuery !== query) {
    setShownQuery(query);
    setText(query);
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q.length >= 2) router.push(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/60 bg-canvas/90 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-4 sm:px-4">
        <Link href="/" className="shrink-0 text-xl sm:text-2xl" aria-label="Afia home">
          <Logo />
        </Link>
        <form onSubmit={submit} className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-white pl-4 pr-1 shadow-soft ring-1 ring-stone-900/5 focus-within:ring-2 focus-within:ring-brand-500">
          <Search className="size-4.5 shrink-0 text-stone-400" />
          <input
            type="search"
            name="q"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search products and shops"
            enterKeyHint="search"
            aria-label="Search products and shops"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-stone-400 [&::-webkit-search-cancel-button]:hidden"
          />
          <button type="submit" className="hidden h-9 rounded-full bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 sm:block">
            Search
          </button>
        </form>
        <Link href="/cart" className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-stone-800 shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50" aria-label={count ? `Cart, ${count} items` : "Cart"}>
          <ShoppingBag className="size-5" />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-marigold-400 px-1 text-[11px] font-bold text-brand-950 tabular">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Link>
        <Link
          href={user ? "/account" : "/login?next=%2Faccount"}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-stone-800 shadow-soft ring-1 ring-stone-900/5 hover:bg-stone-50"
          aria-label={user ? "My account" : "Sign in"}
          title={user ? "My orders, saved shops and business" : "Sign in or sign up"}
        >
          <UserRound className="size-5" />
        </Link>
      </div>
    </header>
  );
}
