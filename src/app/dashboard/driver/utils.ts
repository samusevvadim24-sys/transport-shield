import { isWaiting, INSPECTION_LIFETIME, requestDeadline } from "@/lib/inspection-deadline";
export { currentCheck, requestDeadline } from "@/lib/inspection-deadline";

export type DriverCheckStatus = {
  overall_status?: string;
  inspection_points?: { name?: string | null; address?: string | null } | null;
};

type TimedCheck = DriverCheckStatus & {
  requested_at?: string;
  created_at?: string;
  completed_at?: string | null;
  medical_date?: string | null;
  mechanic_date?: string | null;
};

export function cooldownDeadline(check: TimedCheck | null) {
  if (!check || isWaiting(check.overall_status) || check.overall_status === "Аннулирован" || check.overall_status === "Просрочен") return null;
  const completed = Date.parse(check.completed_at || "") || Math.max(
    Date.parse(check.medical_date || "") || 0, Date.parse(check.mechanic_date || "") || 0,
  ) || Date.parse(check.requested_at || check.created_at || "");
  return Number.isFinite(completed) ? completed + INSPECTION_LIFETIME : null;
}

export function remainingCooldown(check: TimedCheck | null, now: number) {
  if (check && isWaiting(check.overall_status)) {
    const deadline = requestDeadline(check);
    return deadline !== null && deadline <= now ? 0 : null;
  }
  return Math.max(0, (cooldownDeadline(check) ?? 0) - now);
}

export function getDisplayStatus(check: DriverCheckStatus): string {
  const status = check.overall_status;
  switch (status) {
    case "Допущен":
      return "Подтверждено";
    case "Не допущен":
      return "Отклонено";
    case "Отстранен":
      return "Отстранен";
    case "Явиться": {
      // The administrator can summon a driver to a different point for this inspection.
      const address = check.inspection_points?.address?.trim();
      if (address) return `Необходимо явиться на пункт предрейсового осмотра по адресу: ${address}`;
      const name = check.inspection_points?.name?.trim();
      return `Необходимо явиться на пункт предрейсового осмотра${name ? ` «${name}»` : ""}. Уточните адрес у администратора.`;
    }
    case "Ожидание":
      return "Ожидание";
    default:
      return status || "Ожидание";
  }
}

export function getStatusStyle(status?: string): string {
  switch (status) {
    case "Допущен":
      return "bg-[#2F855A]/10 text-[#2F855A] border-[#2F855A]/20";
    case "Ожидание":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "Явиться":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "Не допущен":
    case "Отстранен":
      return "bg-[#C53030]/10 text-[#C53030] border-[#C53030]/20";
    default:
      return "border-slate-200 bg-slate-50 text-slate-600";
  }
}

export function getStatusDot(status?: string): string {
  switch (status) {
    case "Допущен":
      return "bg-[#2F855A]";
    case "Не допущен":
    case "Отстранен":
      return "bg-[#C53030]";
    case "Ожидание":
    case "Явиться":
      return "bg-amber-500";
    default:
      return "bg-slate-300";
  }
}
