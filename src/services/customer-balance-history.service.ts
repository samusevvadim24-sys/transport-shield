import { supabase } from "@/lib/supabase";
import { DatabaseCustomer, DatabaseCustomerBalanceTransaction } from "../types/database.types";

export type CustomerInspectionCharge = DatabaseCustomerBalanceTransaction & {
  billed_point_id: number | null;
  billed_point_name: string | null;
  billed_component: "medical" | "mechanic" | null;
  driver_name: string | null;
  car_brand: string | null;
  car_number: string | null;
};

export type CustomerDeposit = DatabaseCustomerBalanceTransaction;

export async function findCustomerForHistory(name: string, number?: string | null) {
  let query = supabase.from("customers").select("*").eq("name", name).limit(1);
  if (number) query = query.eq("number", number);

  const { data, error } = await query.maybeSingle();
  if (error) {
    console.error("Ошибка поиска заказчика для истории:", error);
    return { customer: null as DatabaseCustomer | null, error };
  }

  return { customer: (data as DatabaseCustomer | null) ?? null, error: null };
}

export async function fetchCustomerInspectionCharges(customerId: number) {
  const response = await fetch(`/api/inspection-charges?customerId=${customerId}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Не удалось загрузить списания");
  return body as CustomerInspectionCharge[];
}

export async function fetchCustomerDeposits(customerId: number) {
  const response = await fetch(`/api/customer-deposits?customerId=${customerId}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Не удалось загрузить пополнения");
  return body as CustomerDeposit[];
}
