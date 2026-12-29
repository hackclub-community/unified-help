export const MAX_ACTIVITY_SPAN_DAYS = 400;

const DAY_MS = 86400000;
const MAX_TIMESTAMP_MS = 8.64e15;

export type ActivityRange =
  | { ok: true; oldest: Date; newest: Date }
  | { ok: false; error: string };

export function validateActivitySpan(oldest: Date, newest: Date) {
  if (oldest > newest) return "oldest must be before newest";
  if (newest.getTime() - oldest.getTime() > MAX_ACTIVITY_SPAN_DAYS * DAY_MS)
    return `Date range must be ${MAX_ACTIVITY_SPAN_DAYS} days or less`;
  return null;
}

function parseTimestamp(value: string) {
  if (!/^-?\d+$/.test(value)) return null;
  const ms = Number(value);
  if (!Number.isSafeInteger(ms) || Math.abs(ms) > MAX_TIMESTAMP_MS) return null;
  return new Date(ms);
}

export function parseActivityRange(
  oldest: string | null,
  newest: string | null,
  now = new Date(),
): ActivityRange {
  const newestDate = newest ? parseTimestamp(newest) : now;
  if (!newestDate) {
    return { ok: false, error: "newest must be epoch milliseconds" };
  }
  const oldestDate = oldest
    ? parseTimestamp(oldest)
    : new Date(newestDate.getTime() - MAX_ACTIVITY_SPAN_DAYS * DAY_MS);
  if (!oldestDate) {
    return { ok: false, error: "oldest must be epoch milliseconds" };
  }
  const error = validateActivitySpan(oldestDate, newestDate);
  if (error) return { ok: false, error };
  return { ok: true, oldest: oldestDate, newest: newestDate };
}
