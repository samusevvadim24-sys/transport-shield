import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireEmployee } from "@/lib/employee-auth";
import { requestDeadline } from "@/lib/inspection-deadline";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { sb, pointId } = auth.context;

    const id = Number(request.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Некорректный осмотр" }, { status: 400 });
    }

    const { data: inspection, error: inspectionError } = await sb
      .from("inspections")
      .select("id,inspection_point_id,requested_at,completed_at,overall_status,medical_status,mechanic_status,medical_date,mechanic_date")
      .eq("id", id)
      .maybeSingle();
    if (inspectionError) throw inspectionError;
    if (!inspection) {
      return NextResponse.json({ error: "Осмотр не найден" }, { status: 404 });
    }
    const activeStatuses = ["Ожидание", "Явиться", "Не требуется"];
    const deadline = requestDeadline(inspection);
    const sharedActive =
      deadline != null && Date.now() < deadline &&
      inspection.medical_date == null && inspection.mechanic_date == null &&
      activeStatuses.includes(String(inspection.medical_status)) &&
      activeStatuses.includes(String(inspection.mechanic_status));
    if (Number(inspection.inspection_point_id) !== pointId && !sharedActive) {
      return NextResponse.json({ error: "Осмотр назначен на другой пункт осмотра" }, { status: 403 });
    }

    const { data, error } = await sb
      .from("inspection_events")
      .select("id,action,reason,actor_name,old_values,new_values,details,created_at")
      .eq("inspection_id", id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100);
    if (error) throw error;
    return NextResponse.json({ events: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Не удалось загрузить историю осмотра для сотрудника:", error);
    return NextResponse.json({ error: "Не удалось загрузить историю осмотра" }, { status: 500 });
  }
}
