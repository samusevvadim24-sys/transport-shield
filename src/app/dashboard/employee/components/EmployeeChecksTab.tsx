/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { Notice } from "../../Modal";
import { JournalTools } from "../../admin/components/ui/MobileTools";
import { useEffect, useMemo, useRef, useState } from "react";
import { X, Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import type { Inspection } from "@/types/database.types";
import { CheckRow } from "../../admin/components/ui/CheckRow";
import { CheckCard } from "../../admin/components/ui/CheckCard";
import InspectionResultModal from "../../admin/components/ui/InspectionResultModal";
import { supabase } from "@/lib/supabase";
import { Pager, Query, ResetFilters, Wait } from "../../Desk";
import {
  toISO,
  fromISO,
  formatDisplayDate,
  formatMonthLabel,
  getMonthMatrix,
  isSameDay,
} from "../../../utils/dates";
import { WEEKDAYS_RU } from "../../../utils/constants";
import { PAGE_SIZE } from "@/services/customer-tab.service";
import { fetchEmployeeInspections, type EmployeeJournalCounts } from "@/services/employee.service";

interface EmployeeChecksTabProps {
  role: "medic" | "mechanic";
  pointId: number;
}

export default function EmployeeChecksTab({ role, pointId }: EmployeeChecksTabProps) {
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("Все");

  const [currentPage, setCurrentPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  useEffect(() => {
    if (query === search) return;
    const timer = setTimeout(() => {
      setSearch(query);
      setCurrentPage(1);
    }, 240);
    return () => clearTimeout(timer);
  }, [query, search]);

  const [statusCounts, setStatusCounts] = useState<EmployeeJournalCounts>({
    Все: 0,
    Допущен: 0,
    "Не допущен": 0,
    Ожидание: 0,
    Явиться: 0,
    Аннулирован: 0,
  });

  const [startDateFilter, setStartDateFilter] = useState<string>("");
  const [endDateFilter, setEndDateFilter] = useState<string>("");
  const [activeQuickPeriod, setActiveQuickPeriod] = useState<"today" | "week" | "month" | null>(null);

  const [startPickerOpen, setStartPickerOpen] = useState(false);
  const [endPickerOpen, setEndPickerOpen] = useState(false);

  const [startCursor, setStartCursor] = useState(() =>
    startDateFilter ? fromISO(startDateFilter) : new Date(),
  );
  const [endCursor, setEndCursor] = useState(() => (endDateFilter ? fromISO(endDateFilter) : new Date()));

  const startPickerRef = useRef<HTMLDivElement>(null);
  const endPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: Event) {
      if (startPickerRef.current && !startPickerRef.current.contains(e.target as Node)) {
        setStartPickerOpen(false);
      }
      if (endPickerRef.current && !endPickerRef.current.contains(e.target as Node)) {
        setEndPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const startWeeks = useMemo(
    () => getMonthMatrix(startCursor.getFullYear(), startCursor.getMonth()),
    [startCursor],
  );
  const endWeeks = useMemo(() => getMonthMatrix(endCursor.getFullYear(), endCursor.getMonth()), [endCursor]);

  const selectedStartDate = startDateFilter ? fromISO(startDateFilter) : null;
  const selectedEndDate = endDateFilter ? fromISO(endDateFilter) : null;
  const todayDateObj = new Date();

  function resetFilters() {
    setQuery("");
    setSearch("");
    setStatusFilter("Все");
    setStartDateFilter("");
    setEndDateFilter("");
    setActiveQuickPeriod(null);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
    setOpened(null);
    setCurrentPage(1);
  }

  const handleSelectToday = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const todayStr = `${year}-${month}-${day}`;

    setStartDateFilter(todayStr);
    setEndDateFilter(todayStr);
    setActiveQuickPeriod("today");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const handleSelectCurrentWeek = () => {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const distanceToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

    const monday = new Date(now);
    monday.setDate(now.getDate() + distanceToMonday);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    setStartDateFilter(toISO(monday));
    setEndDateFilter(toISO(sunday));
    setActiveQuickPeriod("week");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const handleSelectCurrentMonth = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    setStartDateFilter(toISO(firstDay));
    setEndDateFilter(toISO(lastDay));
    setActiveQuickPeriod("month");
    setCurrentPage(1);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  };

  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [resultModal, setResultModal] = useState<{ inspection: Inspection } | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailed(false);
    fetchEmployeeInspections({ currentPage, statusFilter, startDateFilter, endDateFilter, search })
      .then(({ inspections: data, totalCount, counts }) => {
        if (!current) return;
        setInspections(data);
        setTotalRecords(totalCount);
        setStatusCounts(counts);
        if (currentPage > Math.max(1, Math.ceil(totalCount / PAGE_SIZE))) setCurrentPage(1);
      })
      .catch(() => {
        if (current) setFailed(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [currentPage, statusFilter, startDateFilter, endDateFilter, search, revision]);

  useEffect(() => {
    let timer: number | undefined;
    const channel = supabase
      .channel(`public:inspections:employee:${role}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inspections" }, () => {
        if (timer !== undefined) return;
        timer = window.setTimeout(() => {
          timer = undefined;
          reload((n) => n + 1);
        }, 200);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [role]);

  useEffect(() => {
    setOpened(null);
  }, [currentPage, search, statusFilter, startDateFilter, endDateFilter]);

  const handleResultSaved = (message: string) => {
    setResultModal(null);
    setNotice(message);
    reload((n) => n + 1);
  };

  const handleResultConflict = (message: string) => {
    setResultModal(null);
    setNotice(message);
    reload((n) => n + 1);
  };

  const active = failed ? undefined : inspections.find((i) => i.docId === opened);
  const labels: [keyof EmployeeJournalCounts, string][] = [
    ["Все", "Всего"],
    ["Допущен", "Допущены"],
    ["Ожидание", "Ожидают"],
    ["Явиться", "Явиться"],
    ["Не допущен", "Не допущены"],
    ["Аннулирован", "Аннулированы"],
  ];

  return (
    <div className="journal" data-split={!!active}>
      {notice && <Notice message={notice} onClose={() => setNotice("")} />}
      <div className="min-w-0">
        <div className="metrics" aria-label="Фильтр по статусу">
          {labels.map(([status, label]) => (
            <button
              key={status}
              aria-pressed={statusFilter === status}
              onClick={() => {
                setStatusFilter(status);
                setCurrentPage(1);
              }}
            >
              {status !== "Все" && <i className="dot" data-value={status} />}
              {label} <b>{statusCounts[status] ?? 0}</b>
            </button>
          ))}
        </div>
        <div className="tools journal-tools">
          <Query value={query} onChange={setQuery} hint="ФИО, госномер или ВУ" />
          <JournalTools
            start={startDateFilter}
            end={endDateFilter}
            apply={({ start, end }) => {
              setStartDateFilter(start);
              setEndDateFilter(end);
              setActiveQuickPeriod(null);
              setCurrentPage(1);
              setStartPickerOpen(false);
              setEndPickerOpen(false);
            }}
            today={handleSelectToday}
            week={handleSelectCurrentWeek}
            month={handleSelectCurrentMonth}
            progress=""
          />
          <details
            className="pop"
            name="journal-choices"
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
          >
            <summary className="pill">
              <CalendarIcon size={18} />
              {!startDateFilter && !endDateFilter
                ? "Все даты"
                : startDateFilter === endDateFilter
                  ? formatDisplayDate(startDateFilter)
                  : `${startDateFilter ? formatDisplayDate(startDateFilter) : "…"} — ${endDateFilter ? formatDisplayDate(endDateFilter) : "…"}`}
            </summary>
            <div className="period">
              <div className="flex items-center justify-between sm:justify-start gap-1 shrink-0 relative">
                <div className="relative flex-1 sm:flex-initial" ref={startPickerRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!startPickerOpen)
                        setStartCursor(startDateFilter ? fromISO(startDateFilter) : new Date());
                      setStartPickerOpen((o) => !o);
                    }}
                    className={`w-full sm:w-auto flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors hover:bg-slate-100 border border-slate-200 ${
                      startDateFilter ? "text-[var(--ink)] font-semibold" : "text-slate-500"
                    }`}
                  >
                    <CalendarIcon size={14} className="text-slate-400 shrink-0" />
                    <span className="truncate">
                      {startDateFilter ? formatDisplayDate(startDateFilter) : "Дата с"}
                    </span>
                  </button>

                  {startPickerOpen && (
                    <div className="absolute left-0 top-full z-50 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          aria-label="Предыдущий месяц начала периода" title="Предыдущий месяц начала периода"
                          onClick={() =>
                            setStartCursor(new Date(startCursor.getFullYear(), startCursor.getMonth() - 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="text-sm font-medium text-slate-800">
                          {formatMonthLabel(startCursor)}
                        </span>
                        <button
                          type="button"
                          aria-label="Следующий месяц начала периода" title="Следующий месяц начала периода"
                          onClick={() =>
                            setStartCursor(new Date(startCursor.getFullYear(), startCursor.getMonth() + 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-0.5 text-center text-xs font-medium text-slate-400">
                        {WEEKDAYS_RU.map((d: string) => (
                          <div key={d} className="py-1">
                            {d}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-0.5">
                        {startWeeks.map((week, wi) =>
                          week.map((day, di) => {
                            if (!day) return <div key={`${wi}-${di}`} />;
                            const selected = isSameDay(day, selectedStartDate);
                            const isToday = isSameDay(day, todayDateObj);
                            return (
                              <button
                                type="button"
                                key={`${wi}-${di}`}
                                onClick={() => {
                                  setStartDateFilter(toISO(day));
                                  setCurrentPage(1);
                                  setActiveQuickPeriod(null);
                                  setStartPickerOpen(false);
                                }}
                                className={`cursor-pointer aspect-square rounded-md text-xs transition-colors ${
                                  selected
                                    ? "bg-[var(--ink)] font-semibold text-white"
                                    : isToday
                                      ? "bg-[var(--ink)]/10 text-[var(--ink)]"
                                      : "text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {day.getDate()}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <span className="text-slate-400 text-sm px-0.5">-</span>

                <div className="relative flex-1 sm:flex-initial" ref={endPickerRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!endPickerOpen) setEndCursor(endDateFilter ? fromISO(endDateFilter) : new Date());
                      setEndPickerOpen((o) => !o);
                    }}
                    className={`w-full sm:w-auto flex cursor-pointer items-center justify-center gap-1 rounded-lg bg-white px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors hover:bg-slate-100 border border-slate-200 ${
                      endDateFilter ? "text-[var(--ink)] font-semibold" : "text-slate-500"
                    }`}
                  >
                    <span className="truncate">
                      {endDateFilter ? formatDisplayDate(endDateFilter) : "Дата по"}
                    </span>
                  </button>

                  {endPickerOpen && (
                    <div className="absolute right-0 xl:right-auto xl:left-0 top-full z-50 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          aria-label="Предыдущий месяц конца периода" title="Предыдущий месяц конца периода"
                          onClick={() =>
                            setEndCursor(new Date(endCursor.getFullYear(), endCursor.getMonth() - 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="text-sm font-medium text-slate-800">
                          {formatMonthLabel(endCursor)}
                        </span>
                        <button
                          type="button"
                          aria-label="Следующий месяц конца периода" title="Следующий месяц конца периода"
                          onClick={() =>
                            setEndCursor(new Date(endCursor.getFullYear(), endCursor.getMonth() + 1, 1))
                          }
                          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-0.5 text-center text-xs font-medium text-slate-400">
                        {WEEKDAYS_RU.map((d: string) => (
                          <div key={d} className="py-1">
                            {d}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-0.5">
                        {endWeeks.map((week, wi) =>
                          week.map((day, di) => {
                            if (!day) return <div key={`${wi}-${di}`} />;
                            const selected = isSameDay(day, selectedEndDate);
                            const isToday = isSameDay(day, todayDateObj);
                            return (
                              <button
                                type="button"
                                key={`${wi}-${di}`}
                                onClick={() => {
                                  setEndDateFilter(toISO(day));
                                  setCurrentPage(1);
                                  setActiveQuickPeriod(null);
                                  setEndPickerOpen(false);
                                }}
                                className={`cursor-pointer aspect-square rounded-md text-xs transition-colors ${
                                  selected
                                    ? "bg-[var(--ink)] font-semibold text-white"
                                    : isToday
                                      ? "bg-[var(--ink)]/10 text-[var(--ink)]"
                                      : "text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {day.getDate()}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="hidden h-5 w-[1px] bg-slate-200 mx-0.5 sm:block" />

              <div className="flex items-center justify-between sm:justify-start gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleSelectToday}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "today"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Сегодня
                </button>
                <button
                  type="button"
                  onClick={handleSelectCurrentWeek}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "week"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Неделя
                </button>
                <button
                  type="button"
                  onClick={handleSelectCurrentMonth}
                  className={`flex-1 sm:flex-initial cursor-pointer rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors border text-center ${
                    activeQuickPeriod === "month"
                      ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Месяц
                </button>
                {(startDateFilter || endDateFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDateFilter("");
                      setEndDateFilter("");
                      setCurrentPage(1);
                      setActiveQuickPeriod(null);
                    }}
                    className="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    title="Сбросить даты" aria-label="Сбросить даты"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          </details>
          <ResetFilters
            active={Boolean(query || search || startDateFilter || endDateFilter || statusFilter !== "Все")}
            reset={resetFilters}
          />
        </div>
        <div aria-busy={loading}>
          {failed ? (
            <div className="wait" role="alert">
              Не удалось загрузить журнал
              <button className="pill" onClick={() => reload((n) => n + 1)}>
                Повторить
              </button>
            </div>
          ) : loading && !inspections.length ? (
            <Wait>Загрузка осмотров…</Wait>
          ) : !inspections.length ? (
            <p className="wait">Нет осмотров по выбранным условиям</p>
          ) : (
            <>
              <div className="entry captions">
                <span>Время</span>
                <span>Водитель / Заказчик</span>
                <span>Автомобиль</span>
                <span className="stage">Медик</span>
                <span className="stage">Механик</span>
                <span>Статус</span>
              </div>
              {inspections.map((item) => (
                <CheckRow
                  key={item.docId}
                  item={item}
                  selected={opened === item.docId}
                  open={() => setOpened(opened === item.docId ? null : item.docId)}
                />
              ))}
              <Pager
                page={currentPage}
                setPage={setCurrentPage}
                size={PAGE_SIZE}
                total={totalRecords}
                busy={loading}
              />
            </>
          )}
        </div>
      </div>
      {active && (
        <CheckCard
          key={active.docId}
          item={active}
          close={() => setOpened(null)}
          onComplete={() => setResultModal({ inspection: active })}
          employeeRole={role}
          employeePointId={pointId}
        />
      )}
      {resultModal && (
        <InspectionResultModal
          key={`employee-${resultModal.inspection.docId}-${resultModal.inspection.version ?? 0}`}
          isOpen
          inspection={resultModal.inspection}
          mode="complete"
          employeeRole={role}
          onClose={() => setResultModal(null)}
          onSaved={handleResultSaved}
          onConflict={handleResultConflict}
        />
      )}
    </div>
  );
}
