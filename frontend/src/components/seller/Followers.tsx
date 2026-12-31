"use client";

import Link from "next/link";
import { BellRing, ChevronRight, Users } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useApi } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import { cn } from "@/components/ui/cn";

interface Followers {
  total: number;
  newThisWeek: number;
  // When followers can next be told about a sale (they hear from a shop at most once a day); null: now.
  nextMessageAt: string | null;
}

// Numbers only: the shop never sees who its followers are. Owners and managers.
const useFollowers = () => {
  const { shop, shopPath, can } = useSeller();
  return useApi<Followers>(shop && can("promo.manage") && shopPath("/followers"), { quiet: true }).data ?? null;
};

// "40 followers · 6 new this week", on Home and the Marketing pages.
// flat: inside another card.
export function FollowerLine({ href, flat }: { href?: string; flat?: boolean }) {
  const f = useFollowers();
  const { t } = useT();
  if (!f) return null;
  const body = (
    <>
      <Users className="size-5 shrink-0 text-brand-700" aria-hidden />
      <span className="min-w-0 flex-1 text-sm">
        {f.total === 0 ? (
          <span className="text-stone-600">{t("followers.none")}</span>
        ) : (
          <>
            <span className="font-bold tabular">{f.total === 1 ? t("followers.one") : t("followers.many", { count: f.total.toLocaleString("en-NG") })}</span>
            {f.newThisWeek > 0 && <span className="text-stone-500 tabular"> · {t("followers.new", { count: f.newThisWeek.toLocaleString("en-NG") })}</span>}
          </>
        )}
      </span>
      {href && f.total > 0 && <ChevronRight className="size-4 shrink-0 text-stone-400" aria-hidden />}
    </>
  );
  const cls = cn("flex items-center gap-3 rounded-2xl", flat ? "mt-2 bg-stone-50 p-3" : "bg-white px-4 py-3 shadow-soft");
  return href && f.total > 0 ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

// On the new flash sale form: who will hear about it.
export function FlashReach() {
  const f = useFollowers();
  if (!f) return null;
  const text =
    f.total === 0
      ? "No followers to tell yet. The sale still shows on your store page."
      : f.nextMessageAt
        ? `Your followers heard about a sale in the last 24 hours, so they won't be told about this one. You can tell them again from ${formatDateTime(f.nextMessageAt)}.`
        : f.total === 1
          ? "Your 1 follower will be told as soon as you save."
          : `Your ${f.total.toLocaleString("en-NG")} followers will be told as soon as you save.`;
  return (
    <p className="flex items-start gap-2.5 rounded-2xl bg-brand-50 p-3 text-sm text-brand-900">
      <BellRing className="mt-0.5 size-4 shrink-0" aria-hidden /> <span className="min-w-0">{text}</span>
    </p>
  );
}
