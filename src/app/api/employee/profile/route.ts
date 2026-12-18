import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireEmployee } from "@/lib/employee-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { session, sb, pointId, roleLabel } = auth.context;

    const { data: point, error } = await sb
      .from("inspection_points")
      .select("id,name,address")
      .eq("id", pointId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw error;
    if (!point) {
      return NextResponse.json({ error: "Пункт осмотра недоступен" }, { status: 403 });
    }

    return NextResponse.json({
      employee: {
        id: session.id,
        login: session.login,
        role: session.role,
        roleLabel,
        inspection_point: {
          id: Number(point.id),
          name: String(point.name ?? ""),
          address: String(point.address ?? ""),
        },
      },
    });
  } catch (error) {
    console.error("Ошибка загрузки профиля сотрудника:", error);
    return NextResponse.json({ error: "Не удалось загрузить данные сотрудника" }, { status: 500 });
  }
}
