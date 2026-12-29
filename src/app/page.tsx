import { redirect } from 'next/navigation';
import { getDashboardPath } from '@/lib/auth-routing';
import { getServerSession } from '@/lib/server-auth';

export default async function HomePage() {
  const session = await getServerSession();
  redirect(getDashboardPath(session?.role) ?? '/login');
}
