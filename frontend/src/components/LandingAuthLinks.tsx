"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";

// The landing page's top-right links. Signed in: where you'd go next, and who you are.
// The seller pitch is only for people who aren't signed in (and not while we're still checking).
export default function LandingAuthLinks() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    return (
      <>
        <Link href="/account" className="hidden max-w-40 truncate rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100 sm:block">
          {user.name?.split(" ")[0] || "My account"}
        </Link>
        <Link href="/dashboard" className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-stone-800">
          My shop
        </Link>
      </>
    );
  }
  return (
    <>
      <Link href="/login?as=seller&new=1" className="order-first mr-2 hidden items-center gap-1 font-medium text-stone-600 hover:text-brand-800 lg:flex">
        Have something to sell? <span className="font-semibold text-brand-700">Get a space</span> <ArrowRight className="size-3.5 text-brand-700" />
      </Link>
      <Link href="/login" className="rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100">
        Sign in
      </Link>
      {/* Phones and tablets: the one seller button, where the longer line above doesn't fit. */}
      <Link href="/login?as=seller&new=1" className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-stone-800 lg:hidden">
        Start selling
      </Link>
    </>
  );
}
