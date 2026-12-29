import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { rpcErrorResponse } from "@/lib/api-errors";
import { getServerSupabase } from "@/lib/server-supabase";

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const customerId = Number(params.get("customerId"));
  const driverId = params.has("driverId") ? Number(params.get("driverId")) : null;
  if (!Number.isSafeInteger(customerId) || customerId <= 0 || (driverId !== null && (!Number.isSafeInteger(driverId) || driverId <= 0))) {
    return NextResponse.json({ error: "Некорректный заказчик или водитель" }, { status: 400 });
  }
  const { data, error } = await getServerSupabase().rpc("next_driver_number", {
    p_customer_id: customerId, p_driver_id: driverId,
  });
  if (error) {
    const message = "Не удалось определить номер водителя";
    return rpcErrorResponse(error, message) ?? NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ number: data }, { headers: { "Cache-Control": "private, no-store" } });
}
