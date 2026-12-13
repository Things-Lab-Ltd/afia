// Enugu is on West Africa Time (UTC+1, no daylight saving), so day boundaries are fixed offsets.
const WAT_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Start of the current day, week (Monday) and month in Enugu, as UTC Date objects.
const periodStarts = (now = new Date()) => {
  const local = new Date(now.getTime() + WAT_OFFSET_MS);
  const dayStartLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const weekday = (local.getUTCDay() + 6) % 7; // Monday = 0
  const monthStartLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1);
  return {
    today: new Date(dayStartLocal - WAT_OFFSET_MS),
    week: new Date(dayStartLocal - weekday * DAY_MS - WAT_OFFSET_MS),
    month: new Date(monthStartLocal - WAT_OFFSET_MS),
  };
};

// "2026-12-12" -> the moment that day starts in Enugu, as a UTC Date.
const watDateStart = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) - WAT_OFFSET_MS);

// The Enugu calendar date of a moment, as "YYYY-MM-DD".
const watDate = (when = new Date()) => new Date(when.getTime() + WAT_OFFSET_MS).toISOString().slice(0, 10);

module.exports = { periodStarts, watDateStart, watDate, WAT_OFFSET_MS, DAY_MS };
