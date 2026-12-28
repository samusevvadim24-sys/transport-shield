import { EXPORT_PAGE_SIZE, type JournalEntry, type JournalStage } from "@/lib/inspection-journal";
import type { Inspection } from "@/types/database.types";

type JournalFilters = { startDateFilter: string; endDateFilter: string; search: string };

async function readJournal<T>(filters: JournalFilters, options: Record<string, string>): Promise<T> {
  const params = new URLSearchParams(options);
  if (filters.startDateFilter) params.set("start", filters.startDateFilter);
  if (filters.endDateFilter) params.set("end", filters.endDateFilter);
  if (filters.search.trim()) params.set("search", filters.search.trim());
  const response = await fetch(`/api/admin/inspections?${params}`, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Не удалось загрузить журнал осмотров");
  return response.json();
}

export async function fetchInspectionsData({
  currentPage, statusFilter, ...filters
}: JournalFilters & { currentPage: number; statusFilter: string }) {
  return readJournal<{ inspections: Inspection[]; totalCount: number; counts: Record<string, number> }>(
    filters, { page: String(currentPage), status: statusFilter },
  );
}

export async function fetchJournalExport(
  stage: JournalStage,
  filters: JournalFilters,
  onProgress: (progress: { current: number; total: number }) => void,
): Promise<JournalEntry[]> {
  const entries: JournalEntry[] = [];
  for (let page = 1; ; page++) {
    const result = await readJournal<{ entries: JournalEntry[]; totalCount: number }>(filters, { stage, page: String(page) });
    entries.push(...result.entries);
    onProgress({ current: page, total: Math.ceil(result.totalCount / EXPORT_PAGE_SIZE) });
    if (entries.length >= result.totalCount) return entries;
    if (result.entries.length < EXPORT_PAGE_SIZE) throw new Error("Получена неполная страница журнала");
  }
}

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
