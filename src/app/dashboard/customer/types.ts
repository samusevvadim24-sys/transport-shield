import type { CustomerDriver, CustomerInspection } from "@/services/customer-dashboard.service";
import { minskDay, minskTimestamp } from "@/lib/minsk-time";

export interface CheckData extends CustomerInspection {
  dateISO: string;
  time: string;
}

function normalizeStatus(value: string | null) {
  const status = value?.trim() ?? "";
  const key = status.toLowerCase().replace(/\s+/g, "");
  if (key === "допущен") return "Допущен";
  if (["недопущен", "отстранен", "отстранён"].includes(key)) return "Не допущен";
  if (key === "ожидание") return "Ожидание";
  if (key === "явиться") return "Явиться";
  return status;
}

export function checkData(row: CustomerInspection): CheckData {
  return {
    ...row,
    overall_status: normalizeStatus(row.overall_status),
    medical_status: normalizeStatus(row.medical_status),
    mechanic_status: normalizeStatus(row.mechanic_status),
    dateISO: minskDay(row.requested_at),
    time: minskTimestamp(row.requested_at)?.time ?? "—",
  };
}

export function checkStats(checks: CheckData[]) {
  const stats = { approved: 0, rejected: 0, pending: 0 };
  for (const { overall_status: status } of checks) {
    if (status === "Допущен") stats.approved++;
    else if (status === "Не допущен") stats.rejected++;
    else if (status === "Ожидание" || status === "Явиться") stats.pending++;
  }
  return stats;
}

// The journal is newest first. Archived drivers appear only on days they were inspected.
export function driversForDate(active: CustomerDriver[], checks: CheckData[]) {
  const roster = new Map(active.map((driver) => [driver.id, driver]));
  const seen = new Set<number>();
  for (const check of checks) {
    if (seen.has(check.driver_id)) continue;
    seen.add(check.driver_id);
    const driver = roster.get(check.driver_id);
    roster.set(check.driver_id, {
      id: check.driver_id,
      archived: !driver,
      name: check.driver_name || driver?.name || "Водитель удалён",
      driver_id: check.driver_code ?? "",
      car_brand: check.car_brand ?? "",
      car_number: check.car_number ?? "",
    });
  }
  return Array.from(roster.values());
}

export const tone = (s: string) =>
  s === "Допущен"
    ? "text-emerald-700 bg-emerald-50 border-emerald-200"
    : s === "Не допущен"
      ? "text-red-700 bg-red-50 border-red-200"
      : "text-amber-700 bg-amber-50 border-amber-200";

export const dot = (s: string) =>
  s === "Допущен"
    ? "bg-emerald-500"
    : s === "Не допущен"
      ? "bg-red-500"
      : "bg-amber-500";
