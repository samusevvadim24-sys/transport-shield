import { supabase } from "@/lib/supabase";
import type { DatabaseInspection } from "@/types/database.types";
import { minskPeriod } from "@/lib/minsk-time";

type Examiner = { login: string; surname: string };
export type DriverHistoryEntry = DatabaseInspection & {
  medical_examiner_name: string | null;
  mechanic_examiner_name: string | null;
  medical_examiner: Examiner | null;
  mechanic_examiner: Examiner | null;
};

export async function fetchDriverInspectionHistory(
  driverId: number,
  startDate: string,
  endDate: string
): Promise<{ data: DriverHistoryEntry[]; error: Error | null }> {
  try {
    const { startIso, endIso } = minskPeriod(startDate, endDate);
    if (!startIso || !endIso || startIso >= endIso) throw new Error("Некорректный период");
    const rows: DriverHistoryEntry[] = [];
    const size = 500;
    for (;;) {
      const { data, error } = await supabase
        .from("inspections")
        .select(`*, medical_examiner:users!inspections_medical_examiner_id_fkey(login,surname),
          mechanic_examiner:users!inspections_mechanic_examiner_id_fkey(login,surname)`)
        .eq("driver_id", driverId)
        .gte("requested_at", startIso)
        .lt("requested_at", endIso)
        .order("requested_at", { ascending: false })
        .order("id", { ascending: false })
        .range(rows.length, rows.length + size - 1)
        .overrideTypes<DriverHistoryEntry[], { merge: false }>();
      if (error) return { data: [], error };
      rows.push(...data);
      if (data.length < size) return { data: rows, error: null };
    }
  } catch (error) {
    return {
      data: [],
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}
