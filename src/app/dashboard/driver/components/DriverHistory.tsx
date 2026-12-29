import { Clock } from "lucide-react";
import { getDisplayStatus } from "../utils";
import type { DriverCheck } from "@/services/driver-dashboard.service";

interface Props {
  checks: DriverCheck[];
  hasMedical: boolean;
  hasMechanic: boolean;
  selectedLabel: string;
  getStatusStyle?: (status?: string) => string;
  statusDot: (status?: string) => string;
  dateTime: (v?: string) => string;
  time: (v?: string) => string;
}

const fallbackStyle = (status?: string) =>
  status === "Допущен"
    ? "bg-[var(--green)]/10 text-[var(--green)] border-[var(--green)]/20"
    : status === "Ожидание"
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : status === "Явиться"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : status === "Не допущен" || status === "Отстранен"
          ? "bg-[var(--red)]/10 text-[var(--red)] border-[var(--red)]/20"
          : "border-slate-200 bg-slate-50 text-slate-600";

export default function DriverHistory({
  checks,
  hasMedical,
  hasMechanic,
  selectedLabel,
  getStatusStyle,
  statusDot,
  dateTime,
  time,
}: Props) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">История осмотров</h3>
        <span className="text-right text-xs text-slate-400">{selectedLabel}</span>
      </div>
      {checks.length ? (
        <div className="divide-y divide-slate-200">
          {checks.map((check, idx) => {
            const showMedical = check.inspection_scope ? check.inspection_scope !== "mechanic" : hasMedical;
            const showMechanic = check.inspection_scope ? check.inspection_scope !== "medical" : hasMechanic;
            return (
            <div key={check.id || idx} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <span className="shrink-0 text-xs text-slate-500">
                  {dateTime(check.requested_at || check.created_at)}
                </span>
                <span
                  className={`max-w-[68%] rounded-full border px-2 py-0.5 text-right text-xs font-semibold leading-4 ${getStatusStyle?.(check.overall_status) || fallbackStyle(check.overall_status)}`}
                >
                  {getDisplayStatus(check)}
                </span>
              </div>
              <div
                className={`grid gap-3 text-xs ${showMedical && showMechanic ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}
              >
                {showMedical && (
                  <div className="flex items-start gap-2">
                    <i
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(check.medical_status)}`}
                    />
                    <div>
                      <span className="font-medium text-slate-700">Мед. осмотр</span>
                      {check.medical_date && (
                        <span className="ml-2 text-xs text-slate-500">{[time(check.medical_date), check.medical_examiner_name].filter(Boolean).join(" · ")}</span>
                      )}
                    </div>
                  </div>
                )}
                {showMechanic && (
                  <div className="flex items-start gap-2">
                    <i
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(check.mechanic_status)}`}
                    />
                    <div>
                      <span className="font-medium text-slate-700">Тех. контроль</span>
                      {check.mechanic_date && (
                        <span className="ml-2 text-xs text-slate-500">{[time(check.mechanic_date), check.mechanic_examiner_name].filter(Boolean).join(" · ")}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-100 bg-slate-50/60 py-8 text-center">
          <Clock size={20} className="text-slate-300" />
          <p className="text-xs text-slate-400">Нет данных об осмотрах за эту дату</p>
        </div>
      )}
    </div>
  );
}
