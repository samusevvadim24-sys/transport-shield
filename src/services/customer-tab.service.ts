import { supabase } from "@/lib/supabase";
import { INSPECTION_BASE_SELECT, formatInspectionItem } from "@/lib/inspection-format";
import { filterPeriod, journalFilter, journalPeriod, type JournalEntry, type JournalStage } from "@/lib/inspection-journal";

export { formatInspectionItem };

export const PAGE_SIZE = 30;

type JournalFilters = { startDateFilter: string; endDateFilter: string; search: string };

function driverSearch(search: string) {
  const text = search.trim();
  return `name.ilike.%${text}%,car_number.ilike.%${text}%,driver_id.ilike.%${text}%,license_number.ilike.%${text}%`;
}

function inspectionQuery(search: string) {
  const query = supabase.from("inspections").select(INSPECTION_BASE_SELECT, { count: "exact" });
  return search.trim()
    ? query.not("drivers", "is", null).or(driverSearch(search), { referencedTable: "drivers" })
    : query;
}

export async function fetchInspectionsData({
  currentPage, statusFilter, startDateFilter, endDateFilter, search,
}: JournalFilters & { currentPage: number; statusFilter: string }) {
  const period = journalPeriod(startDateFilter, endDateFilter);
  const { data, error, count } = await journalFilter(inspectionQuery(search), statusFilter, period)
    .order("completed_at", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .range((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE - 1);
  if (error) throw error;
  return { formatted: (data ?? []).map(formatInspectionItem), totalCount: count ?? 0 };
}

export async function fetchStatusCounts({ startDateFilter, endDateFilter, search }: JournalFilters) {
  const period = journalPeriod(startDateFilter, endDateFilter);
  const counts = { Все: 0, Допущен: 0, Ожидание: 0, "Не допущен": 0, Явиться: 0, Аннулирован: 0 };
  let ids: (string | number)[] | null = null;
  if (search.trim()) {
    const { data, error } = await supabase.from("drivers").select("id").or(driverSearch(search));
    if (error || !data?.length) return counts;
    ids = data.map((row) => row.id);
  }
  const statuses = Object.keys(counts) as (keyof typeof counts)[];
  await Promise.all(statuses.map(async (status) => {
    const query = supabase.from("inspections").select("id", { count: "exact", head: true });
    if (ids) query.in("driver_id", ids);
    const { count } = await journalFilter(query, status, period);
    counts[status] = count ?? 0;
  }));
  return counts;
}

export async function fetchJournalExport(
  stage: JournalStage,
  { startDateFilter, endDateFilter, search }: JournalFilters,
  onProgress: (progress: { current: number; total: number }) => void,
): Promise<JournalEntry[]> {
  // Stages of a single inspection can be completed on different days.
  const dateColumn = `${stage}_date` as const;
  const period = journalPeriod(startDateFilter, endDateFilter);
  const entries: JournalEntry[] = [];
  let total = 0;
  do {
    const query = inspectionQuery(search).in(`${stage}_status`, ["Допущен", "Не допущен"]);
    const { data, error, count } = await filterPeriod(query, dateColumn, period)
      .order(dateColumn, { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .range(entries.length, entries.length + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) {
      entries.push({ ...formatInspectionItem(row), performedAt: row[dateColumn] ?? null });
    }
    total = count ?? entries.length;
    onProgress({ current: Math.ceil(entries.length / PAGE_SIZE), total: Math.ceil(total / PAGE_SIZE) });
  } while (entries.length < total);
  return entries;
}

export async function fetchSingleInspection(id:string|number){const{data,error}=await supabase.from("inspections").select(INSPECTION_BASE_SELECT).eq("id",id).maybeSingle();return error||!data?null:formatInspectionItem(data);}

async function action(id:string, actionName:string, extra:Record<string,unknown> = {}) {
  try {
    const response = await fetch("/api/admin/inspections/actions", { method:"POST", headers:{"Content-Type":"application/json"}, credentials:"include", body:JSON.stringify({id, action:actionName, ...extra}) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error || "Не удалось выполнить операцию") as Error & { code?: string; status?: number };
      error.code = typeof body?.code === "string" ? body.code : "";
      error.status = response.status;
      return { data:null, error, code:error.code };
    }
    return { data:body?.data ?? null, error:null, code:"" };
  } catch (error) { return { data:null, error:error instanceof Error ? error : new Error("Ошибка сети"), code:"" }; }
}

export type InspectionMedicalInput = { systolic: number; diastolic: number; alcohol: number; drug: boolean };
export type InspectionMechanicInput = { issues: string[] };
export type InspectionResultPayload = { medical?: InspectionMedicalInput | null; mechanic?: InspectionMechanicInput | null };

export async function completeInspection(docId:string, version:number, payload:InspectionResultPayload){return action(docId,"complete",{version, ...payload});}
export async function correctInspection(docId:string, version:number, reason:string, payload:InspectionResultPayload){return action(docId,"correct",{version, reason, ...payload});}
export async function annulInspection(docId:string, version:number, reason:string){return action(docId,"annul",{version, reason});}
export async function repeatInspection(docId:string){return action(docId,"repeat");}
export async function updateInspectionSummon(docId:string, version:number){return action(docId,"summon",{version});}
