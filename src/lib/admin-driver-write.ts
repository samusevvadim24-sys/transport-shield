import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { getSessionFromRequest } from "./auth-session";
import { getServerSupabase } from "./server-supabase";
import { rpcErrorResponse } from "./api-errors";
import { driverDocumentDates } from "./driver-documents";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

type Operation = { create: true } | { create: false; id?: string };

// Both the current PUT endpoint and the earlier POST endpoint use this validation.
export async function writeDriver(request: NextRequest, operation: Operation) {
  const invalid = (error: string) => NextResponse.json({ error }, { status: 400 });
  try {
    const session = await getSessionFromRequest(request);
    if (session?.role !== "admin") return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    const body = await request.json().catch(() => null);
    const id = operation.create ? null : Number(operation.id ?? body?.driver_id_record);
    if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return invalid("Некорректный ID водителя");
    const name = text(body?.name);
    const brand = text(body?.car_brand);
    const customerId = Number(body?.customer_id);
    const code = text(body?.driver_id);
    const password = text(body?.password);
    const scope = text(body?.inspection_scope) || "both";
    if (!name) return invalid("ФИО водителя обязательно.");
    if (!brand) return invalid("Укажите марку автомобиля.");
    if (!Number.isSafeInteger(customerId) || customerId <= 0) return invalid("Некорректный заказчик");
    if (!code) return invalid("Номер водителя обязателен.");
    if (body.login != null && text(body.login) !== code) return invalid("Логин должен совпадать с номером водителя.");
    if (operation.create && !password) return invalid("Пароль обязателен.");
    if (!["medical", "mechanic", "both"].includes(scope)) return invalid("Некорректный тип осмотра водителя");
    const documents = driverDocumentDates(body);
    if (!documents.dates) return invalid(documents.error);

    const { data, error } = await getServerSupabase().rpc(operation.create ? "admin_create_driver" : "admin_update_driver", {
      p_admin_id: session.id,
      ...(id !== null && { p_driver_id: id }),
      p_login: code,
      p_password_hash: password ? await bcrypt.hash(password, 12) : null,
      p_name: name,
      p_car_brand: brand,
      p_car_number: text(body.car_number),
      p_customer_id: customerId,
      p_driver_code: code,
      p_insurance_expiry: documents.dates.insurance_expiry,
      p_license_expiry: documents.dates.license_expiry,
      p_license_number: text(body.license_number),
      p_medical_expiry: documents.dates.medical_expiry,
      p_tech_inspection_expiry: documents.dates.tech_inspection_expiry,
      p_inspection_scope: scope,
      p_is_blacklisted: !operation.create && body.is_blacklisted === undefined ? null : Boolean(body.is_blacklisted),
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось сохранить водителя");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ data }, { status: operation.create ? 201 : 200 });
  } catch (error) {
    console.error("Ошибка сохранения водителя:", error);
    return NextResponse.json({ error: "Не удалось сохранить водителя" }, { status: 500 });
  }
}
