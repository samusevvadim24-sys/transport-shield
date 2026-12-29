import type { UserSession } from '@/types/database.types';
import { getDashboardPath } from '@/lib/auth-routing';

export const AUTH_CHANGE_EVENT = 'ts-auth-change';

export { getDashboardPath };

const emitAuthChange = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event(AUTH_CHANGE_EVENT));
};

function storeSession(session: UserSession | null) {
  try {
    // Optional legacy UI metadata, never the source of authorization.
    if (session) window.localStorage.setItem('ts_user_session', JSON.stringify(session));
    else window.localStorage.removeItem('ts_user_session');
    window.localStorage.removeItem('currentUser');
  } catch {
    // HttpOnly cookies still work when browser storage is unavailable.
  }
}

export const AuthService = {
  async login(loginStr: string, passwordStr: string): Promise<UserSession> {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ login: loginStr.trim(), password: passwordStr.trim() }),
    });

    let body: { error?: string; session?: UserSession } = {};
    try { body = await response.json(); } catch { /* ignore invalid response */ }
    if (!response.ok || !body.session) throw new Error(body.error || 'Не удалось выполнить вход');

    const session = body.session;
    if (!getDashboardPath(session.role)) throw new Error('Для пользователя не настроена роль');

    if (typeof window !== 'undefined') {
      storeSession(session);
      emitAuthChange();
    }

    return session;
  },

  async getServerSession(): Promise<UserSession | null> {
    if (typeof window === 'undefined') return null;
    const response = await fetch('/api/auth/session', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error('Не удалось проверить сессию. Повторите попытку.');
    const body = await response.json() as { session?: UserSession };
    const session = body.session;
    if (!session?.id || !session.login || !getDashboardPath(session.role)) {
      throw new Error('Получен некорректный ответ проверки сессии.');
    }
    return session;
  },

  async logout() {
    if (typeof window === 'undefined') return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST', credentials: 'include', signal: controller.signal,
      });
      if (!response.ok) throw new Error('Logout failed');
    } catch {
      throw new Error('Не удалось выйти. Проверьте подключение и повторите попытку.');
    } finally {
      window.clearTimeout(timeout);
    }
    storeSession(null);
    emitAuthChange();
  },

  subscribe(callback: (session: UserSession | null) => void) {
    if (typeof window === 'undefined') return () => undefined;

    let disposed = false;
    const notify = async () => {
      try {
        const session = await AuthService.getServerSession();
        if (!disposed) callback(session);
      } catch {
        // A temporary network failure is not an authentication change.
      }
    };

    void notify();
    window.addEventListener(AUTH_CHANGE_EVENT, notify);

    return () => {
      disposed = true;
      window.removeEventListener(AUTH_CHANGE_EVENT, notify);
    };
  },
};
