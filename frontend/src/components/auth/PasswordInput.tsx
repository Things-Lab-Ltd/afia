"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/Field";

// A password box with a show/hide button (people type on small screens; let them check it).
export default function PasswordInput({ id, value, onChange, autoComplete, invalid, placeholder }: { id: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password"; invalid?: boolean; placeholder?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} maxLength={128} aria-invalid={invalid || undefined} placeholder={placeholder} className="pr-12" />
      <button type="button" onClick={() => setShown((s) => !s)} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-stone-500 hover:text-ink" aria-label={shown ? "Hide password" : "Show password"}>
        {shown ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </div>
  );
}
