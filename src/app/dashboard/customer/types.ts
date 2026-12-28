import type { CustomerDriver, CustomerInspection } from "@/services/customer-dashboard.service";

export interface CheckData extends CustomerInspection {
  dateISO: string;
  time: string;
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
