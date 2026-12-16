"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";

// The landing page's top-right links. Signed in: where you'd go next, and who you are.
export default function LandingAuthLinks() {
  const { user, loading } = useAuth();
  if (!loading && user) {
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
      <Link href="/login" className="rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100">
        Sign in
      </Link>
      <Link href="/login?as=seller" className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-stone-800">
        Start selling
      </Link>
    </>
  );
}
