import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";
import { readInspectionJournal } from "@/lib/inspection-queries";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    const pointId = Number(session?.inspection_point_id);
    if (!session || !["medic", "mechanic"].includes(session.role) || !Number.isSafeInteger(pointId) || pointId <= 0) {
      return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    }
    // The RPC checks the employee's current assignment and active point in the same snapshot.
    const result = await readInspectionJournal(getServerSupabase(), {
      role: "employee", pointId, actorId: session.id,
    }, request.nextUrl.searchParams);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = rpcErrorResponse(error, "Не удалось загрузить журнал осмотров");
    if (response) return response;
    console.error("Ошибка загрузки журнала сотрудника:", error);
    return NextResponse.json({ error: "Не удалось загрузить журнал осмотров" }, { status: 500 });
  }
}
