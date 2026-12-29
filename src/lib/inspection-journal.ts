import type { Inspection } from "@/types/database.types";
import { minskPeriod } from "./minsk-time";
export { minskPeriod as journalPeriod, minskTimestamp as journalTimestamp, minskToday as journalToday } from "./minsk-time";

export type JournalStage = "medical" | "mechanic";
export type JournalEntry = Inspection & { performedAt: string | null };
export const PAGE_SIZE = 30;
export const EXPORT_PAGE_SIZE = 250;

export const journalLabels = [
  ["Все", "Всего"],
  ["Допущен", "Допущены"],
  ["Ожидание", "Ожидают"],
  ["Явиться", "Явиться"],
  ["Не допущен", "Не допущены"],
  ["Просрочен", "Просрочены"],
  ["Аннулирован", "Аннулированы"],
] as const;

export type JournalPage = {
  inspections: Inspection[];
  totalCount: number;
  counts: Partial<Record<typeof journalLabels[number][0], number>>;
  pageSize: number;
  refreshAfterMs: number | null;
};

type Period = ReturnType<typeof minskPeriod>;

interface JournalQuery {
  gte(column: string, value: string): this;
  lt(column: string, value: string): this;
}

export function filterPeriod<T extends JournalQuery>(query: T, column: string, { startIso, endIso }: Period): T {
  if (startIso) query = query.gte(column, startIso);
  if (endIso) query = query.lt(column, endIso);
  return query;
}
