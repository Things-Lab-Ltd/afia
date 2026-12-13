"use client";

import { useEffect, useState } from "react";
import { Clock3, MapPinOff, TriangleAlert } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { Shift } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Avatar, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Select } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

const fmtTime = (iso: string) => new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));
const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const hours = (from: string, to: string | null) => {
  const ms = (to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime();
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${h}h ${m}m`;
};

const recentDays = () => {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" });
  const label = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - i * 86_400_000);
    return { value: fmt.format(d), label: i === 0 ? "Today" : i === 1 ? "Yesterday" : label.format(d) };
  });
};

export default function ShiftsPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const days = recentDays();
  const [date, setDate] = useState(days[0].value);
  const [data, setData] = useState<{ shifts: Shift[]; farMetres: number } | null>(null);
  const allowed = can("reports.view");

  useEffect(() => {
    if (!shop || !allowed) return;
    let cancelled = false;
    api<{ shifts: Shift[]; farMetres: number }>(shopPath(`/shifts?date=${date}`), { auth: true })
      .then((d) => !cancelled && setData(d))
      .catch((err) => toast(errorMessage(err), "error"));
    return () => {
      cancelled = true;
    };
  }, [shop, allowed, shopPath, date, toast]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="shifts" />;
  const physical = shop.type === "PHYSICAL";

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Shifts" subtitle="Who clocked in, when, and from where." />
      <Select
        value={date}
        onChange={(e) => {
          setData(null);
          setDate(e.target.value);
        }}
        className="mb-4 w-full sm:w-60"
        aria-label="Day"
      >
        {days.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </Select>
      {!data ? (
        <Skeleton className="h-40" />
      ) : data.shifts.length === 0 ? (
        <EmptyState className="mt-10" icon={<Clock3 className="size-7" />} title="No shifts" body="Staff clock in from their home screen." />
      ) : (
        <Card className="divide-y divide-stone-100">
          {data.shifts.map((s) => {
            const name = s.user?.name || s.user?.phone || "Staff";
            const far = s.clockInDistanceM != null && s.clockInDistanceM > data.farMetres;
            const noFix = physical && s.clockInLat == null;
            return (
              <div key={s.id} className="flex items-start gap-3 p-4">
                <Avatar name={name} className="size-10" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{name}</p>
                  <p className="text-sm text-stone-600 tabular">
                    {fmtTime(s.clockInAt)} – {s.clockOutAt ? fmtTime(s.clockOutAt) : <span className="font-semibold text-brand-700">still in</span>} ·{" "}
                    {hours(s.clockInAt, s.clockOutAt)}
                  </p>
                  {far && (
                    <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-marigold-700">
                      <TriangleAlert className="size-4" /> Clocked in {metres(s.clockInDistanceM!)} from the shop
                    </p>
                  )}
                  {noFix && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-stone-500">
                      <MapPinOff className="size-4" /> No location at clock-in
                    </p>
                  )}
                  {s.closedReason && <p className="mt-1 text-sm text-stone-500">Ended by Afia: {s.closedReason}</p>}
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
