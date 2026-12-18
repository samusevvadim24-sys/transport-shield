/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Inspection } from "@/types/database.types";

export const INSPECTION_BASE_SELECT = `*, drivers!inspections_driver_id_fkey (id,driver_id,name,license_number,license_expiry,medical_expiry,tech_inspection_expiry,car_brand,car_number,inspection_scope,is_blacklisted,inspection_point_id,customers(name)), medical_examiner:users!inspections_medical_examiner_id_fkey(id,login,surname), mechanic_examiner:users!inspections_mechanic_examiner_id_fkey(id,login,surname)`;

const names = (v: any) => {
  const s = String(v ?? "").trim();
  return s && !/^\d+$/.test(s) ? s : "";
};

const examinerName = (stored: any, user: any, fallback: string) => {
  const storedName = names(stored);
  const login = names(user?.login);
  if (storedName && (!login || storedName.toLowerCase() !== login.toLowerCase())) {
    return storedName;
  }
  return names(user?.surname) || storedName || login || fallback;
};

export const formatInspectionItem = (item: any): Inspection => {
  const fmt = (v: any, year = false) =>
    v
      ? new Date(v).toLocaleDateString("ru-RU", year ? { day: "2-digit", month: "2-digit", year: "numeric" } : { day: "2-digit", month: "2-digit" }) +
        ", " +
        new Date(v).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
      : "—";
  const medDone = !!item.medical_date && ["Допущен", "Не допущен"].includes(item.medical_status);
  const mechDone = !!item.mechanic_date && ["Допущен", "Не допущен"].includes(item.mechanic_status);
  return {
    docId: String(item.id),
    id: item.drivers?.driver_id ? `${item.drivers.driver_id}_${item.id}` : item.id,
    driver: item.drivers?.name || "Не указан",
    customer: item.drivers?.customers?.name || "Не указан",
    date: fmt(item.requested_at || item.created_at, true),
    dateISO: item.requested_at || item.created_at,
    status: item.overall_status || "Ожидание",
    documents: {
      license: item.drivers?.license_number || "—",
      licenseExpires: item.drivers?.license_expiry || "—",
      medical: item.drivers?.medical_expiry || "—",
      inspection: item.drivers?.tech_inspection_expiry || "—",
    },
    car: { number: item.drivers?.car_number || "—", brand: item.drivers?.car_brand || "—" },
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
    isBlacklisted: item.drivers?.is_blacklisted === true,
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
