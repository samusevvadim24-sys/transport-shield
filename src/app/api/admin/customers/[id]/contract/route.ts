import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { rpcErrorResponse } from "@/lib/api-errors";
import { getServerSupabase } from "@/lib/server-supabase";
import { contractPointsError, validContractPoints } from "@/lib/contract";
import { formatCalendarDate } from "@/lib/minsk-time";

type Context = { params: Promise<{ id: string }> };

async function contract(request: NextRequest, { params }: Context, confirm: boolean) {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: "Некорректный ID заказчика" }, { status: 400 });

  const args = { p_admin_id: session.id, p_customer_id: id };
  if (confirm) {
    const body = await request.json().catch(() => null);
    if (body?.confirmed !== true || typeof body.number !== "string" || !body.number.trim() ||
        typeof body.date !== "string" || !formatCalendarDate(body.date)) {
      return NextResponse.json({ error: "Подтвердите номер, дату и условия договора" }, { status: 400 });
    }
    if (!validContractPoints(body.points)) return NextResponse.json({ error: contractPointsError }, { status: 400 });
    Object.assign(args, { p_number: body.number.trim(), p_date: body.date, p_points: body.points });
  }
  const { data, error } = await getServerSupabase().rpc(confirm ? "confirm_contract_tariffs" : "get_customer_contract", args);
  if (error) {
    const message = confirm ? "Не удалось сохранить тарифы договора" : "Не удалось загрузить договор";
    return rpcErrorResponse(error, message) ?? NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

export function GET(request: NextRequest, context: Context) {
  return contract(request, context, false);
}

export function POST(request: NextRequest, context: Context) {
  return contract(request, context, true);
}
