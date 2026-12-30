import { watToday } from "./expenses";

// Date ranges for the report pages, in Enugu days (YYYY-MM-DD), and how to group a range's days
// into chart points: days for a month or less, weeks up to about four months, months beyond.

export type RangeKey = "7d" | "30d" | "90d" | "month" | "lastMonth" | "year" | "lastYear" | "custom";
export const RANGES: { value: Exclude<RangeKey, "custom">; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "month", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "lastYear", label: "Last year" },
];

const DAY = 86_400_000;
const parse = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (ymd: string, n: number) => fmt(parse(ymd) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((parse(to) - parse(from)) / DAY) + 1;

export function rangeDates(key: RangeKey, custom?: { from: string; to: string }): { from: string; to: string } {
  const today = watToday();
  const [y, m] = today.split("-").map(Number);
  switch (key) {
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "lastMonth": {
      const first = fmt(Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 1));
      const last = fmt(Date.UTC(y, m - 1, 1) - DAY);
      return { from: first, to: last };
    }
    case "year":
      return { from: `${y}-01-01`, to: today };
    case "lastYear":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default:
      return custom ?? { from: addDays(today, -29), to: today };
  }
}

const dayLabel = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "UTC" });
const dayTitle = new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat("en-NG", { month: "short", timeZone: "UTC" });
const monthTitle = new Intl.DateTimeFormat("en-NG", { month: "long", year: "numeric", timeZone: "UTC" });

export const prettyDay = (ymd: string) => dayLabel.format(parse(ymd));
export const prettyRange = (from: string, to: string) => {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const a = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(parse(from));
  const b = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(parse(to));
  return from === to ? b : `${a} – ${b}`;
};

export type Grain = "day" | "week" | "month";
export const grainFor = (days: number): Grain => (days <= 31 ? "day" : days <= 120 ? "week" : "month");

// Adds up daily rows into chart points. `sum` lists the numeric fields to add.
export function bucket<T extends { day: string }>(rows: T[], grain: Grain, sum: (keyof T)[]) {
  const out: { key: string; label: string; title: string; rows: T[] }[] = [];
  for (const r of rows) {
    let key = r.day;
    if (grain === "week") {
      // Weeks start on Monday.
      const wd = (new Date(parse(r.day)).getUTCDay() + 6) % 7;
      key = addDays(r.day, -wd);
    } else if (grain === "month") key = `${r.day.slice(0, 7)}-01`;
    let b = out[out.length - 1];
    if (!b || b.key !== key) {
      const label = grain === "month" ? monthLabel.format(parse(key)) : dayLabel.format(parse(grain === "week" && key < rows[0].day ? rows[0].day : key));
      const title = grain === "day" ? dayTitle.format(parse(key)) : grain === "week" ? `Week of ${dayLabel.format(parse(key))}` : monthTitle.format(parse(key));
      b = { key, label, title, rows: [] };
      out.push(b);
    }
    b.rows.push(r);
  }
  return out.map((b) => {
    const totals = Object.fromEntries(sum.map((k) => [k, b.rows.reduce((n, r) => n + Number(r[k] ?? 0), 0)])) as Record<keyof T, number>;
    return { key: b.key, label: b.label, title: b.title, ...totals };
  });
}

// "+12%" against the period before; null when there's nothing to compare with.
export const change = (now: number, before: number) => (before ? Math.round(((now - before) / Math.abs(before)) * 100) : null);
