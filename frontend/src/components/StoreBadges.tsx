import { DoorClosed, Globe, MapPin } from "lucide-react";
import { reopenLabel } from "@/lib/hours";
import { cn } from "@/components/ui/cn";

// "Visit in store": a physical shop whose location the Afia team confirmed.
export function VisitInStoreBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white", className)}>
      <MapPin className="size-3" /> Visit in store
    </span>
  );
}

export function OnlineBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-200", className)}>
      <Globe className="size-3" /> Online store
    </span>
  );
}

// Shown while the owner has the "Closed today" switch on.
export function ClosedBanner({ closedUntil, note, className }: { closedUntil: string; note?: string | null; className?: string }) {
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl bg-marigold-50 p-3 text-sm ring-1 ring-marigold-300", className)}>
      <DoorClosed className="mt-0.5 size-5 shrink-0 text-marigold-700" />
      <p>
        <span className="font-bold text-marigold-700">Closed for now · {reopenLabel(closedUntil)}.</span>{" "}
        <span className="text-stone-700">{note ? `${note}. ` : ""}Call or WhatsApp before you go.</span>
      </p>
    </div>
  );
}
