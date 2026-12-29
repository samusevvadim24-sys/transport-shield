import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionFromRequest, type AuthSession } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";

export type EmployeeSession = AuthSession & { role: "medic" | "mechanic" };

export type EmployeeContext = {
  session: EmployeeSession;
  sb: ReturnType<typeof getServerSupabase>;
  pointId: number;
  point: { id: number; name: string; address: string };
  component: "medical" | "mechanic";
  roleLabel: string;
};

type EmployeeAuthResult =
  | { context: EmployeeContext; error: null }
  | { context: null; error: NextResponse };

export async function requireEmployee(request: NextRequest): Promise<EmployeeAuthResult> {
  return employeeContext(await getSessionFromRequest(request));
}

export async function employeeContext(session: AuthSession | null): Promise<EmployeeAuthResult> {
  if (!session || (session.role !== "medic" && session.role !== "mechanic")) {
    return {
      context: null,
      error: NextResponse.json({ error: "Недостаточно прав" }, { status: 403 }),
    };
  }

  const pointId = Number(session.inspection_point_id);
  if (!Number.isInteger(pointId) || pointId <= 0) {
    return {
      context: null,
      error: NextResponse.json(
        { error: "Учётная запись не привязана к пункту осмотра" },
        { status: 403 },
      ),
    };
  }

  const sb = getServerSupabase();
  const { data: point, error } = await sb
    .from("inspection_points")
    .select("id,name,address")
    .eq("id", pointId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("Ошибка проверки пункта осмотра сотрудника:", error);
    return {
      context: null,
      error: NextResponse.json({ error: "Не удалось проверить пункт осмотра" }, { status: 500 }),
    };
  }
  if (!point) {
    return {
      context: null,
      error: NextResponse.json({ error: "Пункт осмотра недоступен" }, { status: 403 }),
    };
  }

  const employeeSession = session as EmployeeSession;
  return {
    context: {
      session: employeeSession,
      sb,
      pointId,
      point: { id: pointId, name: String(point.name ?? ""), address: String(point.address ?? "") },
      component: employeeSession.role === "medic" ? "medical" : "mechanic",
      roleLabel: employeeSession.role === "medic" ? "Медик" : "Механик",
    },
    error: null,
  };
}
