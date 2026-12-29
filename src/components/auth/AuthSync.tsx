"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AUTH_CHANGE_EVENT, AuthService, getDashboardPath } from "@/services/auth.service";

export default function AuthSync() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const isDashboard = pathname.startsWith("/dashboard/");
    if (!isDashboard && pathname !== "/" && pathname !== "/login") return;

    // Login and logout already navigate after the server changes the cookie.
    // Discard the old route check instead of starting a competing navigation.
    let current = true;
    const invalidate = () => { current = false; };
    window.addEventListener(AUTH_CHANGE_EVENT, invalidate);
    void AuthService.getServerSession().then((session) => {
      if (!current) return;
      const dashboard = getDashboardPath(session?.role);
      if (!dashboard) {
        if (isDashboard) router.replace("/login");
      } else if (pathname !== dashboard && !pathname.startsWith(`${dashboard}/`)) {
        router.replace(dashboard);
      }
    });

    return () => {
      invalidate();
      window.removeEventListener(AUTH_CHANGE_EVENT, invalidate);
    };
  }, [pathname, router]);

  return null;
}
