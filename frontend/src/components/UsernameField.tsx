"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { ROOT_DOMAIN, STORE_SUBDOMAINS, storeLinkText } from "@/lib/config";
import { Field } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";

export type UsernameCheck = { name: string; available: boolean; reason: string | null; changeableAt?: string | null; changeEveryDays?: number };

// Same rules as the server: 3–30 letters, numbers or hyphens, no hyphen at either end or twice.
export const USERNAME = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
export const cleanUsername = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30);
// A first suggestion from the shop's name ("Ada's Fabrics" → "adas-fabrics").
export const usernameFrom = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");
const formatProblem = (v: string) =>
  v.length < 3 ? "Use at least 3 letters or numbers" : !USERNAME.test(v) || v.includes("--") ? "Use letters, numbers and single hyphens, starting and ending with a letter or number" : null;

// The shop's username, which is also its store link (<username>.afia.ng). Checks as you type.
export default function UsernameField({
  value,
  onChange,
  checkPath,
  current,
  error,
  onCheck,
}: {
  value: string;
  onChange: (v: string) => void;
  // API path that answers { available, reason } for ?name=
  checkPath: string;
  // The shop's username now (when changing it): no check needed for that one.
  current?: string;
  error?: string | null;
  onCheck?: (c: UsernameCheck | null) => void;
}) {
  const [check, setCheck] = useState<UsernameCheck | null>(null);
  const problem = value ? formatProblem(value) : null;
  const needsCheck = !!value && !problem && value !== current;

  useEffect(() => {
    if (!needsCheck) return;
    let stale = false;
    const id = setTimeout(() => {
      api<UsernameCheck>(`${checkPath}?name=${encodeURIComponent(value)}`, { auth: true })
        .then((c) => !stale && setCheck(c))
        .catch(() => {});
    }, 350);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [value, needsCheck, checkPath]);

  const status = needsCheck && check?.name === value ? check : null;
  useEffect(() => onCheck?.(status), [status, onCheck]);
  const checking = needsCheck && !status;
  const shown = error ?? problem ?? (status && !status.available ? status.reason : null);

  return (
    <Field label="Shop username" htmlFor="username" error={shown} hint={STORE_SUBDOMAINS ? "Your store link. Letters, numbers and hyphens." : `Your store link: ${storeLinkText(value || "username")}. Letters, numbers and hyphens.`}>
      <div
        className={cn(
          "flex h-12 items-center rounded-2xl bg-white pr-3 ring-1 ring-stone-200 focus-within:ring-2 focus-within:ring-brand-500",
          shown && "ring-2 ring-red-400"
        )}
      >
        <input
          id="username"
          value={value}
          onChange={(e) => onChange(cleanUsername(e.target.value))}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!shown}
          placeholder="adafabrics"
          className="h-full min-w-0 flex-1 rounded-2xl bg-transparent pl-4 text-[15px] font-semibold focus:outline-none"
        />
        {STORE_SUBDOMAINS && <span className="shrink-0 text-[15px] text-stone-400">.{ROOT_DOMAIN}</span>}
        <span className="ml-2 flex size-5 shrink-0 items-center justify-center">
          {checking ? (
            <Loader2 className="size-4 animate-spin text-stone-400" />
          ) : status?.available ? (
            <Check className="size-5 text-green-600" aria-label="Available" />
          ) : status ? (
            <X className="size-5 text-red-600" aria-label="Not available" />
          ) : null}
        </span>
      </div>
    </Field>
  );
}
