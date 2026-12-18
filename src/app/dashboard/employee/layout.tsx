import '../admin/mobile.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionFromToken, SESSION_COOKIE } from '@/lib/auth-session';

export const metadata: Metadata = {
  title: 'Осмотры',
};

export default async function EmployeeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const session = token ? await getSessionFromToken(token) : null;

  if (!session || (session.role !== 'medic' && session.role !== 'mechanic')) {
    redirect('/login');
  }

  return <div className="admin-space">{children}</div>;
}
