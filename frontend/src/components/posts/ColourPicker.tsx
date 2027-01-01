"use client";

import { Check } from "lucide-react";
import { ACCENTS } from "@/lib/storeDesign";
import type { StoreAccent } from "@/lib/types";
import { cn } from "@/components/ui/cn";

export default function ColourPicker({ value, onChange }: { value: StoreAccent; onChange: (accent: StoreAccent) => void }) {
  return (
    <div role="group" aria-label="Colour" className="grid max-w-104 grid-cols-5 justify-items-start gap-2 min-[360px]:grid-cols-9">
      {(Object.keys(ACCENTS) as StoreAccent[]).map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          aria-label={ACCENTS[k].label}
          aria-pressed={value === k}
          style={{ background: ACCENTS[k].color, color: ACCENTS[k].ink }}
          className={cn("flex aspect-square w-full max-w-10 items-center justify-center rounded-full ring-offset-2 transition active:scale-95", value === k && "ring-2 ring-ink")}
        >
          {value === k && <Check className="size-5" />}
        </button>
      ))}
    </div>
  );
}
