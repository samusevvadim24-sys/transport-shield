import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Некорректный осмотр" }, { status: 400 });
  }
  const sb = getServerSupabase();
  const { data, error } = await sb
    .from("inspection_events")
    .select("id,action,reason,actor_name,old_values,new_values,details,created_at")
    .eq("inspection_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (error) {
    console.error("Не удалось загрузить историю осмотра:", error);
    return NextResponse.json({ error: "Не удалось загрузить историю осмотра" }, { status: 500 });
  }
  return NextResponse.json({ events: data ?? [] });
}
