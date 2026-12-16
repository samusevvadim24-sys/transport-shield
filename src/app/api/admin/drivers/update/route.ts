import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth-session';
import { rpcErrorResponse } from '@/lib/api-errors';
import { getServerSupabase } from '@/lib/server-supabase';

function dateValue(value: unknown): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const match = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : text;
}

export async function POST(request: Request) {
  try {
    const session = await getSessionFromRequest(request as NextRequest);
    if (!session || session.role !== 'admin') {
      return NextResponse.json({ error: 'Недостаточно прав' }, { status: 403 });
    }

    const body = await request.json();
    const password = typeof body?.password === 'string' ? body.password : '';
    const passwordHash = password.trim() ? await bcrypt.hash(password, 12) : null;
    const login = String(body?.login ?? body?.driver_id ?? '').trim();

    const { data, error } = await getServerSupabase().rpc('admin_update_driver', {
      p_admin_id: session.id,
      p_driver_id: Number(body?.driver_id_record),
      p_login: login,
      p_password_hash: passwordHash,
      p_name: String(body?.name ?? '').trim(),
      p_car_brand: String(body?.car_brand ?? '').trim(),
      p_car_number: String(body?.car_number ?? '').trim(),
      p_customer_id: Number(body?.customer_id),
      p_driver_code: String(body?.driver_id ?? '').trim() || null,
      p_insurance_expiry: dateValue(body?.insurance_expiry),
      p_license_expiry: dateValue(body?.license_expiry),
      p_license_number: String(body?.license_number ?? '').trim(),
      p_medical_expiry: dateValue(body?.medical_expiry),
      p_tech_inspection_expiry: dateValue(body?.tech_inspection_expiry),
      p_inspection_scope: body?.inspection_scope || 'both',
    });

    if (error) {
      const mapped = rpcErrorResponse(error, 'Не удалось обновить водителя');
      if (mapped) return mapped;
      throw error;
    }
    return NextResponse.json({ data });
  } catch (error) {
    console.error('Ошибка обновления водителя:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Не удалось обновить водителя' }, { status: 500 });
  }
}
