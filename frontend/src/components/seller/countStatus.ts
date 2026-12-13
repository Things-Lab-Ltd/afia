import type { StockCountStatus } from "@/lib/types";

export const COUNT_STATUS: Record<StockCountStatus, { label: string; tone: "amber" | "green" | "stone" }> = {
  SUBMITTED: { label: "To review", tone: "amber" },
  APPLIED: { label: "Applied", tone: "green" },
  DISCARDED: { label: "Discarded", tone: "stone" },
};
