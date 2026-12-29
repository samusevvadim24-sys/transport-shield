import { supabase } from "@/lib/supabase";
import { examinerName } from "@/lib/inspection-format";
import type { InspectionScope, UserSession } from "@/types/database.types";

export interface DriverData {
  id: number;
  driver_id: string;
  name: string;
  car_brand: string;
  car_number: string;
  license_number: string;
  license_expiry: string;
  medical_expiry: string;
  tech_inspection_expiry: string;
  insurance_expiry: string;
  inspection_scope: InspectionScope;
  customerName: string;
}

export interface DriverCheck {
  id: number;
  created_at: string;
  requested_at: string;
  completed_at?: string | null;
  inspection_scope: InspectionScope;
  overall_status: string;
  medical_status: string;
  mechanic_status: string;
  medical_date?: string | null;
  mechanic_date?: string | null;
  medical_examiner_name?: string | null;
  mechanic_examiner_name?: string | null;
  summon?: boolean;
  summon_acknowledged?: boolean;
  inspection_points?: { name: string; address: string | null } | null;
}

type Examiner = { login: string; surname: string } | null;
type DriverHistoryRow = DriverCheck & { medical_examiner: Examiner; mechanic_examiner: Examiner };

async function action(driverDbId: number, inspectionId?: number) {
  const acknowledge = inspectionId != null;
  const response = await fetch("/api/driver/inspections/actions", {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: acknowledge ? "acknowledge" : "create", driverDbId, inspectionId }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error || (acknowledge ? "Не удалось подтвердить вызов" : "Не удалось создать заявку"));
  }
  return body;
}

export const DriverDashboardService = {
  async getDriver(user: UserSession): Promise<DriverData | null> {
    const profile = () => supabase.from("drivers").select(`id,driver_id,name,car_brand,car_number,license_number,
      license_expiry,medical_expiry,tech_inspection_expiry,insurance_expiry,inspection_scope,customers(name)`);
    let result = await profile().eq("user_id", user.id).maybeSingle();
    if (!result.error && !result.data) {
      result = await profile().is("user_id", null).eq("driver_id", user.login).maybeSingle();
    }
    if (result.error) throw result.error;
    if (!result.data) return null;
    const { customers, ...driver } = result.data;
    const customer = Array.isArray(customers) ? customers[0] : customers;
    return { ...driver, customerName: customer?.name || "Не указана", inspection_scope: driver.inspection_scope || "both" };
  },

  async getChecks(driverId: number, signal: AbortSignal): Promise<DriverCheck[]> {
    const checks: DriverCheck[] = [];
    const size = 500;
    for (;;) {
      const { data, error } = await supabase.from("inspections")
        .select(`id,requested_at,created_at,completed_at,overall_status,inspection_scope,medical_status,mechanic_status,
          medical_date,mechanic_date,medical_examiner_name,mechanic_examiner_name,summon,summon_acknowledged,
          inspection_points(name,address),medical_examiner:users!inspections_medical_examiner_id_fkey(login,surname),
          mechanic_examiner:users!inspections_mechanic_examiner_id_fkey(login,surname)`)
        .eq("driver_id", driverId).order("requested_at", { ascending: false }).order("id", { ascending: false })
        .range(checks.length, checks.length + size - 1).abortSignal(signal)
        .overrideTypes<DriverHistoryRow[], { merge: false }>();
      if (error) throw error;
      for (const { medical_examiner, mechanic_examiner, ...row } of data) {
        checks.push({
          ...row,
          medical_examiner_name: examinerName(row.medical_examiner_name, medical_examiner, "") || null,
          mechanic_examiner_name: examinerName(row.mechanic_examiner_name, mechanic_examiner, "") || null,
        });
      }
      if (data.length < size) return checks;
    }
  },

  subscribeToChecks(driverId: number, refresh: () => void) {
    let active = true;
    let fallback: number | undefined;
    // Subscribe before the first read. Still show the current data if the socket is slow or offline.
    const visibleRefresh = () => { if (active && !document.hidden) refresh(); };
    const initialRead = window.setTimeout(visibleRefresh, 250);
    const channel = supabase.channel(`driver-inspections-${driverId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inspections", filter: `driver_id=eq.${driverId}` }, visibleRefresh)
      .subscribe((status) => {
        if (!active) return;
        window.clearTimeout(initialRead);
        if (status === "SUBSCRIBED") {
          visibleRefresh();
          window.clearInterval(fallback);
          fallback = undefined;
        } else if (fallback == null) {
          visibleRefresh();
          fallback = window.setInterval(visibleRefresh, 30_000);
        }
      });
    document.addEventListener("visibilitychange", visibleRefresh);
    window.addEventListener("online", visibleRefresh);
    return () => {
      active = false;
      window.clearTimeout(initialRead);
      document.removeEventListener("visibilitychange", visibleRefresh);
      window.removeEventListener("online", visibleRefresh);
      window.clearInterval(fallback);
      void supabase.removeChannel(channel);
    };
  },

  async acknowledgeSummon(driverDbId: number, inspectionId: number) {
    await action(driverDbId, inspectionId);
  },

  async createInspection(driverDbId: number): Promise<DriverCheck> {
    const { inspection } = await action(driverDbId);
    if (!inspection?.id || !inspection.requested_at) throw new Error("Не удалось загрузить созданную заявку");
    return inspection;
  },
};
