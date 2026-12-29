import { NextResponse, type NextRequest } from "next/server";
import { writeDriver } from "@/lib/admin-driver-write";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return writeDriver(request, { create: false, id: (await context.params).id });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSessionFromRequest(request);
    if (session?.role !== "admin") {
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
