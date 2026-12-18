import type { Inspection } from "@/types/database.types";
import type { InspectionResultPayload } from "@/services/customer-tab.service";

export interface EmployeeJournalCounts {
  "Все": number;
  "Допущен": number;
  "Ожидание": number;
  "Не допущен": number;
  "Явиться": number;
  "Аннулирован": number;
}

export interface EmployeeJournalResponse {
  inspections: Inspection[];
  totalCount: number;
  counts: EmployeeJournalCounts;
  pageSize: number;
}

export interface EmployeeJournalParams {
  currentPage: number;
  statusFilter: string;
  startDateFilter: string;
  endDateFilter: string;
  search: string;
}

export async function fetchEmployeeInspections(params: EmployeeJournalParams): Promise<EmployeeJournalResponse> {
  const query = new URLSearchParams();
  query.set("page", String(params.currentPage));
  if (params.statusFilter) query.set("status", params.statusFilter);
  if (params.startDateFilter) query.set("start", params.startDateFilter);
  if (params.endDateFilter) query.set("end", params.endDateFilter);
  if (params.search.trim()) query.set("search", params.search.trim());

  const response = await fetch(`/api/employee/inspections?${query.toString()}`, {
    credentials: "include",
    cache: "no-store",
  });
  let body: Partial<EmployeeJournalResponse> & { error?: string } = {};
  try {
    body = await response.json();
  } catch {}
  if (!response.ok) {
    throw new Error(body.error || "Не удалось загрузить журнал осмотров");
  }
  return {
    inspections: Array.isArray(body.inspections) ? body.inspections : [],
    totalCount: Number(body.totalCount ?? 0),
    counts: {
      "Все": Number(body.counts?.["Все"] ?? 0),
      "Допущен": Number(body.counts?.["Допущен"] ?? 0),
      "Ожидание": Number(body.counts?.["Ожидание"] ?? 0),
      "Не допущен": Number(body.counts?.["Не допущен"] ?? 0),
      "Явиться": Number(body.counts?.["Явиться"] ?? 0),
      "Аннулирован": Number(body.counts?.["Аннулирован"] ?? 0),
    },
    pageSize: Number(body.pageSize ?? 30),
  };
}

export async function completeInspectionStage(
  docId: string,
  version: number,
  payload: InspectionResultPayload,
) {
  try {
    const response = await fetch("/api/employee/inspections/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: docId, version, ...payload }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error || "Не удалось завершить этап осмотра") as Error & {
        code?: string;
        status?: number;
      };
      error.code = typeof body?.code === "string" ? body.code : "";
      error.status = response.status;
      return { data: null, error, code: error.code };
    }
    return { data: body?.data ?? null, error: null, code: "" };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error("Ошибка сети"),
      code: "",
    };
  }
}
