import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "./auth-session";
import { employeeContext } from "./employee-auth";
import { minskDay, minskMonth } from "./minsk-time";
import { getServerSupabase } from "./server-supabase";

const PAGE_SIZE = 500;

export async function customerOperations(request: NextRequest, kind: "inspections" | "deposits") {
  try {
    const session = await getSessionFromRequest(request);
    const forbidden = () => NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    if (!session || !["admin", "customer", "medic", "mechanic"].includes(session.role)) return forbidden();
    const params = request.nextUrl.searchParams;
    const customerId = Number(params.get("customerId"));
    if (!Number.isSafeInteger(customerId) || customerId <= 0) {
      return NextResponse.json({ error: "Некорректный заказчик" }, { status: 400 });
    }
    const month = params.get("month") ?? (session.role === "customer" ? minskDay().slice(0, 7) : null);
    const period = month === null ? null : minskMonth(month);
    if (month !== null && !period) return NextResponse.json({ error: "Некорректный месяц" }, { status: 400 });
    const employee = session.role === "medic" || session.role === "mechanic" ? await employeeContext(session) : null;
    if (employee?.error) return employee.error;
    const db = employee?.context.sb ?? getServerSupabase();
    if (session.role === "customer") {
      const { data, error } = await db.from("customers").select("user_id,number").eq("id", customerId).maybeSingle();
      if (error) throw error;
      if (!data || (data.user_id == null ? data.number !== session.login : data.user_id !== session.id)) return forbidden();
    }
    const rows: unknown[] = [];
    for (;;) {
      let query = kind === "inspections"
        ? db.rpc("get_customer_point_charges", {
            p_customer_id: customerId, p_start: period?.startIso ?? null, p_end: period?.endIso ?? null,
          })
        : db.from("customer_balance_transactions")
            .select("id,customer_id,amount,type,description,inspection_id,balance_after,created_at")
            .eq("customer_id", customerId).eq("type", "deposit").gt("amount", 0);
      if (kind === "deposits" && period) query = query.gte("created_at", period.startIso).lt("created_at", period.endIso);
      const { data, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(rows.length, rows.length + PAGE_SIZE - 1).abortSignal(request.signal);
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE_SIZE) break;
    }
    return NextResponse.json(rows, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Ошибка загрузки истории операций:", error);
    return NextResponse.json({ error: "Не удалось загрузить историю операций" }, { status: 500 });
  }
}
