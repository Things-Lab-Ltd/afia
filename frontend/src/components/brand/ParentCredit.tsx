import { PARENT } from "@/lib/brand";
import { cn } from "@/components/ui/cn";

// "A Things Lab product": says who stands behind Afia. `tone="light"` for dark backgrounds.
export default function ParentCredit({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <p className={cn("text-xs", tone === "dark" ? "text-stone-400" : "text-brand-200", className)}>
      A <span className={cn("font-semibold", tone === "dark" ? "text-stone-600" : "text-white")}>{PARENT}</span> product
    </p>
  );
}
