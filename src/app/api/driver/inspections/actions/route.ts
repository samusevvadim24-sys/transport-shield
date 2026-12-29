import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";

function positiveId(value: unknown) {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (session?.role !== "driver") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    const body = await request.json().catch(() => null);
    const action = body?.action;
    const driverId = positiveId(body?.driverDbId);
    if (!driverId) return NextResponse.json({ error: "Некорректный водитель" }, { status: 400 });
    if (action !== "create" && action !== "acknowledge") {
      return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
    }
    const inspectionId = action === "acknowledge" ? positiveId(body.inspectionId) : null;
    if (action === "acknowledge" && !inspectionId) {
      return NextResponse.json({ error: "Некорректный осмотр" }, { status: 400 });
    }

    const { data, error } = await getServerSupabase().rpc("driver_inspection_action", {
      p_actor_id: session.id, p_driver_id: driverId, p_action: action, p_inspection_id: inspectionId,
    });
    if (error) throw error;
    return NextResponse.json(data, { status: data.ok ? 200 : 409 });
  } catch (error) {
    const message = "Не удалось выполнить операцию";
    const response = rpcErrorResponse(error, message);
    if (response) return response;
    console.error("Ошибка операции водителя с осмотром:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
