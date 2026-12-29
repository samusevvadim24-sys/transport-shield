/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Inspection } from "@/types/database.types";
import { journalTimestamp } from "./inspection-journal";

const names = (v: any) => {
  const s = String(v ?? "").trim();
  return s && !/^\d+$/.test(s) ? s : "";
};

export const examinerName = (stored: unknown, user: { login?: string; surname?: string } | null | undefined, fallback: string) => {
  const storedName = names(stored);
  const login = names(user?.login);
  if (storedName && (!login || storedName.toLowerCase() !== login.toLowerCase())) {
    return storedName;
  }
  return names(user?.surname) || storedName || login || fallback;
};

export const formatInspectionItem = (item: any): Inspection => {
  const fmt = (value: string | null, year = false) => {
    const stamp = journalTimestamp(value, year);
    return stamp ? `${stamp.date}, ${stamp.time}` : "—";
  };
  const medDone = !!item.medical_date && ["Допущен", "Не допущен"].includes(item.medical_status);
  const mechDone = !!item.mechanic_date && ["Допущен", "Не допущен"].includes(item.mechanic_status);
  return {
    docId: String(item.id),
    id: item.id,
    driverCode: item.driver_code ?? null,
    driverDeleted: item.driver_id === null,
    customerDeleted: item.customer_deleted === true,
    driver: item.driver_name || (item.driver_id === null ? "Водитель удалён" : "Не указан"),
    customer: item.customer_name || (item.customer_deleted ? "Заказчик удалён" : "Не указан"),
    date: fmt(item.requested_at || item.created_at, true),
    dateISO: item.requested_at || item.created_at,
    status: item.overall_status || "Ожидание",
    documents: {
      license: item.license_number || "—",
      licenseExpires: item.license_expiry || "—",
      medical: item.medical_expiry || "—",
      inspection: item.tech_inspection_expiry || "—",
    },
    car: { number: item.car_number || "—", brand: item.car_brand || "—" },
    medic: medDone ? examinerName(item.medical_examiner_name, item.medical_examiner, "Медик") : "—",
    medicTime: fmt(item.medical_date),
    medicStatus: item.medical_status || "Ожидание",
    alcohol: item.breathalyzer_value == null ? null : Number(item.breathalyzer_value),
    bloodPressureSystolic: item.blood_pressure_systolic == null ? null : Number(item.blood_pressure_systolic),
    bloodPressureDiastolic: item.blood_pressure_diastolic == null ? null : Number(item.blood_pressure_diastolic),
    drugIntoxication: typeof item.drug_intoxication === "boolean" ? item.drug_intoxication : null,
    mechanic: mechDone ? examinerName(item.mechanic_examiner_name, item.mechanic_examiner, "Механик") : "—",
    mechanicTime: fmt(item.mechanic_date),
    mechanicStatus: item.mechanic_status || "Ожидание",
    inspectionScope: item.inspection_scope || "both",
    isBlacklisted: item.is_blacklisted === true,
    mechanicReasons: item.mechanic_issues || [],
    medicalExaminerId: item.medical_examiner_id ?? null,
    mechanicExaminerId: item.mechanic_examiner_id ?? null,
    inspectionPointId: item.inspection_point_id ?? null,
    version: Number(item.version ?? 1),
    annulledAt: item.annulled_at ?? null,
    annulledReason: item.annulled_reason ?? null,
    annulledByName: item.annulled_by_name ?? null,
    repeatOfInspectionId: item.repeat_of_inspection_id ?? null,
  };
};
