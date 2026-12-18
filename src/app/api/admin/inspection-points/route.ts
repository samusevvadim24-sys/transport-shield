import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { rpcErrorResponse } from "@/lib/api-errors";
import { priceError, validPrices } from "@/lib/inspection-prices";
import { getServerSupabase } from "@/lib/server-supabase";

const POINT_COLUMNS = "id,name,address,medic_surname,mechanic_surname,medical_exam_price,mechanic_exam_price";

function mapPoint(value: unknown) {
  const point = (value ?? {}) as Record<string, unknown>;
  return {
    id: Number(point.id),
    name: String(point.name ?? ""),
    address: String(point.address ?? ""),
    medic_surname: String(point.medic_surname ?? ""),
    mechanic_surname: String(point.mechanic_surname ?? ""),
    medical_exam_price: Number(point.medical_exam_price ?? 0),
    mechanic_exam_price: Number(point.mechanic_exam_price ?? 0),
  };
}

async function requireAdmin(request: Request) {
  const session = await getSessionFromRequest(request as import("next/server").NextRequest);
  if (!session || session.role !== "admin") return null;
  return session;
}

export async function GET(request: Request) {
  try {
    const session = await requireAdmin(request);
    if (!session) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

    const db = getServerSupabase();
    const { data, error } = await db
      .from("inspection_points")
      .select(POINT_COLUMNS)
      .is("deleted_at", null)
      .order("id", { ascending: true });

    if (error) throw error;
    const points = (data ?? []).map(mapPoint);
    const assignedId = Number(session.inspection_point_id);
    const assigned = Number.isInteger(assignedId) ? points.find((point) => point.id === assignedId) : null;
    const currentPointId = assigned?.id ?? points[0]?.id ?? null;

    // Keep the administrator's default point in sync: if the assigned point
    // was removed or never set, use the first active point.
    if (currentPointId !== null && Number(session.inspection_point_id) !== currentPointId) {
      const { error: assignError } = await db
        .from("users")
        .update({ inspection_point_id: currentPointId })
        .eq("id", session.id)
        .eq("role", "admin");
      if (assignError) console.error("Ошибка назначения пункта осмотра администратору:", assignError);
    }

    return NextResponse.json({ points, currentPointId });
  } catch (error) {
    console.error("Ошибка загрузки пунктов осмотра:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить пункты осмотра" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireAdmin(request);
    if (!session) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Некорректные данные пункта осмотра" }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const name = String(input.name ?? "").trim();
    if (!name) return NextResponse.json({ error: "Укажите название пункта осмотра" }, { status: 400 });
    const medicalExamPrice = Number(input.medical_exam_price ?? 0.9);
    const mechanicExamPrice = Number(input.mechanic_exam_price ?? 0.9);
    if (!validPrices(medicalExamPrice, mechanicExamPrice)) {
      return NextResponse.json({ error: priceError }, { status: 400 });
    }

    const { data, error } = await getServerSupabase().rpc("create_inspection_point", {
      p_actor_id: session.id,
      p_name: name,
      p_address: String(input.address ?? "").trim(),
      p_medic_surname: String(input.medic_surname ?? "").trim(),
      p_mechanic_surname: String(input.mechanic_surname ?? "").trim(),
      p_medical_exam_price: medicalExamPrice,
      p_mechanic_exam_price: mechanicExamPrice,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось создать пункт осмотра");
      if (mapped) return mapped;
      throw error;
    }

    return NextResponse.json({ point: mapPoint(data) }, { status: 201 });
  } catch (error) {
    console.error("Ошибка создания пункта осмотра:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось создать пункт осмотра" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await requireAdmin(request);
    if (!session) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });

    const body = await request.json();
    const pointId = Number(body?.pointId);
    if (!Number.isInteger(pointId) || pointId <= 0) {
      return NextResponse.json({ error: "Некорректный пункт осмотра" }, { status: 400 });
    }

    const db = getServerSupabase();
    const { data: point, error: pointError } = await db
      .from("inspection_points")
      .select("id")
      .eq("id", pointId)
      .is("deleted_at", null)
      .maybeSingle();
    if (pointError) throw pointError;
    if (!point) return NextResponse.json({ error: "Пункт осмотра не найден" }, { status: 404 });

    const { data, error } = await db
      .from("users")
      .update({ inspection_point_id: pointId })
      .eq("id", session.id)
      .eq("role", "admin")
      .select("id,inspection_point_id")
      .maybeSingle();

    if (error) throw error;
    if (!data) return NextResponse.json({ error: "Администратор не найден" }, { status: 404 });

    return NextResponse.json({ ok: true, inspection_point_id: data.inspection_point_id });
  } catch (error) {
    console.error("Ошибка назначения пункта осмотра:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось назначить пункт осмотра" }, { status: 500 });
  }
}
