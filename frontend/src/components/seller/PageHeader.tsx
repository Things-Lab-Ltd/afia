"use client";

import { usePathname, useRouter } from "next/navigation";
import { NAV } from "@/lib/nav";

// A page the menu links to directly has no back arrow: the menu and section tabs are the way around.
const MENU_PAGES = new Set(NAV.flatMap((g) => g.pages.map((p) => p.href)));
import { ArrowLeft } from "lucide-react";

export default function PageHeader({ title, subtitle, action, back }: { title: string; subtitle?: string; action?: React.ReactNode; back?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const showBack = !MENU_PAGES.has(pathname);
  return (
    <div className="mb-5 flex items-start gap-3">
      {showBack && (
        <button
          type="button"
          onClick={() => (back ? router.push(back) : router.back())}
          className="-ml-2 mt-0 flex size-10 shrink-0 items-center justify-center rounded-full text-stone-700 hover:bg-stone-100"
          aria-label="Back"
        >
          <ArrowLeft className="size-5" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="break-words font-display text-[clamp(1.9rem,6vw,2.6rem)] font-bold leading-[0.95] tracking-tight text-brand-950 [font-stretch:80%]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
