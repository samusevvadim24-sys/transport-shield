import { formatCalendarDate } from "./minsk-time";

export const driverDocuments = [
  ["license_expiry", "В/У (дата окончания)"],
  ["medical_expiry", "Мед. справка (окончание)"],
  ["tech_inspection_expiry", "Техосмотр (окончание)"],
  ["insurance_expiry", "Страховка А6 (окончание)"],
] as const;

type Field = typeof driverDocuments[number][0];

// Empty optional fields are allowed. A partially typed or impossible date
// must never be interpreted by PostgreSQL according to its DateStyle setting.
export function driverDocumentDates(source: Partial<Record<Field, unknown>>) {
  const dates = {} as Record<Field, string | null>;
  for (const [field, label] of driverDocuments) {
    const value = source[field];
    const iso = typeof value === "string"
      ? value.trim().replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, "$3-$2-$1")
      : "";
    if ((value != null && typeof value !== "string") || (iso && !formatCalendarDate(iso))) {
      return { error: `Введите корректную дату в поле «${label}» в формате ДД.ММ.ГГГГ.` };
    }
    dates[field] = iso || null;
  }
  return { dates };
}
