import { supabase } from "@/lib/supabase";
import type { InspectionScope, UserSession } from "@/types/database.types";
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
  inspection_scope: InspectionScope;
  overall_status: string;
  medical_status: string;
  mechanic_status: string;
  requested_at: string;
}

const PAGE_SIZE = 500;

export const CustomerDashboardService = {
  async getCustomer(user: UserSession) {
    const profile = () => supabase.from("customers").select("id,name,type");
    let result = await profile().eq("user_id", user.id).maybeSingle();
    if (!result.error && !result.data && user.login) {
      result = await profile().is("user_id", null).eq("number", user.login).maybeSingle();
    }
    if (result.error || !result.data) throw result.error ?? new Error("Не найдена запись заказчика");
    const { id, name, type } = result.data;
    return { id: Number(id), name: [type?.trim(), name?.trim()].filter(Boolean).join(" ") || "Заказчик" };
  },

  async getDrivers(customerId: number, signal: AbortSignal): Promise<CustomerDriver[]> {
    const drivers: CustomerDriver[] = [];
    for (;;) {
      const { data, error } = await supabase.from("drivers").select("id,driver_id,name,car_brand,car_number")
        .eq("customer_id", customerId).order("id").range(drivers.length, drivers.length + PAGE_SIZE - 1).abortSignal(signal);
      if (error) throw error;
      drivers.push(...data.map((d) => ({
        id: d.id, driver_id: d.driver_id ?? "", name: d.name ?? "", car_brand: d.car_brand ?? "", car_number: d.car_number ?? "",
      })));
      if (data.length < PAGE_SIZE) return drivers;
    }
  },

  async getInspections(customerId: number, month: string, signal?: AbortSignal): Promise<CustomerInspection[]> {
    const params = new URLSearchParams({ customerId: String(customerId), month });
    const response = await fetch(`/api/customer/inspections?${params}`, {
      credentials: "include", cache: "no-store", signal,
    });
    if (!response.ok) throw new Error("Не удалось загрузить осмотры заказчика");
    type Row = Omit<CustomerInspection, "driver_id"> & { driver_record_id: number | null };
    const rows: Row[] = await response.json();
    // An old charge may lack an internal driver ID. Keep such records separate.
    return rows.map(({ driver_record_id, ...row }) => ({ ...row, driver_id: driver_record_id ?? -row.id }));
  },

  getBalanceTransactions: fetchCustomerInspectionCharges,
};
