"use client";

import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { StaffBoardRow } from "@/lib/types";
import { Avatar, Card, Skeleton } from "@/components/ui/Display";
import { Segmented } from "@/components/ui/Field";

type Period = "today" | "week" | "month";

// Who sold the most, by paid sales they recorded.
export default function StaffBoard() {
  const { shop, shopPath } = useSeller();
  const [period, setPeriod] = useState<Period>("week");
  const [rows, setRows] = useState<StaffBoardRow[] | null>(null);

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<{ people: StaffBoardRow[] }>(shopPath(`/staff-board?period=${period}`), { auth: true })
      .then((d) => !cancelled && setRows(d.people))
      .catch(() => !cancelled && setRows([]));
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath, period]);

  const top = rows?.[0]?.salesKobo ?? 0;
  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-bold">
          <Trophy className="size-5 text-marigold-500" /> Top sellers
        </h2>
        <Segmented
          value={period}
          onChange={(p) => {
            setRows(null);
            setPeriod(p);
          }}
          options={[
            { value: "today", label: "Today" },
            { value: "week", label: "This week" },
            { value: "month", label: "This month" },
          ]}
        />
      </div>
      {rows === null ? (
        <Skeleton className="mt-4 h-24" />
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-stone-500">No paid sales yet in this period.</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {rows.map((r, i) => (
            <li key={r.userId} className="flex items-center gap-3">
              <span className="w-5 text-center text-sm font-bold text-stone-400">{i + 1}</span>
              <Avatar name={r.name} className="size-9" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate font-semibold">{r.name}</p>
                  <p className="font-bold tabular">{money(r.salesKobo)}</p>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${top ? Math.max(4, (r.salesKobo / top) * 100) : 0}%` }} />
                </div>
                <p className="mt-0.5 text-xs text-stone-500">
                  {r.count} sale{r.count === 1 ? "" : "s"}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
