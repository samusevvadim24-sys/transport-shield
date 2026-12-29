"use client";

import { Query, Wait } from "../../Desk";
import { useMemo } from "react";
import { ChevronRight, Clock3, Stethoscope, Wrench } from "lucide-react";
import type { CustomerDriver } from "@/services/customer-dashboard.service";
import type { CheckData } from "../types";
import { tone } from "../types";

interface Props {
  drivers: CustomerDriver[];
  checks: CheckData[];
  checksLoading: boolean;
  search: string;
  formatted: string;
  setSearch: (value: string) => void;
  onSelectDriver: (driver: CustomerDriver) => void;
}

function getInspectionInfo(check: CheckData) {
  const completed = (s: string) => s === "Допущен" || s === "Не допущен";
  const hasMedical = check.inspection_scope !== "mechanic" && completed(check.medical_status);
  const hasMechanic = check.inspection_scope !== "medical" && completed(check.mechanic_status);

  if (hasMedical && hasMechanic) {
    return {
      label: "Мед. + мех.",
      icon: (
        <>
          <Stethoscope size={12} />
          <Wrench size={12} />
        </>
      ),
    };
  }
  if (hasMedical || check.inspection_scope === "medical") return { label: "Медосмотр", icon: <Stethoscope size={14} /> };
  if (hasMechanic || check.inspection_scope === "mechanic") return { label: "Техосмотр", icon: <Wrench size={14} /> };
  return { label: "Заявка", icon: <Clock3 size={14} /> };
}

function pluralize(count: number) {
  if (count % 10 === 1 && count % 100 !== 11) return "прохождение";
  if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) return "прохождения";
  return "прохождений";
}

export default function CustomerDriversGrid({
  drivers,
  checks,
  checksLoading,
  search,
  formatted,
  setSearch,
  onSelectDriver,
}: Props) {
  const groups = useMemo(() => {
    const byDriver = new Map<CheckData["driver_id"], CheckData[]>();
    for (const check of checks) {
      const list = byDriver.get(check.driver_id) ?? [];
      list.push(check);
      byDriver.set(check.driver_id, list);
    }
    for (const list of byDriver.values())
      list.sort((a, b) => Date.parse(b.requested_at) - Date.parse(a.requested_at));
    return byDriver;
  }, [checks]);
  const filtered = search.trim()
    ? drivers.filter((d) =>
        `${d.name} ${d.driver_id} ${d.car_brand} ${d.car_number}`
          .toLowerCase()
          .includes(search.toLowerCase().trim()),
      )
    : drivers;

  return (
    <div>
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold">Водители</h2>
          <p className="mt-1 text-sm text-slate-500">Результаты осмотров на {formatted}</p>
        </div>
        <Query value={search} onChange={setSearch} hint="Водитель или автомобиль" />
      </div>
      {checksLoading ? (
        <Wait>Загрузка результатов…</Wait>
      ) : filtered.length === 0 ? (
        <div className="wait">Водители не найдены</div>
      ) : (
        <div className="roster">
          {filtered.map((d) => {
            const ds = groups.get(d.id) ?? [];
            const visibleChecks = ds.slice(0, 3);
            const last = ds[0];
            const hiddenCount = Math.max(0, ds.length - visibleChecks.length);

            return (
              <button type="button" key={d.id} onClick={() => onSelectDriver(d)} className="roster-line">
                <div className="min-w-0">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-base font-bold">{d.name || "Без имени"}</div>
                      {d.archived && <span className="text-xs text-slate-500">Архив</span>}
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                        {d.car_brand || "Автомобиль"}
                        {d.car_number ? ` • ${d.car_number}` : ""}
                        {d.driver_id && <span>· № {d.driver_id}</span>}
                      </div>
                    </div>
                    <ChevronRight
                      size={17}
                      className="mt-1 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500"
                    />
                  </div>
                </div>

                {last ? (
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Прохождения
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                        {ds.length} {pluralize(ds.length)}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {visibleChecks.map((check) => {
                        const info = getInspectionInfo(check);
                        return (
                          <div
                            key={check.id}
                            className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5"
                          >
                            <div className="flex w-11 shrink-0 items-center gap-1 text-xs font-semibold text-slate-500">
                              <Clock3 size={12} />
                              {check.time}
                            </div>
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center gap-0.5 rounded-lg bg-white text-slate-500 shadow-sm">
                                {info.icon}
                              </span>
                              <span className="truncate text-xs font-medium text-slate-700">{info.label}</span>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-1 text-xs font-medium ${tone(check.overall_status)}`}
                            >
                              {check.overall_status}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {hiddenCount > 0 && (
                      <div className="pt-2 px-1 text-xs font-medium text-slate-400">
                        + ещё {hiddenCount} {pluralize(hiddenCount)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-400">
                    За выбранную дату осмотр не зарегистрирован.
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
