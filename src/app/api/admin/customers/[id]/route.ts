import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { getServerSupabase } from "@/lib/server-supabase";
import { rpcErrorResponse } from "@/lib/api-errors";

const CUSTOMER_FIELDS = [
  "number",
  "name",
  "type",
  "unp",
  "address",
  "phone",
  "email",
  "contact_person",
  "bank_name",
  "bank_account",
  "bank_bic",
  "contract_number",
  "contract_date",
  "registration_number",
  "registration_date",
  "director_name",
] as const;

type CustomerField = (typeof CUSTOMER_FIELDS)[number];
type EditableCustomer = Record<CustomerField, string | null>;

function dateValue(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const match = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : text;
}

async function admin(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  return session?.role === "admin" ? session : null;
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await admin(request);
  if (!session) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Некорректный ID заказчика" }, { status: 400 });
    const body = await request.json();
    const db = getServerSupabase();
    const { data: existing, error: lookupError } = await db
      .from("customers")
      .select(CUSTOMER_FIELDS.join(","))
      .eq("id", id)
      .maybeSingle<EditableCustomer>();
    if (lookupError) throw lookupError;
    if (!existing) return NextResponse.json({ error: "Заказчик не найден" }, { status: 404 });

    const merged = {} as EditableCustomer;
    for (const field of CUSTOMER_FIELDS) {
      const incoming = body && typeof body === "object" ? (body as Record<string, unknown>)[field] : undefined;
      const value = incoming !== undefined ? incoming : existing[field];
      merged[field] = field === "contract_date" || field === "registration_date"
        ? dateValue(value)
        : value == null
          ? null
          : String(value);
    }
    const number = String(merged.number ?? "").trim();
    const name = String(merged.name ?? "").trim();
    if (!number) return NextResponse.json({ error: "Номер заказчика обязателен." }, { status: 400 });
    if (!name) return NextResponse.json({ error: "Название заказчика обязательно." }, { status: 400 });

    const { data, error } = await db.rpc("admin_update_customer", {
      p_admin_id: session.id,
      p_customer_id: id,
      p_number: number,
      p_name: name,
      p_type: merged.type,
      p_unp: merged.unp,
      p_address: merged.address,
      p_phone: merged.phone,
      p_email: merged.email,
      p_contact_person: merged.contact_person,
      p_bank_name: merged.bank_name,
      p_bank_account: merged.bank_account,
      p_bank_bic: merged.bank_bic,
      p_contract_number: merged.contract_number,
      p_contract_date: merged.contract_date,
      p_registration_number: merged.registration_number,
      p_registration_date: merged.registration_date,
      p_director_name: merged.director_name,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось обновить заказчика");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Ошибка обновления заказчика:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось обновить заказчика" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await admin(request);
  if (!session) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Некорректный ID заказчика" }, { status: 400 });
    const { error } = await getServerSupabase().rpc("delete_customer_with_user", {
      p_customer_id: id,
    });
    if (error) {
      const mapped = rpcErrorResponse(error, "Не удалось удалить заказчика");
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Ошибка удаления заказчика:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось удалить заказчика" }, { status: 500 });
  }
}
