import type { CustomerInspectionCharge } from "@/services/customer-balance-history.service";
import { formatMinskDateTime } from "./minsk-time";

export const topUpError = "Укажите сумму от 0,01 до 9 999 999 999,99 BYN с точностью до копейки.";

export function parseTopUp(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return amount >= 0.01 && amount < 10_000_000_000 ? amount : null;
}

export function balanceChange(items: readonly { amount: number }[]) {
  return items.reduce((total, { amount }) => total + Math.round(amount * 100), 0) / 100;
}

export function signedAmount(amount: number) {
  return `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${Math.abs(amount).toFixed(2)} BYN`;
}

export function operationTitle(item: CustomerInspectionCharge) {
  const operation = item.amount > 0 ? "Возврат" : "Списание";
  const description = item.description?.toLowerCase() ?? "";
  const component = item.billed_component ?? (/тех|механ/.test(description) ? "mechanic" : /мед/.test(description) ? "medical" : null);
  const service = component === "medical" ? "медосмотр" : component === "mechanic" ? "техосмотр" : "осмотр";
  return `${operation} за ${service}`;
}

export function inspectionBalanceRows(items: CustomerInspectionCharge[]) {
  return items.map((item) => ({
    Дата: formatMinskDateTime(item.created_at),
    Операция: operationTitle(item),
    Водитель: item.driver_name || "",
    "Марка автомобиля": item.car_brand || "",
    "Номер автомобиля": item.car_number || "",
    "Осмотр №": item.inspection_id ?? "",
    "Изменение, BYN": Number(item.amount),
    "Баланс после, BYN": item.balance_after == null ? "" : Number(item.balance_after),
    Описание: item.description || "",
    "Пункт осмотра": item.billed_point_name || "Не зафиксирован",
    "ID пункта": item.billed_point_id ?? "",
    "Операция №": item.id,
    "Возврат списания №": item.reverses_transaction_id ?? "",
  }));
}

// Keep SheetJS lazy: the caller only imports it on demand when exporting.
export function inspectionBalanceWorkbook(XLSX: typeof import("xlsx"), items: CustomerInspectionCharge[]) {
  const worksheet = XLSX.utils.json_to_sheet(inspectionBalanceRows(items));
  XLSX.utils.sheet_add_aoa(worksheet, [["Итого", "", "", "", "", "", balanceChange(items)]], { origin: -1 });
  worksheet["!cols"] = [20, 26, 30, 22, 22, 12, 20, 22, 55, 26, 14, 16, 22].map((wch) => ({ wch }));
  for (let row = 2; row <= items.length + 2; row++) {
    worksheet[`G${row}`].z = "+0.00;-0.00;0.00";
    if (worksheet[`H${row}`]?.t === "n") worksheet[`H${row}`].z = "0.00";
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Списания и возвраты");
  return workbook;
}
