import { supabase } from "@/lib/supabase";
import { AuthService } from "@/services/auth.service";
import type { InspectionPoint } from "@/types/database.types";

export interface SystemSettings {
  id: number;
  inspection_point_id: number | null;
  inspection_point_name: string;
  inspection_point_address: string;
  medic_surname: string;
  mechanic_surname: string;
  medical_exam_price: number;
  mechanic_exam_price: number;
  organization_name: string;
  organization_address: string;
  organization_bank_account: string;
  organization_unp: string;
  organization_phone: string;
  organization_email: string;
  organization_director_name: string;
}

export interface InspectionPointInput {
  name: string;
  address: string;
  medic_surname: string;
  mechanic_surname: string;
  medical_exam_price: number;
  mechanic_exam_price: number;
}

const EMPTY: SystemSettings = {
  id: 1,
  inspection_point_id: null,
  inspection_point_name: "",
  inspection_point_address: "",
  medic_surname: "",
  mechanic_surname: "",
  medical_exam_price: 0,
  mechanic_exam_price: 0,
  organization_name: "",
  organization_address: "",
  organization_bank_account: "",
  organization_unp: "",
  organization_phone: "",
  organization_email: "",
  organization_director_name: "",
};

const POINT_COLUMNS = "id,name,address,medic_surname,mechanic_surname,medical_exam_price,mechanic_exam_price";

function normalizePoint(point: Record<string, unknown>): InspectionPoint {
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

async function currentAdminSession() {
  if (typeof window === "undefined") return null;
  const session = await AuthService.getServerSession();
  if (!session || session.role !== "admin") return null;
  return session;
}

export async function fetchInspectionPoints(): Promise<InspectionPoint[]> {
  const { data, error } = await supabase
    .from("inspection_points")
    .select(POINT_COLUMNS)
    .is("deleted_at", null)
    .order("id", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((point) => normalizePoint(point as Record<string, unknown>));
}

export async function fetchAdminInspectionPoints(): Promise<{ points: InspectionPoint[]; currentPointId: number | null }> {
  const response = await fetch("/api/admin/inspection-points", {
    credentials: "include",
    cache: "no-store",
  });
  let body: { points?: unknown; currentPointId?: unknown; error?: string } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) throw new Error(body.error || "Не удалось загрузить пункты осмотра");
  const points = Array.isArray(body.points)
    ? body.points.map((point) => normalizePoint(point as Record<string, unknown>))
    : [];
  const current = Number(body.currentPointId);
  return {
    points,
    currentPointId: Number.isInteger(current) && current > 0 ? current : null,
  };
}

export async function createInspectionPoint(values: InspectionPointInput): Promise<{ point: InspectionPoint | null; error: Error | null }> {
  try {
    const response = await fetch("/api/admin/inspection-points", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(values),
    });
    let body: { error?: string; point?: unknown } = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      return { point: null, error: new Error(body.error || "Не удалось создать пункт осмотра") };
    }
    if (!body.point) return { point: null, error: new Error("Сервер не вернул созданный пункт осмотра") };
    return { point: normalizePoint(body.point as Record<string, unknown>), error: null };
  } catch {
    return { point: null, error: new Error("Сбой соединения. Попробуйте ещё раз.") };
  }
}

export async function deleteInspectionPoint(pointId: number): Promise<{ fallbackPointId: number | null; error: Error | null }> {
  if (!Number.isFinite(pointId) || pointId <= 0) {
    return { fallbackPointId: null, error: new Error("Некорректный пункт осмотра") };
  }
  try {
    const response = await fetch(`/api/admin/inspection-points/${pointId}`, {
      method: "DELETE",
      credentials: "include",
    });
    let body: { error?: string; fallbackPointId?: unknown } = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      return { fallbackPointId: null, error: new Error(body.error || "Не удалось удалить пункт осмотра") };
    }
    const fallback = Number(body.fallbackPointId);
    return {
      fallbackPointId: Number.isInteger(fallback) && fallback > 0 ? fallback : null,
      error: null,
    };
  } catch {
    return { fallbackPointId: null, error: new Error("Сбой соединения. Попробуйте ещё раз.") };
  }
}

export async function fetchAdminInspectionPointId() {
  const session = await currentAdminSession();
  if (!session) return null;
  const pointId = Number(session.inspection_point_id);
  return Number.isFinite(pointId) && pointId > 0 ? pointId : null;
}

export async function updateAdminInspectionPoint(pointId: number) {
  if (!Number.isFinite(pointId) || pointId <= 0) return { error: new Error("Некорректный пункт осмотра") };
  const response = await fetch("/api/admin/inspection-points", {
    method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
    body: JSON.stringify({ pointId }),
  });
  let body: { error?: string } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) return { error: new Error(body.error || "Не удалось назначить пункт осмотра") };
  return { error: null };
}

