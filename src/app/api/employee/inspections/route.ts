import { NextResponse, type NextRequest } from "next/server";
import { requireEmployee } from "@/lib/employee-auth";
import { readInspectionJournal } from "@/lib/inspection-queries";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { sb, pointId } = auth.context;
    const result = await readInspectionJournal(sb, { role: "employee", pointId }, request.nextUrl.searchParams);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Ошибка загрузки журнала сотрудника:", error);
    return NextResponse.json({ error: "Не удалось загрузить журнал осмотров" }, { status: 500 });
  }
}
