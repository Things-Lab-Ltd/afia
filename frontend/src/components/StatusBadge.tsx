import type { ShopStatus } from "@/lib/types";

const STYLES: Record<ShopStatus, { label: string; className: string }> = {
  VERIFIED: { label: "Verified", className: "bg-brand-50 text-brand-800" },
  UNVERIFIED: { label: "Awaiting check", className: "bg-amber-50 text-amber-800" },
  SUSPENDED: { label: "Suspended", className: "bg-red-50 text-red-800" },
};

export default function StatusBadge({ status }: { status: ShopStatus }) {
  const s = STYLES[status];
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${s.className}`}>{s.label}</span>;
}