export async function fetchSystemSettings(pointId?: number | null): Promise<SystemSettings> {
  const explicit = pointId !== undefined && pointId !== null;
  const resolved = explicit ? pointId : await fetchAdminInspectionPointId();
  const orgQuery = supabase
    .from("system_settings")
    .select("id,organization_name,organization_address,organization_bank_account,organization_unp,organization_phone,organization_email,director_name")
    .eq("id", 1)
    .maybeSingle();
  const pointQuery = resolved
    ? supabase
        .from("inspection_points")
        .select(POINT_COLUMNS)
        .eq("id", resolved)
        .is("deleted_at", null)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });

  const [{ data: org, error: orgError }, { data: initialPoint, error: pointError }] = await Promise.all([
    orgQuery,
    pointQuery,
  ]);
  if (orgError) throw orgError;
  if (pointError) throw pointError;

  let point = initialPoint as Record<string, unknown> | null;
  if (!point && !explicit) {
    // Administrators without an assigned point use the first active point.
    const { data: firstPoint, error: firstError } = await supabase
      .from("inspection_points")
      .select(POINT_COLUMNS)
      .is("deleted_at", null)
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (firstError) throw firstError;
    point = (firstPoint as Record<string, unknown> | null) ?? null;
  }
  if (!point) {
    if (explicit) throw new Error("Пункт осмотра не найден");
    return {
      ...EMPTY,
      id: Number(org?.id ?? 1),
      organization_name: org?.organization_name ?? "",
      organization_address: org?.organization_address ?? "",
      organization_bank_account: org?.organization_bank_account ?? "",
      organization_unp: org?.organization_unp ?? "",
      organization_phone: org?.organization_phone ?? "",
      organization_email: org?.organization_email ?? "",
      organization_director_name: org?.director_name ?? "",
    };
  }
  return {
    id: Number(org?.id ?? 1),
    inspection_point_id: Number(point.id),
    inspection_point_name: String(point.name ?? ""),
    inspection_point_address: String(point.address ?? ""),
    medic_surname: String(point.medic_surname ?? ""),
    mechanic_surname: String(point.mechanic_surname ?? ""),
    medical_exam_price: Number(point.medical_exam_price ?? 0),
    mechanic_exam_price: Number(point.mechanic_exam_price ?? 0),
    organization_name: org?.organization_name ?? "",
    organization_address: org?.organization_address ?? "",
    organization_bank_account: org?.organization_bank_account ?? "",
    organization_unp: org?.organization_unp ?? "",
    organization_phone: org?.organization_phone ?? "",
    organization_email: org?.organization_email ?? "",
    organization_director_name: org?.director_name ?? "",
  };
}

export async function updateInspectionPointSettings(pointId: number, values: {
  name?: string; address: string; medic_surname: string; mechanic_surname: string;
  medical_exam_price: number; mechanic_exam_price: number;
}) {
  if (!Number.isFinite(pointId) || pointId <= 0) return { data: null, error: new Error("Некорректный пункт осмотра") };
  const response = await fetch("/api/admin/settings", {
    method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
    body: JSON.stringify({ pointId, inspection_point_name: values.name ?? "", inspection_point_address: values.address,
      medic_surname: values.medic_surname, mechanic_surname: values.mechanic_surname,
      medical_exam_price: values.medical_exam_price, mechanic_exam_price: values.mechanic_exam_price }),
  });
  let body: { error?: string; point?: unknown } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) return { data: null, error: new Error(body.error || "Не удалось сохранить пункт осмотра") };
  const point = body.point && typeof body.point === "object"
    ? normalizePoint(body.point as Record<string, unknown>)
    : null;
  return { data: point, error: null };
}

export async function updateSystemSettings(values: Pick<SystemSettings, "organization_name" | "organization_address" | "organization_bank_account" | "organization_unp" | "organization_phone" | "organization_email" | "organization_director_name">) {
  const response = await fetch("/api/admin/settings", {
    method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
    body: JSON.stringify(values),
  });
  let body: { error?: string } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) return { error: new Error(body.error || "Не удалось сохранить реквизиты организации") };
  return { error: null };
}

export async function updateAdminPassword(_userId: number, currentPassword: string, newPassword: string) {
  const current = currentPassword.trim();
  const next = newPassword.trim();
  if (!current) return { error: new Error("Введите текущий пароль") };
  if (!next) return { error: new Error("Введите новый пароль") };
  if (next.length < 6) return { error: new Error("Новый пароль должен содержать минимум 6 символов") };
  if (current === next) return { error: new Error("Новый пароль должен отличаться от текущего") };

  const response = await fetch("/api/auth/change-password", {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
    body: JSON.stringify({ currentPassword: current, newPassword: next }),
  });
  let body: { error?: string } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) return { error: new Error(body.error || "Не удалось изменить пароль") };
  return { error: null };
}
