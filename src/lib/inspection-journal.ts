import type { Inspection } from "@/types/database.types";

export type JournalStage = "medical" | "mechanic";
export type JournalEntry = Inspection & { performedAt: string | null };
export const PAGE_SIZE = 30;
export const EXPORT_PAGE_SIZE = 250;

// Both the browser and the employee API use the inspection points' calendar (Minsk, UTC+3).
const MINSK_OFFSET_MS = 3 * 60 * 60 * 1000;

export function journalToday(now = new Date()) {
  const local = new Date(now.getTime() + MINSK_OFFSET_MS);
  return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
}

export function journalTimestamp(value: string | null, withYear = true) {
  if (!value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms + MINSK_OFFSET_MS).toISOString();
  const [year, month, day] = iso.slice(0, 10).split("-");
  return { date: withYear ? `${day}.${month}.${year}` : `${day}.${month}`, time: iso.slice(11, 16), year };
}

function dateBoundary(value: string | null, endExclusive: boolean) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const midnight = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== value) return null;
  if (endExclusive) midnight.setUTCDate(midnight.getUTCDate() + 1);
  return new Date(midnight.getTime() - MINSK_OFFSET_MS).toISOString();
}

export function journalPeriod(start: string | null, end: string | null) {
  return { startIso: dateBoundary(start, false), endIso: dateBoundary(end, true) };
}

type Period = ReturnType<typeof journalPeriod>;

interface JournalQuery {
  eq(column: string, value: string): this;
  gte(column: string, value: string): this;
  lt(column: string, value: string): this;
  or(filters: string): this;
}

export function filterPeriod<T extends JournalQuery>(query: T, column: string, { startIso, endIso }: Period): T {
  if (startIso) query = query.gte(column, startIso);
  if (endIso) query = query.lt(column, endIso);
  return query;
}

// Use the same date rules for rows and counters in both journals. A summons is still an open request.
export function journalFilter<T extends JournalQuery>(query: T, status: string, period: Period): T {
  if (status !== "Все") {
    query = query.eq("overall_status", status);
    if (status === "Ожидание" || status === "Явиться") return filterPeriod(query, "requested_at", period);
    if (status === "Аннулирован") return filterPeriod(query, "annulled_at", period);
    if (status === "Допущен" || status === "Не допущен") return filterPeriod(query, "completed_at", period);
    return query;
  }

  const { startIso, endIso } = period;
  if (!startIso && !endIso) return query;
  function within(column: string, condition?: string) {
    const terms = condition ? [condition] : [];
    if (startIso) terms.push(`${column}.gte."${startIso}"`);
    if (endIso) terms.push(`${column}.lt."${endIso}"`);
    return terms.length === 1 ? terms[0] : `and(${terms.join(",")})`;
  }
  return query.or([
    within("completed_at"),
    within("requested_at", 'overall_status.in.("Ожидание","Явиться")'),
    within("annulled_at", "overall_status.eq.Аннулирован"),
  ].join(","));
}
