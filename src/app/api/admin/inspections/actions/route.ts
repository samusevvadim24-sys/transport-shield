import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import type { NextRequest } from "next/server";

type ActionError = { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };

const ERROR_STATUS: Record<string, number> = {
  PT422: 422,
  PT409: 409,
  PT403: 403,
  PT404: 404,
};

function isActionError(error: unknown): error is ActionError {
  return typeof error === "object" && error !== null;
}

function optionalObject(value: unknown) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}

export async function POST(request: Request) {
  const session = await getSessionFromRequest(request as NextRequest);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  try {
    const body = await request.json().catch(() => null);
    const id = Number(body?.id);
    const action = String(body?.action ?? "").trim();
    if (!Number.isInteger(id) || id <= 0 || !action) {
      return NextResponse.json({ error: "Некорректные параметры" }, { status: 400 });
    }

    const sb = getServerSupabase();
    const actorId = session.id;

    if (action === "repeat") {
      const { data, error } = await sb.rpc("repeat_inspection", {
        p_inspection_id: id,
        p_actor_id: actorId,
      });
      if (error) throw error;
      return NextResponse.json({ ok: true, data });
    }

    const version = Number(body?.version);
    if (!Number.isInteger(version) || version < 1) {
      return NextResponse.json({ error: "Не передана версия осмотра. Обновите карточку." }, { status: 422 });
    }

    if (action === "summon") {
      const { data, error } = await sb.rpc("summon_inspection", {
        p_inspection_id: id,
        p_expected_version: version,
        p_actor_id: actorId,
      });
      if (error) throw error;
      return NextResponse.json({ ok: true, data });
    }

    if (action === "complete" || action === "correct") {
      const medical = optionalObject(body?.medical);
      const mechanic = optionalObject(body?.mechanic);
      if (action === "complete") {
        const { data, error } = await sb.rpc("complete_inspection", {
          p_inspection_id: id,
          p_expected_version: version,
          p_actor_id: actorId,
          p_medical: medical,
          p_mechanic: mechanic,
        });
        if (error) throw error;
        return NextResponse.json({ ok: true, data });
      }
      const reason = String(body?.reason ?? "").trim();
      const { data, error } = await sb.rpc("correct_inspection", {
        p_inspection_id: id,
        p_expected_version: version,
        p_actor_id: actorId,
        p_reason: reason,
        p_medical: medical,
        p_mechanic: mechanic,
      });
      if (error) throw error;
      return NextResponse.json({ ok: true, data });
    }

    if (action === "annul") {
      const reason = String(body?.reason ?? "").trim();
      const { data, error } = await sb.rpc("annul_inspection", {
        p_inspection_id: id,
        p_expected_version: version,
        p_actor_id: actorId,
        p_reason: reason,
      });
      if (error) throw error;
      return NextResponse.json({ ok: true, data });
    }

    return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
  } catch (error) {
    const code = isActionError(error) && typeof error.code === "string" ? error.code : "";
    const message =
      isActionError(error) && typeof error.message === "string"
        ? error.message
        : error instanceof Error
          ? error.message
          : "";
    const status = ERROR_STATUS[code];
    if (status) {
      return NextResponse.json({ error: message || "Не удалось выполнить операцию", code }, { status });
    }
    console.error("Ошибка операции с осмотром:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось выполнить операцию" },
      { status: 500 },
    );
  }
}
