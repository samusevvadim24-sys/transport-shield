import type { UserSession } from '@/types/database.types';

export function getDashboardPath(role: UserSession['role'] | string | undefined) {
  switch (role) {
    case 'admin': return '/dashboard/admin';
    case 'customer': return '/dashboard/customer';
    case 'driver': return '/dashboard/driver';
    case 'medic':
    case 'mechanic': return '/dashboard/employee';
    default: return null;
  }
}
