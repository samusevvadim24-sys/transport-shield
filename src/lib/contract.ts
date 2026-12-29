import type { DatabaseCustomer, InspectionPoint } from "@/types/database.types";
import { validPrices } from "./inspection-prices";

export interface ContractData {
  customer: Pick<DatabaseCustomer, "id" | "name" | "type" | "address" | "unp" | "bank_account" | "bank_name" |
    "phone" | "director_name" | "contract_number" | "contract_date">;
  organization: Record<"name" | "address" | "bankAccount" | "unp" | "phone" | "email" | "director", string | null>;
  tariffs: InspectionPoint[];
  options: InspectionPoint[];
}

export function validContractPoints(points: unknown): points is InspectionPoint[] {
  return Array.isArray(points) && points.length > 0 && points.every((point) =>
    Number.isSafeInteger(point?.id) && point.id > 0 &&
    typeof point.name === "string" && point.name.trim() &&
    typeof point.address === "string" && point.address.trim() &&
    validPrices(point.medical_exam_price, point.mechanic_exam_price),
  ) && new Set(points.map((point) => point.id)).size === points.length;
}

export const contractPointsError = "Укажите уникальные номера пунктов, названия, адреса и оба положительных тарифа с точностью до копейки.";
