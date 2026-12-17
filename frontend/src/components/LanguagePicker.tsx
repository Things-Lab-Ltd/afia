"use client";

import { Languages } from "lucide-react";
import { LANGUAGES, useT } from "@/lib/i18n";
import { cn } from "@/components/ui/cn";

// English, Pidgin or Igbo for this phone. Saved on the phone, not the account.
export default function LanguagePicker({ className }: { className?: string }) {
  const { lang, setLang, t } = useT();
  return (
    // On narrow phones the buttons drop under the label instead of running off the edge.
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <Languages className="size-4.5 text-stone-500" aria-hidden />
      <span className="flex-1 text-sm font-semibold">{t("settings.language")}</span>
      <div className="flex flex-wrap gap-1.5">
        {LANGUAGES.filter((l) => l.ready).map((l) => (
          <button
            key={l.code}
            type="button"
            aria-pressed={lang === l.code}
            onClick={() => setLang(l.code)}
            className={cn("rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset transition", lang === l.code ? "bg-brand-700 text-white ring-brand-700" : "ring-stone-200 hover:bg-stone-50")}
          >
            {l.label}
            {l.beta && <sup className="ml-0.5 text-[10px] font-bold uppercase opacity-70">beta</sup>}
          </button>
        ))}
      </div>
    </div>
  );
}
