import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { rpcErrorResponse } from "@/lib/api-errors";
import { getServerSupabase } from "@/lib/server-supabase";
import type { NextRequest } from "next/server";

const EMPLOYEE_ROLES = new Set(["medic", "mechanic"]);

function mapEmployee(value: unknown) {
  const row = (value ?? {}) as Record<string, unknown>;
  const pointId = Number(row.inspection_point_id);
  return {
    id: Number(row.id),
    login: String(row.login ?? ""),
    surname: String(row.surname ?? ""),
    role: String(row.role ?? ""),
    inspection_point_id: Number.isInteger(pointId) && pointId > 0 ? pointId : null,
  };
}

function validateLogin(login: string) {
  return login.length >= 3 && login.length <= 50 && !/\s/.test(login);
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request as NextRequest);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  try {
    const employeeId = Number((await context.params).id);
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      return NextResponse.json({ error: "Некорректный сотрудник" }, { status: 400 });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Некорректные данные сотрудника" }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const login = String(input.login ?? "").trim();
    const surname = String(input.surname ?? "").trim();
    const role = String(input.role ?? "").trim();
    const pointId = Number(input.inspection_point_id);
    const rawPassword = typeof input.password === "string" ? input.password.trim() : "";

    if (!validateLogin(login)) {
      return NextResponse.json(
        { error: "Логин должен содержать от 3 до 50 символов без пробелов" },
        { status: 422 },
      );
    }
    if (surname.length > 100) {
      return NextResponse.json({ error: "Фамилия не должна превышать 100 символов" }, { status: 422 });
    }
    if (!EMPLOYEE_ROLES.has(role)) {
      return NextResponse.json({ error: "Укажите роль сотрудника: медик или механик" }, { status: 422 });
    }
    if (!Number.isInteger(pointId) || pointId <= 0) {
      return NextResponse.json({ error: "Укажите пункт осмотра" }, { status: 422 });
    }
    if (rawPassword && rawPassword.length < 6) {
      return NextResponse.json({ error: "Пароль должен содержать минимум 6 символов" }, { status: 422 });
    }

    const passwordHash = rawPassword ? await bcrypt.hash(rawPassword, 10) : null;
    const { data, error } = await getServerSupabase().rpc("update_employee", {
      p_actor_id: session.id,
      p_employee_id: employeeId,
      p_login: login,
      p_role: role,
      p_point_id: pointId,
      p_surname: surname,
      p_password_hash: passwordHash,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось обновить сотрудника");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ employee: mapEmployee(data) });
  } catch (error) {
    console.error("Ошибка обновления сотрудника:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось обновить сотрудника" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request as NextRequest);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  try {
    const employeeId = Number((await context.params).id);
    if (!Number.isInteger(employeeId) || employeeId <= 0) {
      return NextResponse.json({ error: "Некорректный сотрудник" }, { status: 400 });
    }
    const { error } = await getServerSupabase().rpc("delete_employee", {
      p_actor_id: session.id,
      p_employee_id: employeeId,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось удалить сотрудника");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ ok: true, id: employeeId });
  } catch (error) {
    console.error("Ошибка удаления сотрудника:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось удалить сотрудника" },
      { status: 500 },
    );
  }
}
