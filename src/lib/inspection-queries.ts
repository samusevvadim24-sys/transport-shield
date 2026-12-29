import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInspectionItem } from "./inspection-format";
import { EXPORT_PAGE_SIZE, PAGE_SIZE, filterPeriod, journalLabels, journalPeriod, type JournalStage } from "./inspection-journal";

type Scope = { role: "admin"; actorId: number } | { role: "employee"; actorId: number; pointId: number };

const statuses = new Set<string>(journalLabels.map(([status]) => status));

function pageNumber(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(page * EXPORT_PAGE_SIZE) ? page : 1;
}

export async function readInspectionJournal(db: SupabaseClient, scope: Scope, params: URLSearchParams) {
  const page = pageNumber(params);
  const period = journalPeriod(params.get("start"), params.get("end"));
  const requested = params.get("status")?.trim() ?? "";
  const { data, error } = await db.rpc("get_inspection_journal_page", {
    p_actor_id: scope.actorId,
    p_point_id: scope.role === "employee" ? scope.pointId : null,
    p_status: statuses.has(requested) ? requested : "Все",
    p_search: params.get("search")?.trim() || null,
    p_start: period.startIso,
    p_end: period.endIso,
    p_offset: (page - 1) * PAGE_SIZE,
    p_limit: PAGE_SIZE,
  });
  if (error) throw error;
  return {
    inspections: data.inspections.map(formatInspectionItem), totalCount: data.totalCount,
    counts: data.counts, pageSize: PAGE_SIZE, refreshAfterMs: data.refreshAfterMs ?? null,
  };
}

export async function readJournalExport(db: SupabaseClient, stage: JournalStage, params: URLSearchParams) {
  const page = pageNumber(params);
  const dateColumn = `${stage}_date` as const;
  const period = journalPeriod(params.get("start"), params.get("end"));
  const query = db.from("inspection_journal").select("*", { count: "exact" }).in(`${stage}_status`, ["Допущен", "Не допущен"]);
  const search = params.get("search")?.trim();
  if (search) query.ilike("search_text", `%${search}%`);
  const { data, error, count } = await filterPeriod(query, dateColumn, period)
    .order(dateColumn, { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .range((page - 1) * EXPORT_PAGE_SIZE, page * EXPORT_PAGE_SIZE - 1);
  if (error) throw error;
  const entries = (data ?? []).map((row) => ({ ...formatInspectionItem(row), performedAt: row[dateColumn] ?? null }));
  return { entries, totalCount: count ?? entries.length };
}
