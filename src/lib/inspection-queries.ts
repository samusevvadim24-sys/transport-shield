import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInspectionItem } from "./inspection-format";
import { EXPORT_PAGE_SIZE, PAGE_SIZE, filterPeriod, journalFilter, journalPeriod, type JournalStage } from "./inspection-journal";

type Scope = { role: "admin" } | { role: "employee"; pointId: number };

// As before, employees see their own point and requests with no completed stage yet.
const sharedActive = 'and(completed_at.is.null,overall_status.in.("Ожидание","Явиться"),medical_status.in.("Ожидание","Явиться","Не требуется"),mechanic_status.in.("Ожидание","Явиться","Не требуется"))';

function journalQuery(db: SupabaseClient, scope: Scope, params: URLSearchParams, head = false) {
  const query = db.from("inspection_journal").select(head ? "id" : "*", { count: "exact", head });
  if (scope.role === "employee") query.or(`inspection_point_id.eq.${scope.pointId},${sharedActive}`);
  const search = params.get("search")?.trim();
  if (search) query.ilike("search_text", `%${search}%`);
  return query;
}

function pageNumber(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export async function readInspectionJournal(db: SupabaseClient, scope: Scope, params: URLSearchParams) {
  const page = pageNumber(params);
  const period = journalPeriod(params.get("start"), params.get("end"));
  const counts = { Все: 0, Допущен: 0, Ожидание: 0, "Не допущен": 0, Явиться: 0, Аннулирован: 0 };
  const statuses = Object.keys(counts) as (keyof typeof counts)[];
  const requested = params.get("status")?.trim() ?? "Все";
  const status = Object.hasOwn(counts, requested) || requested === "Просрочен" ? requested : "Все";
  const list = journalFilter(journalQuery(db, scope, params), status, period)
    .order("completed_at", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const [result] = await Promise.all([
    list,
    ...statuses.map(async (key) => {
      if (key === status) return;
      const { count, error } = await journalFilter(journalQuery(db, scope, params, true), key, period);
      if (error) throw error;
      counts[key] = count ?? 0;
    }),
  ]);
  if (result.error) throw result.error;
  const totalCount = result.count ?? 0;
  if (status !== "Просрочен") counts[status as keyof typeof counts] = totalCount;
  return { inspections: (result.data ?? []).map(formatInspectionItem), totalCount, counts, pageSize: PAGE_SIZE };
}

export async function readJournalExport(db: SupabaseClient, stage: JournalStage, params: URLSearchParams) {
  const page = pageNumber(params);
  const dateColumn = `${stage}_date` as const;
  const period = journalPeriod(params.get("start"), params.get("end"));
  const query = journalQuery(db, { role: "admin" }, params).in(`${stage}_status`, ["Допущен", "Не допущен"]);
  const { data, error, count } = await filterPeriod(query, dateColumn, period)
    .order(dateColumn, { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .range((page - 1) * EXPORT_PAGE_SIZE, page * EXPORT_PAGE_SIZE - 1);
  if (error) throw error;
  const entries = (data ?? []).map((row) => ({ ...formatInspectionItem(row), performedAt: row[dateColumn] ?? null }));
  return { entries, totalCount: count ?? entries.length };
}
