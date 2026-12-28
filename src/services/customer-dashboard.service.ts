/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/lib/supabase";
import { fetchCustomerInspectionCharges } from "./customer-balance-history.service";

export interface CustomerDriver {
  id: number;
  archived?: boolean;
  driver_id: string;
  name: string;
  car_brand: string;
  car_number: string;
}

export interface CustomerInspection {
  id: number;
  driver_id: number;
  driver_code: string | null;
  driver_name: string | null;
  car_brand: string | null;
  car_number: string | null;
  overall_status: string;
  medical_status: string;
  mechanic_status: string;
  requested_at: string;
}

export interface CustomerBalanceTransaction {
  billed_point_name: string | null;
  id: number;
  customer_id: number;
  amount: number;
  type: string;
  description: string | null;
  inspection_id: number | null;
  balance_after: number | null;
  created_at: string;
  driver_id: number | null;
  driver_name: string | null;
  driver_car_brand: string | null;
  driver_car_number: string | null;
}

export const CustomerDashboardService = {
  async getDrivers(customerId: number): Promise<CustomerDriver[]> {
    const { data, error } = await supabase
      .from("drivers")
      .select("id,driver_id,name,car_brand,car_number")
      .eq("customer_id", customerId);
    if (error) throw error;

    return (data ?? []).map((d) => ({
      id: d.id,
      driver_id: d.driver_id || "",
      name: d.name || "",
      car_brand: d.car_brand || "",
      car_number: d.car_number || "",
    }));
  },

  async getInspections(customerId: number): Promise<CustomerInspection[]> {
    const response = await fetch(`/api/customer/inspections?customerId=${customerId}`, {
      credentials: "include", cache: "no-store",
    });
    if (!response.ok) throw new Error("Не удалось загрузить осмотры заказчика");
    type Row = Omit<CustomerInspection, "driver_id"> & { driver_record_id: number | null };
    const rows: Row[] = await response.json();
    // An old charge may lack an internal driver ID. Keep such records separate.
    return rows.map(({ driver_record_id, ...row }) => ({ ...row, driver_id: driver_record_id ?? -row.id }));
  },

  async getBalanceTransactions(customerId: number): Promise<CustomerBalanceTransaction[]> {
    if (!customerId) return [];

    const data = await fetchCustomerInspectionCharges(customerId);

    return (data || []).map((item: any) => ({
      id: item.id,
      customer_id: item.customer_id,
      amount: Number(item.amount || 0),
      billed_point_name: item.billed_point_name,
      type: item.type || "",
      description: item.description || null,
      inspection_id: item.inspection_id ?? null,
      balance_after: item.balance_after == null ? null : Number(item.balance_after),
      created_at: item.created_at,
      driver_id: item.driver_id ?? null,
      driver_name: item.driver_name || null,
      driver_car_brand: item.driver_car_brand ?? item.car_brand ?? null,
      driver_car_number: item.driver_car_number ?? item.car_number ?? null,
    }));
  },
};
