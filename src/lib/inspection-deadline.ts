export const INSPECTION_LIFETIME = 12 * 60 * 60 * 1000;

export function inspectionDeadline(since?: string) {
  const start = Date.parse(since ?? "");
  return Number.isFinite(start) ? start + INSPECTION_LIFETIME : null;
}

export function isWaiting(status?: string | null) {
  return status === "Ожидание" || status === "Явиться";
}

type TimedRequest = {
  overall_status?: string | null;
  completed_at?: string | null;
  requested_at?: string;
  created_at?: string;
};

export type TimedInspection = TimedRequest & {
  medical_status: string | null;
  mechanic_status: string | null;
};

export function requestDeadline(check: TimedRequest) {
  if (check.completed_at || !isWaiting(check.overall_status)) return null;
  return inspectionDeadline(check.requested_at || check.created_at);
}

// Keep completed stages and «Не требуется» intact while waiting for the server sweep.
export function expireStage(status: string) {
  return isWaiting(status) ? "Просрочен" : status;
}

export function currentCheck<T extends TimedInspection>(check: T, now: number): T {
  const deadline = requestDeadline(check);
  if (deadline == null || now < deadline) return check;
  return {
    ...check, overall_status: "Просрочен", completed_at: new Date(deadline).toISOString(),
    medical_status: check.medical_status && expireStage(check.medical_status),
    mechanic_status: check.mechanic_status && expireStage(check.mechanic_status),
    summon: false, summon_acknowledged: false,
  };
}
