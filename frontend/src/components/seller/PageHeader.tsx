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
    // On a narrow phone the action drops under the title instead of squeezing it mid-word.
    <div className="mb-5 flex flex-wrap items-start gap-x-3 gap-y-2">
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
      <div className="min-w-0 flex-1 basis-48">
        <h1 className="break-words font-display text-[clamp(1.9rem,6vw,2.6rem)] font-semibold leading-[1.08] tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </div>
  );
}
