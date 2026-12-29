import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getDashboardPath } from '@/lib/auth-routing';
import { getServerSession } from '@/lib/server-auth';

export const metadata: Metadata = {
  title: 'Вход',
};

export default async function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession();
  const dashboard = getDashboardPath(session?.role);
  if (dashboard) redirect(dashboard);
  return <>{children}</>;
}
