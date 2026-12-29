"use client";

import { useEffect, useMemo, useState } from "react";
import { minskDay, minskPeriod } from "@/lib/minsk-time";
import { fromISO } from "@/app/utils/dates";

export function useMinskToday() {
  const [day, setDay] = useState(() => minskDay());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const current = minskDay();
      setDay(current);
      const midnight = Date.parse(minskPeriod(null, current).endIso!);
      timer = window.setTimeout(refresh, Math.max(1, midnight - Date.now()));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return useMemo(() => fromISO(day), [day]);
}
