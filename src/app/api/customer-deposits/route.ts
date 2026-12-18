import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  const customerId = Number(request.nextUrl.searchParams.get("customerId"));
  if (!Number.isSafeInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: "Некорректный заказчик" }, { status: 400 });
  }
  const forbidden = () => NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  if (!session || !["admin", "customer", "medic", "mechanic"].includes(session.role)) return forbidden();
  const db = getServerSupabase();
  if (session.role === "customer") {
    const { data } = await db.from("customers").select("user_id,number").eq("id", customerId).maybeSingle();
    if (!data || (data.user_id == null ? data.number !== session.login : data.user_id !== session.id)) return forbidden();
  }
  const { data, error } = await db
    .from("customer_balance_transactions")
    .select("id, customer_id, amount, type, description, inspection_id, balance_after, created_at")
    .eq("customer_id", customerId)
    .eq("type", "deposit")
    .gt("amount", 0)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) return NextResponse.json({ error: "Не удалось загрузить пополнения" }, { status: 500 });
  return NextResponse.json(data ?? [], { headers: { "Cache-Control": "private, no-store" } });
}
