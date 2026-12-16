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
export default function StallTag({ children, size = "md", className }: { children: React.ReactNode; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block max-w-full -rotate-1 truncate rounded-md bg-marigold-400 font-display font-bold uppercase leading-none tracking-wide text-brand-950 shadow-[0_2px_0_rgb(11_66_49/0.25)] [font-stretch:80%]",
        size === "sm" ? "px-2 py-[5px] text-[11px]" : "px-2.5 py-1 text-[13px]",
        className
      )}
    >
      {children}
    </span>
  );
}
