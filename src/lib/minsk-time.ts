// Business dates are Minsk calendar days (UTC+03:00). A calendar Date is only
// a carrier for a year/month/day in a date picker, never an absolute instant.
const MINSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export function minskDay(value: string | Date = new Date(), offsetDays = 0): string {
  const ms = typeof value === "string" ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + MINSK_OFFSET_MS + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

export function minskToday(now = new Date()) {
  const [year, month, day] = minskDay(now).split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function minskTimestamp(value?: string | null, withYear = true) {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms + MINSK_OFFSET_MS).toISOString();
  const [year, month, day] = iso.slice(0, 10).split("-");
  return { date: withYear ? `${day}.${month}.${year}` : `${day}.${month}`, time: iso.slice(11, 16), year };
}

export function formatMinskDateTime(value?: string | null) {
  const stamp = minskTimestamp(value);
  return stamp ? `${stamp.date}, ${stamp.time}` : "—";
}

function dayNumber(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return null;
  const midnight = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== value) return null;
  return midnight.getTime();
}

// PostgreSQL DATE has no time zone. Keep the saved day even west of UTC.
export function formatCalendarDate(value?: string | null) {
  return value && dayNumber(value) !== null ? value.split("-").reverse().join(".") : "";
}

export function daysUntil(value?: string | null, today = minskDay()) {
  const expiry = dayNumber(value?.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, "$3-$2-$1"));
  const start = dayNumber(today);
  return expiry == null || start == null ? null : (expiry - start) / DAY_MS;
}

export function minskPeriod(start: string | null, end: string | null) {
  const a = dayNumber(start);
  const b = dayNumber(end);
  return {
    startIso: a == null ? null : new Date(a - MINSK_OFFSET_MS).toISOString(),
    endIso: b == null ? null : new Date(b + DAY_MS - MINSK_OFFSET_MS).toISOString(),
  };
}

export function minskMonth(month: string) {
  const start = dayNumber(`${month}-01`);
  if (start == null) return null;
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return {
    startIso: new Date(start - MINSK_OFFSET_MS).toISOString(),
    endIso: new Date(next.getTime() - MINSK_OFFSET_MS).toISOString(),
  };
}
