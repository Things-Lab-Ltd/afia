import type { Day, Hours } from "./types";

const ORDER: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const LABELS: Record<Day, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

// Shop hours are Enugu time (WAT, UTC+1), whatever the viewer's device clock says.
const enuguNow = () => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: get("weekday").toLowerCase().slice(0, 3) as Day, time: `${get("hour")}:${get("minute")}` };
};

// The "Closed today" switch wins over the weekly hours while it lasts.
export const isTemporarilyClosed = (closedUntil?: string | null) => Boolean(closedUntil && new Date(closedUntil) > new Date());

export const openNow = (hours: Hours | null, closedUntil?: string | null) => {
  if (isTemporarilyClosed(closedUntil)) return false;
  if (!hours) return null;
  const { day, time } = enuguNow();
  const today = hours[day];
  return Boolean(today && time >= today.open && time < today.close);
};

export const hoursRows = (hours: Hours | null) =>
  ORDER.slice(1)
    .concat("sun")
    .map((day) => ({ day: LABELS[day], value: hours?.[day] ? `${hours[day]!.open} – ${hours[day]!.close}` : "Closed" }));

// Enugu calendar date, `offset` days from today, as YYYY-MM-DD.
export const enuguDate = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(Date.now() + offset * 86_400_000));

const weekdayFmt = new Intl.DateTimeFormat("en-NG", { weekday: "long", timeZone: "Africa/Lagos" });
const shortDateFmt = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });

// closedUntil is the moment the shop opens again (start of that Enugu day): "Back tomorrow" / "Back Monday" / "Back Tue 22 Dec".
export const reopenLabel = (closedUntil: string) => {
  const reopen = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(closedUntil));
  if (reopen === enuguDate(1)) return "Back tomorrow";
  const days = Math.round((Date.parse(reopen) - Date.parse(enuguDate(0))) / 86_400_000);
  if (days > 1 && days < 7) return `Back ${weekdayFmt.format(new Date(closedUntil))}`;
  return `Back ${shortDateFmt.format(new Date(closedUntil))}`;
};
