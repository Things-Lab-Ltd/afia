"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useSeller } from "@/lib/seller";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/components/ui/Display";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/components/ui/cn";

export default function BranchSwitcher({ compact }: { compact?: boolean }) {
  const { shops, shop, setActiveShop, role, ownsAShop } = useSeller();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (!shop) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex min-w-0 items-center gap-2.5 rounded-2xl text-left transition hover:bg-stone-100",
          compact ? "px-1.5 py-1" : "w-full p-2"
        )}
      >
        <Avatar name={shop.name} src={shop.logoUrl} className={compact ? "size-9 text-sm" : "size-10"} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold leading-tight">{shop.name}</span>
          <span className="block truncate text-xs text-stone-500">
            {[role && role !== "OWNER" ? t(`role.${role}`) : null, shops.length > 1 ? `${shops.length} branches · switch` : shop.area || (shop.type === "ONLINE" ? t("store.online") : "Your shop")]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-stone-400" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Your branches">
        <ul className="-mx-2 space-y-1">
          {shops.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  setActiveShop(s.id);
                  setOpen(false);
                }}
                className={cn("flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-stone-50", s.id === shop.id && "bg-brand-50")}
              >
                <Avatar name={s.name} src={s.logoUrl} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block truncate text-sm text-stone-500">
                    {[s.myRole && s.myRole !== "OWNER" ? t(`role.${s.myRole}`) : null, s.type === "ONLINE" ? t("store.online") : s.area, `${s._count?.products ?? 0} products`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {s.id === shop.id && <Check className="size-5 text-brand-700" />}
              </button>
            </li>
          ))}
        </ul>
        {ownsAShop && (
        <Link
          href="/dashboard/shops/new"
          onClick={() => setOpen(false)}
          className="mt-3 flex items-center gap-3 rounded-2xl border-2 border-dashed border-stone-200 p-3 font-semibold text-stone-700 transition hover:border-brand-400 hover:text-brand-800"
        >
          <span className="flex size-10 items-center justify-center rounded-2xl bg-stone-100">
            <Plus className="size-5" />
          </span>
          Add a branch
        </Link>
        )}
      </Sheet>
    </>
  );
}
