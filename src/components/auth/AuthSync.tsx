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

    let current = true;
    let checking = false;
    let revision = 0;
    // Login/logout navigate themselves. Discard older checks, including ones
    // started before the cookie changed, without a competing navigation.
    const invalidate = () => { revision++; };
    const check = () => {
      if (checking || document.visibilityState === "hidden") return;
      checking = true;
      const request = ++revision;
      void AuthService.getServerSession().then((session) => {
        if (!current || request !== revision) return;
        const dashboard = getDashboardPath(session?.role);
        if (!dashboard) {
          if (isDashboard) router.replace("/login");
        } else if (pathname !== dashboard && !pathname.startsWith(`${dashboard}/`)) {
          router.replace(dashboard);
        }
      }).catch(() => {
        // Keep the current route and cookie during temporary connection errors.
      }).finally(() => { checking = false; });
    };
    window.addEventListener(AUTH_CHANGE_EVENT, invalidate);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    check();

    return () => {
      current = false;
      window.removeEventListener(AUTH_CHANGE_EVENT, invalidate);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [pathname, router]);

  return null;
}
