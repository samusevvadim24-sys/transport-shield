import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";

function dateValue(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const match = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : text;
}

async function requireAdmin(request: Request) {
  const session = await getSessionFromRequest(request as import("next/server").NextRequest);
  return session?.role === "admin" ? session : null;
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAdmin(request);
    if (!session) {
      return NextResponse.json({ error: "Недостаточно прав для изменения водителя" }, { status: 403 });
    }

    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Некорректный ID водителя" }, { status: 400 });
    }

    const body = await request.json();
    const rawPassword = String(body?.password ?? "").trim();
    const passwordHash = rawPassword ? await bcrypt.hash(rawPassword, 12) : null;
    const login = String(body?.login ?? body?.driver_id ?? "").trim();
    const scope = String(body?.inspection_scope ?? "").trim() || "both";

    const { data, error } = await getServerSupabase().rpc("admin_update_driver", {
      p_admin_id: session.id,
      p_driver_id: id,
      p_login: login,
      p_password_hash: passwordHash,
      p_name: String(body?.name ?? "").trim(),
      p_car_brand: String(body?.car_brand ?? "").trim(),
      p_car_number: String(body?.car_number ?? "").trim(),
      p_customer_id: Number(body?.customer_id),
      p_driver_code: String(body?.driver_id ?? "").trim() || null,
      p_insurance_expiry: dateValue(body?.insurance_expiry),
      p_license_expiry: dateValue(body?.license_expiry),
      p_license_number: String(body?.license_number ?? "").trim(),
      p_medical_expiry: dateValue(body?.medical_expiry),
      p_tech_inspection_expiry: dateValue(body?.tech_inspection_expiry),
      p_inspection_scope: scope,
      p_is_blacklisted: body?.is_blacklisted === undefined ? null : Boolean(body.is_blacklisted),
    });

    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось обновить данные водителя");
      if (mapped) return mapped;
      throw error;
    }

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Ошибка обновления водителя:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось обновить данные водителя" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAdmin(request);
    if (!session) {
      return NextResponse.json({ error: "Недостаточно прав для удаления водителя" }, { status: 403 });
    }

    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Некорректный ID водителя" }, { status: 400 });
    }

    const { error } = await getServerSupabase().rpc("delete_driver_record", {
      p_admin_id: session.id,
      p_driver_id: id,
    });

    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось удалить водителя");
      if (mapped) return mapped;
      throw error;
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Ошибка удаления водителя:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось удалить водителя" },
      { status: 500 },
    );
  }
}
