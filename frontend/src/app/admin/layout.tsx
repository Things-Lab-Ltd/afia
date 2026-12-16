"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth";
import Logo from "@/components/brand/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";

const NAV = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/shops?queue=1", label: "Verification queue", match: "queue" },
  { href: "/admin/shops", label: "All shops" },
  { href: "/admin/trust", label: "Problems & reports" },
  { href: "/admin/agents", label: "Agents" },
];

// Afia team area. The API refuses non-admins on every request; this only decides what to render.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=%2Fadmin");
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-brand-700" />
      </div>
    );
  }
  if (user.role !== "ADMIN") {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<ShieldAlert className="size-7" />} title="Afia team only" body="This area is for the Afia team." action={<ButtonLink href="/dashboard">Go to my shop</ButtonLink>} />
      </main>
    );
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-ink text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/admin" className="flex items-center gap-2 text-xl">
            <Logo tone="light" />
            <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide">Admin</span>
          </Link>
          <Suspense fallback={<div className="flex-1" />}>
            <AdminNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

function AdminNav() {
  const pathname = usePathname();
  const queue = useSearchParams().get("queue") === "1";
  return (
    <nav className="no-scrollbar flex flex-1 gap-1 overflow-x-auto text-sm">
      {NAV.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : item.href.startsWith("/admin/shops")
            ? pathname.startsWith("/admin/shops") && Boolean(item.match) === queue
            : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn("shrink-0 rounded-full px-3 py-1.5 font-semibold transition", active ? "bg-white text-ink" : "text-white/70 hover:text-white")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
