import { money } from "@/lib/format";
import { cn } from "@/components/ui/cn";

const DAY = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" });

// Seven bars, today highlighted. Days are Enugu dates (YYYY-MM-DD) from the API.
export default function SalesChart({ days }: { days: { day: string; salesKobo: number }[] }) {
  const max = Math.max(...days.map((d) => d.salesKobo), 1);
  const best = days.reduce((a, b) => (b.salesKobo > a.salesKobo ? b : a), days[0]);
  return (
    <div>
      <div className="flex h-36 items-end gap-2">
        {days.map((d, i) => {
          const today = i === days.length - 1;
          const pct = d.salesKobo === 0 ? 0 : Math.max(6, (d.salesKobo / max) * 100);
          return (
            <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className={cn("w-full rounded-xl transition-all", today ? "bg-brand-600" : "bg-brand-100 group-hover:bg-brand-200", pct === 0 && "bg-stone-100")}
                style={{ height: pct === 0 ? 6 : `${pct}%` }}
                title={`${d.day}: ${money(d.salesKobo)}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2">
        {days.map((d, i) => (
          <span key={d.day} className={cn("flex-1 text-center text-xs", i === days.length - 1 ? "font-bold text-ink" : "text-stone-400")}>
            {i === days.length - 1 ? "Today" : DAY.format(new Date(`${d.day}T12:00:00Z`))}
          </span>
        ))}
      </div>
      {/* Exact amounts under the chart, not squeezed over the bars (never shortened to "₦28k"). */}
      <p className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-stone-500">
        {best.salesKobo > 0 && best !== days[days.length - 1] && (
          <span>
            Best day: {DAY.format(new Date(`${best.day}T12:00:00Z`))}, <span className="font-semibold text-ink tabular">{money(best.salesKobo)}</span>
          </span>
        )}
        <span>
          Today: <span className="font-semibold text-brand-800 tabular">{money(days[days.length - 1].salesKobo)}</span>
        </span>
      </p>
    </div>
  );
}
