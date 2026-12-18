import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import {
  createServerSession,
  createSessionToken,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from '@/lib/auth-session';
import { getServerSupabase } from '@/lib/server-supabase';

type UserRow = {
  id: number;
  login: string;
  password_hash: string | null;
  role: 'admin' | 'customer' | 'driver' | 'medic' | 'mechanic';
  inspection_point_id?: number | null;
};

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const login = typeof body?.login === 'string' ? body.login.trim() : '';
    const password = typeof body?.password === 'string' ? body.password.trim() : '';

    if (!login || !password) {
      return NextResponse.json({ error: 'Введите логин и пароль' }, { status: 400 });
    }

    const { data: user, error } = await getServerSupabase()
      .from('users')
      .select('id, login, password_hash, role, inspection_point_id')
      .eq('login', login)
      .maybeSingle<UserRow>();

    if (error) {
      console.error('Ошибка Supabase при авторизации:', error.message);
      return NextResponse.json({ error: 'Ошибка соединения с базой данных' }, { status: 500 });
    }

    if (!user || !user.password_hash) {
      return NextResponse.json({ error: 'Неверный логин или пароль' }, { status: 401 });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return NextResponse.json({ error: 'Неверный логин или пароль' }, { status: 401 });
    }

    if (!['admin', 'customer', 'driver', 'medic', 'mechanic'].includes(user.role)) {
      return NextResponse.json({ error: 'Для пользователя не настроена роль' }, { status: 403 });
    }

    let inspectionPointId = user.inspection_point_id ?? null;
    if (user.role === 'medic' || user.role === 'mechanic') {
      // Employees are bound to a specific active inspection point and never
      // fall back to another point: the administrator must fix the account.
      const db = getServerSupabase();
      let assignedPoint: { id?: unknown } | null = null;
      if (inspectionPointId) {
        const { data, error } = await db
          .from('inspection_points')
          .select('id')
          .eq('id', inspectionPointId)
          .is('deleted_at', null)
          .maybeSingle();
        if (error) console.error('Ошибка проверки пункта осмотра сотрудника:', error.message);
        assignedPoint = data;
      }
      if (!assignedPoint) {
        return NextResponse.json(
          { error: 'Учётная запись сотрудника не привязана к активному пункту осмотра. Обратитесь к администратору.' },
          { status: 403 },
        );
      }
      inspectionPointId = Number(assignedPoint.id);
    } else if (user.role === 'admin') {
      const db = getServerSupabase();
      let assignedPoint: { id?: unknown } | null = null;
      if (inspectionPointId) {
        const { data, error } = await db
          .from('inspection_points')
          .select('id')
          .eq('id', inspectionPointId)
          .is('deleted_at', null)
          .maybeSingle();
        if (error) console.error('Ошибка проверки пункта осмотра администратора:', error.message);
        assignedPoint = data;
      }
      if (!assignedPoint) {
        const { data: firstPoint, error: firstError } = await db
          .from('inspection_points')
          .select('id')
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (firstError) {
          console.error('Ошибка поиска первого пункта осмотра:', firstError.message);
        } else if (firstPoint) {
          const { error: assignError } = await db
            .from('users')
            .update({ inspection_point_id: firstPoint.id })
            .eq('id', user.id);
          if (assignError) {
            console.error('Ошибка назначения пункта осмотра администратору:', assignError.message);
          } else {
            inspectionPointId = Number(firstPoint.id);
          }
        } else {
          inspectionPointId = null;
        }
      }
    }

    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    await createServerSession(user.id, token, expiresAt);

    const response = NextResponse.json({
      session: {
        id: user.id,
        login: user.login,
        role: user.role,
        inspection_point_id: inspectionPointId,
      },
    });

    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });

    return response;
  } catch (error) {
    console.error('Ошибка API авторизации:', error);
    return NextResponse.json({ error: 'Не удалось выполнить вход' }, { status: 500 });
  }
}
