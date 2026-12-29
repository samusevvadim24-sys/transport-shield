"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { isSameDay, toISO } from "@/app/utils/dates";
import type { CheckData } from "../types";
import CustomerOperations, { type CustomerOperationsProps } from "./CustomerOperations";

interface Props {
  today: Date;
  selectedDate: Date;
  checks: CheckData[];
  setSelectedDate: (date: Date) => void;
  operations: CustomerOperationsProps;
}

export default function CustomerSidebar({ today, selectedDate, checks, setSelectedDate, operations }: Props) {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();
  const lastDay = isCurrentMonth ? today.getDate() : new Date(year, month + 1, 0).getDate();
  const firstDayOffset = (new Date(year, month, 1).getDay() + 6) % 7;
  const inspectionDates = new Set(checks.map((c) => c.dateISO));
  function changeMonth(delta: number) {
    const day = Math.min(selectedDate.getDate(), new Date(year, month + delta + 1, 0).getDate());
    const date = new Date(year, month + delta, day);
    setSelectedDate(date > today ? today : date);
  }
  const navClass = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-slate-100 active:scale-95 disabled:opacity-30";
  return (
    <div className="min-w-0 w-full">
      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Предыдущий месяц" title="Предыдущий месяц" onClick={() => changeMonth(-1)} className={navClass}><ChevronLeft size={18}/></button>
          <div className="min-w-0 truncate text-center text-sm font-bold capitalize">{operations.monthLabel}</div>
          <button type="button" aria-label="Следующий месяц" title="Следующий месяц" onClick={() => changeMonth(1)} disabled={isCurrentMonth} className={navClass}><ChevronRight size={18}/></button>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-bold uppercase text-slate-400 sm:mt-5">
          {["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map((day) => <div key={day}>{day}</div>)}
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1">
          {Array.from({ length: firstDayOffset }, (_, i) => <div key={`empty-${i}`} aria-hidden="true" className="h-9" />)}
          {Array.from({ length: lastDay }, (_, index) => {
            const date = new Date(year, month, index + 1);
            const selected = isSameDay(date, selectedDate);
            const label = date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
            return (
              <button type="button" key={index} onClick={() => setSelectedDate(date)} aria-label={label} title={label}
                aria-pressed={selected} className={`relative h-9 min-w-0 rounded-lg text-xs font-semibold transition-colors ${selected ? "bg-[var(--ink)] text-white" : "hover:bg-slate-100 active:bg-slate-200"}`}>
                {index + 1}
                {inspectionDates.has(toISO(date)) && <span aria-hidden="true" className={`absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${selected ? "bg-emerald-300" : "bg-emerald-500"}`} />}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => setSelectedDate(today)} className="mt-4 h-10 w-full rounded-xl bg-slate-50 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 active:bg-slate-200">Сегодня</button>
      </div>
      <div className="mt-4 hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:block">
        <h3 className="text-lg font-bold">Списания и возвраты</h3>
        <CustomerOperations {...operations} />
      </div>
    </div>
  );
}
