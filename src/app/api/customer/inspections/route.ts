import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";

const PAGE_SIZE = 500;

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    const forbidden = () => NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    if (session?.role !== "customer") return forbidden();
    const id = Number(request.nextUrl.searchParams.get("customerId"));
    if (!Number.isSafeInteger(id) || id <= 0) return forbidden();
    const db = getServerSupabase();
    const { data: customer, error } = await db.from("customers").select("user_id,number").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!customer || (customer.user_id == null ? customer.number !== session.login : customer.user_id !== session.id)) {
      return forbidden();
    }

    // Scope by the original customer, even when that customer has no active drivers left.
    const inspections = [];
    for (;;) {
      const result = await db.from("inspection_journal")
        .select("id,driver_record_id,driver_name,driver_code,car_brand,car_number,overall_status,medical_status,mechanic_status,requested_at")
        .eq("customer_id", id)
        .order("requested_at", { ascending: false })
        .order("id", { ascending: false })
        .range(inspections.length, inspections.length + PAGE_SIZE - 1);
      if (result.error) throw result.error;
      inspections.push(...result.data);
      if (result.data.length < PAGE_SIZE) break;
    }
    return NextResponse.json(inspections, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Ошибка загрузки осмотров заказчика:", error);
    return NextResponse.json({ error: "Не удалось загрузить осмотры" }, { status: 500 });
  }
}
