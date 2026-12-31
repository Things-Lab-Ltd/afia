"use client";

import { Landmark, Wallet } from "lucide-react";
import { cn } from "@/components/ui/cn";

// A transfer into the shop's Afia account number confirms itself when the bank tells Afia; one into
// the trader's own account has to be checked by a person. Only shown when the shop has an Afia account.
export default function TransferAccountPick({
  value,
  onChange,
  account,
  labels,
}: {
  value: boolean;
  onChange: (toShopAccount: boolean) => void;
  account: { accountNumber: string; bankName: string | null };
  labels: { title: string; afia: string; afiaHint: string; own: string; ownHint: string };
}) {
  const options = [
    { on: true, icon: <Landmark className="size-4.5" />, label: labels.afia, hint: `${account.bankName ? `${account.bankName} ` : ""}${account.accountNumber} · ${labels.afiaHint}` },
    { on: false, icon: <Wallet className="size-4.5" />, label: labels.own, hint: labels.ownHint },
  ];
  return (
    <div className="mt-3">
      <p className="mb-2 text-sm font-semibold text-stone-700">{labels.title}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={labels.title}>
        {options.map((o) => (
          <button
            key={String(o.on)}
            type="button"
            role="radio"
            aria-checked={value === o.on}
            onClick={() => onChange(o.on)}
            className={cn(
              "flex min-w-0 items-start gap-2.5 rounded-2xl p-3 text-left ring-1 transition",
              value === o.on ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500" : "bg-white text-stone-700 ring-stone-200 hover:ring-stone-300"
            )}
          >
            <span className="mt-0.5 shrink-0">{o.icon}</span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{o.label}</span>
              <span className="block text-xs text-stone-500 tabular">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
