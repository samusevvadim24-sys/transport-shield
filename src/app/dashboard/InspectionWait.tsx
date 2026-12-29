import { useEffect, useMemo, useState } from "react";
import { currentCheck, expireStage, inspectionDeadline, isWaiting, requestDeadline, type TimedInspection } from "@/lib/inspection-deadline";
import type { Inspection } from "@/types/database.types";

// Wake at the actual deadline (or minute change), including after background suspension.
export function useInspectionClock(target: number | number[] | null, eachMinute = false) {
  const [now, setNow] = useState(Date.now);
  const deadline = Array.isArray(target) ? target.find((time) => time > now) ?? null : target;
  useEffect(() => {
    if (deadline == null) return;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const left = deadline - time;
      if (left <= 0 || document.hidden) return;
      const delay = eachMinute ? left % 60_000 || 60_000 : left;
      timer = window.setTimeout(refresh, Math.min(delay, 2_147_483_647));
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [deadline, eachMinute]);
  return now;
}

// A whole month of results needs just one timer, even if several drivers are waiting.
export function useCurrentChecks<T extends TimedInspection>(items: T[] | null) {
  const deadlines = useMemo(() => (items ?? []).map(requestDeadline)
    .filter((time): time is number => time !== null).sort((a, b) => a - b), [items]);
  const now = useInspectionClock(deadlines);
  return useMemo(() => items && deadlines.length ? items.map((item) => currentCheck(item, now)) : items, [deadlines, items, now]);
}

export function useCurrentInspection(item: Inspection): Inspection {
  const deadline = isWaiting(item.status) ? inspectionDeadline(item.dateISO) : null;
  const now = useInspectionClock(deadline);
  return deadline != null && now >= deadline ? {
    ...item, status: "Просрочен", medicStatus: expireStage(item.medicStatus), mechanicStatus: expireStage(item.mechanicStatus),
  } : item;
}

export function InspectionWait({ since }: { since?: string }) {
  const deadline = inspectionDeadline(since);
  const now = useInspectionClock(deadline, true);
  if (deadline == null || !since) return null;
  const start = Date.parse(since);
  const minutes = Math.max(0, Math.floor((now - start) / 60000));
  if (now >= deadline) return <small>Срок истёк</small>;
  return (
    <small className="block" title="Срок действия заявки — 12 часов">
      Ожидание: {minutes >= 60 && `${Math.floor(minutes / 60)} ч `}{minutes % 60} мин
    </small>
  );
}
