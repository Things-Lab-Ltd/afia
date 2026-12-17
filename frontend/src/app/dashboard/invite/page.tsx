"use client";

import { useEffect, useState } from "react";
import { Copy, Gift, MessageCircle, UserPlus } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

interface ReferralInfo {
  code: string;
  link: string;
  rule: { sales: number; days: number };
  monthsEarned: number;
  referrals: { id: string; who: string; shop: string | null; status: "PENDING" | "QUALIFIED"; rewardMonths: number; createdAt: string }[];
}

// Invite other traders. Each one who starts selling earns a free month of Pro.
export default function InvitePage() {
  const toast = useToast();
  const [info, setInfo] = useState<ReferralInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<ReferralInfo>("/api/me/referral", { auth: true }).then(setInfo).catch((err) => setError(errorMessage(err)));
  }, []);
  if (!info) return <div>{error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-60" />}</div>;
  const message = `I use Afia to run my shop: sales, stock, debts and my own online store. Join with my link: ${info.link}`;
  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Invite a trader" subtitle="Get a month of Afia Pro free for each one who starts selling" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start [&>*]:min-w-0">
      <Card className="space-y-4 p-5 text-center">
        <Gift className="mx-auto size-10 text-brand-700" />
        <div>
          <p className="text-sm text-stone-500">Your invite code</p>
          <p className="font-display text-4xl font-bold tracking-[0.2em]">{info.code}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="col-span-2 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-4 py-3 text-sm font-semibold text-white">
            <MessageCircle className="size-4" /> Share on WhatsApp
          </a>
          <Button variant="secondary" className="col-span-2" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard.writeText(info.link).then(() => toast("Link copied"), () => toast("Couldn't copy", "error"))}>
            Copy link
          </Button>
        </div>
        <p className="text-xs text-stone-500">
          It counts when their shop has {info.rule.sales} paid sales on {info.rule.days} different days. Pro isn&apos;t out yet: your free months are saved and start when it is.
        </p>
      </Card>
      <div className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="font-semibold">People you invited</h2>
        {info.monthsEarned > 0 && <Badge tone="green">{info.monthsEarned} free month{info.monthsEarned === 1 ? "" : "s"}</Badge>}
      </div>
      {!info.referrals.length ? (
        <EmptyState icon={<UserPlus className="size-7" />} title="No one yet" body="Share your link with traders you know. They sign up with it, or type your code." />
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {info.referrals.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{r.shop ?? r.who}</p>
                <p className="text-xs text-stone-500">{r.shop ? `${r.who} · ` : ""}joined {formatDate(r.createdAt)}</p>
              </div>
              {r.status === "QUALIFIED" ? <Badge tone="green">{r.rewardMonths ? "+1 month" : "Selling"}</Badge> : <Badge tone="stone">Not selling yet</Badge>}
            </div>
          ))}
        </Card>
      )}
      </div>
      </div>
    </div>
  );
}
