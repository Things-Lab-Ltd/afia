"use client";

import type { Day, Hours } from "@/lib/types";
import { Toggle } from "@/components/ui/Field";
import { cn } from "@/components/ui/cn";

const DAYS: { key: Day; label: string }[] = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
];

export const DEFAULT_HOURS: Hours = {
  mon: { open: "08:00", close: "18:00" },
  tue: { open: "08:00", close: "18:00" },
  wed: { open: "08:00", close: "18:00" },
  thu: { open: "08:00", close: "18:00" },
  fri: { open: "08:00", close: "18:00" },
  sat: { open: "08:00", close: "18:00" },
  sun: null,
};

const timeClass = "h-10 rounded-xl bg-stone-50 px-2.5 text-sm font-semibold tabular ring-1 ring-inset ring-stone-200 focus:outline-none focus:ring-2 focus:ring-brand-500";

export default function HoursEditor({ value, onChange }: { value: Hours; onChange: (h: Hours) => void }) {
  const set = (day: Day, next: Hours[Day]) => onChange({ ...value, [day]: next });
  const first = DAYS.map((d) => value[d.key]).find(Boolean);

  return (
    <div>
      <div className="divide-y divide-stone-100">
        {DAYS.map(({ key, label }) => {
          const day = value[key];
          return (
            // Phones: the times go on their own line under the day (two time boxes don't fit beside it).
            <div key={key} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2">
              <Toggle checked={Boolean(day)} onChange={(on) => set(key, on ? (first ?? { open: "08:00", close: "18:00" }) : null)} label={`Open on ${label}`} />
              <span className={cn("w-24 text-sm font-semibold", !day && "text-stone-400")}>{label}</span>
              {day ? (
                <div className="flex w-full items-center gap-1.5 sm:ml-auto sm:w-auto">
                  <input type="time" value={day.open} onChange={(e) => set(key, { ...day, open: e.target.value })} className={cn(timeClass, "min-w-0 flex-1 sm:flex-none")} aria-label={`${label} opens`} />
                  <span className="text-stone-400">–</span>
                  <input type="time" value={day.close} onChange={(e) => set(key, { ...day, close: e.target.value })} className={cn(timeClass, "min-w-0 flex-1 sm:flex-none")} aria-label={`${label} closes`} />
                </div>
              ) : (
                <span className="ml-auto text-sm text-stone-400">Closed</span>
              )}
            </div>
          );
        })}
      </div>
      {first && (
        <button
          type="button"
          onClick={() => onChange(Object.fromEntries(DAYS.map((d) => [d.key, value[d.key] ? first : null])) as Hours)}
          className="mt-2 text-sm font-semibold text-brand-700"
        >
          Use {first.open}–{first.close} for every open day
        </button>
      )}
    </div>
  );
}
