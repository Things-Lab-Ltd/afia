import { cn } from "@/components/ui/cn";

// A walk-in shop's place, the way market people say it: "Ogbete Main Market · Line C · Shop C14".
// Falls back to the area. Null when there's nothing to say.
export const stallText = (shop: { building?: string | null; line?: string | null; shopNumber?: string | null; area?: string | null }) => {
  const parts = [
    shop.building,
    shop.line && (/^line\b/i.test(shop.line) ? shop.line : `Line ${shop.line}`),
    shop.shopNumber && (/^shop\b/i.test(shop.shopNumber) ? shop.shopNumber : `Shop ${shop.shopNumber}`),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : shop.area || null;
};

// Styled after the painted boards over market stalls. Used on the home page and in search results.
// tone "store": in the seller's own accent colour, for storefronts with their own look.
export default function StallTag({ children, size = "md", tone = "afia", className }: { children: React.ReactNode; size?: "sm" | "md"; tone?: "afia" | "store"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block max-w-full -rotate-1 truncate rounded-md font-display font-bold uppercase leading-none tracking-wide shadow-[0_2px_0_rgb(11_66_49/0.25)] [font-stretch:80%]",
        tone === "afia" ? "bg-marigold-400 text-brand-950" : "bg-[var(--st-accent)] text-[var(--st-accent-ink)]",
        size === "sm" ? "px-2 py-[5px] text-[11px]" : "px-2.5 py-1 text-[13px]",
        className
      )}
    >
      {children}
    </span>
  );
}
