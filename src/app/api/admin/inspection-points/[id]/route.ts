import { NextResponse } from "next/server";
import { priceError, validPrices } from "@/lib/inspection-prices";
import { getSessionFromRequest } from "@/lib/auth-session";
import { rpcErrorResponse } from "@/lib/api-errors";
import { getServerSupabase } from "@/lib/server-supabase";
import type { NextRequest } from "next/server";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request as NextRequest);
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Некорректный пункт осмотра" }, { status: 400 });
    const body = await request.json();
    if (!validPrices(body?.medical_exam_price, body?.mechanic_exam_price)) {
      return NextResponse.json({ error: priceError }, { status: 400 });
    }
    const payload = {
      ...(body?.name?.trim() ? { name: body.name.trim() } : {}),
      address: String(body?.address ?? "").trim(),
      medic_surname: String(body?.medic_surname ?? "").trim(),
      mechanic_surname: String(body?.mechanic_surname ?? "").trim(),
      medical_exam_price: body.medical_exam_price,
      mechanic_exam_price: body.mechanic_exam_price,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await getServerSupabase()
      .from("inspection_points")
      .update(payload)
      .eq("id", id)
      .is("deleted_at", null)
      .select("id,name,address,medic_surname,mechanic_surname,medical_exam_price,mechanic_exam_price")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "Пункт осмотра не найден" }, { status: 404 });
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Ошибка сохранения пункта осмотра:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось сохранить пункт осмотра" }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request as NextRequest);
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Некорректный пункт осмотра" }, { status: 400 });
    }

    const { data, error } = await getServerSupabase().rpc("delete_inspection_point", {
      p_point_id: id,
      p_actor_id: session.id,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось удалить пункт осмотра");
      if (mapped) return mapped;
      throw error;
    }

    const result = (data ?? {}) as Record<string, unknown>;
    const fallback = Number(result.fallback_point_id);
    return NextResponse.json({
      ok: true,
      deletedPointId: Number(result.deleted_point_id ?? id),
      fallbackPointId: Number.isInteger(fallback) && fallback > 0 ? fallback : null,
    });
  } catch (error) {
    console.error("Ошибка удаления пункта осмотра:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось удалить пункт осмотра" }, { status: 500 });
  }
}
