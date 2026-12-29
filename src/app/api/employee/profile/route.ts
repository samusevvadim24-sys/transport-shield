import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireEmployee } from "@/lib/employee-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { session, point, roleLabel } = auth.context;

    return NextResponse.json({
      employee: {
        id: session.id,
        login: session.login,
        role: session.role,
        roleLabel,
        inspection_point: point,
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Ошибка загрузки профиля сотрудника:", error);
    return NextResponse.json({ error: "Не удалось загрузить данные сотрудника" }, { status: 500 });
  }
}
