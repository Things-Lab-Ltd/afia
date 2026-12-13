import { PAYMENT_METHODS } from "@/lib/methods";
import type { PaymentMethod } from "@/lib/types";
import { cn } from "@/components/ui/cn";

export default function MethodPicker({ value, onChange, className }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void; className?: string }) {
  return (
    <div className={cn("grid grid-cols-3 gap-2", className)}>
      {PAYMENT_METHODS.map((m) => (
        <button
          key={m.value}
          type="button"
          onClick={() => onChange(m.value)}
          className={cn(
            "flex flex-col items-center gap-1.5 rounded-2xl py-3 text-sm font-semibold ring-1 transition",
            value === m.value ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500" : "bg-white text-stone-600 ring-stone-200 hover:ring-stone-300"
          )}
        >
          {m.icon}
          {m.label}
        </button>
      ))}
    </div>
  );
}
