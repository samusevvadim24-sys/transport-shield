import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";
import { readInspectionJournal, readJournalExport } from "@/lib/inspection-queries";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (session?.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

    const params = request.nextUrl.searchParams;
    const stage = params.get("stage");
    const db = getServerSupabase();
    const result = stage === "medical" || stage === "mechanic"
      ? await readJournalExport(db, stage, params)
      : await readInspectionJournal(db, { role: "admin", actorId: session.id }, params);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = rpcErrorResponse(error, "Не удалось загрузить журнал осмотров");
    if (response) return response;
    console.error("Ошибка загрузки журнала осмотров:", error);
    return NextResponse.json({ error: "Не удалось загрузить журнал осмотров" }, { status: 500 });
  }
}
