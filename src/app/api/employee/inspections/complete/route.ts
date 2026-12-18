import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { rpcErrorResponse } from "@/lib/api-errors";
import { requireEmployee } from "@/lib/employee-auth";

function optionalObject(value: unknown) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireEmployee(request);
    if (auth.error) return auth.error;
    const { session, sb, component } = auth.context;

    const body = await request.json().catch(() => null);
    const id = Number(body?.id);
    const version = Number(body?.version);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Некорректный осмотр" }, { status: 400 });
    }
    if (!Number.isInteger(version) || version < 1) {
      return NextResponse.json(
        { error: "Не передана версия осмотра. Обновите карточку." },
        { status: 422 },
      );
    }

    // The stage is derived from the authenticated role on the server; any
    // payload for the other stage is ignored.
    const payload = optionalObject(component === "medical" ? body?.medical : body?.mechanic);
    const { data, error } = await sb.rpc("complete_inspection_stage", {
      p_inspection_id: id,
      p_expected_version: version,
      p_actor_id: session.id,
      p_component: component,
      p_payload: payload,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось завершить этап осмотра");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("Ошибка завершения этапа осмотра сотрудником:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось завершить этап осмотра" },
      { status: 500 },
    );
  }
}
