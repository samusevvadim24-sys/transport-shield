import { cookies } from 'next/headers';
import { getSessionFromToken, SESSION_COOKIE, type AuthSession } from '@/lib/auth-session';

export async function getServerSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return token ? getSessionFromToken(token) : null;
}
