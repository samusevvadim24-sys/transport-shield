"use client";

import { useCallback, useState } from "react";
import { toISO } from "@/app/utils/dates";
import { useMinskToday } from "./useMinskToday";

type QuickPeriod = "today" | "week" | "month";
type Range = { start: string; end: string };

function rangeFor(period: QuickPeriod, today: Date): Range {
  const year = today.getFullYear();
  const month = today.getMonth();
  if (period === "month") {
    return { start: toISO(new Date(year, month, 1)), end: toISO(new Date(year, month + 1, 0)) };
  }
  if (period === "week") {
    const monday = today.getDate() - (today.getDay() + 6) % 7;
    return { start: toISO(new Date(year, month, monday)), end: toISO(new Date(year, month, monday + 6)) };
  }
  return { start: toISO(today), end: toISO(today) };
}

export function useJournalPeriod() {
  const todayDateObj = useMinskToday();
  const [selection, setSelection] = useState<QuickPeriod | Range>({ start: "", end: "" });
  const [startPickerOpen, setStartPickerOpen] = useState(false);
  const [endPickerOpen, setEndPickerOpen] = useState(false);
  const activeQuickPeriod = typeof selection === "string" ? selection : null;
  const { start, end } = typeof selection === "string" ? rangeFor(selection, todayDateObj) : selection;

  // The first request after midnight must already use page one if the range changed.
  const [position, setPosition] = useState<(Range & { page: number }) | null>(null);
  const currentPage = position?.start === start && position.end === end ? position.page : 1;
  const setCurrentPage = useCallback((page: number) => setPosition({ start, end, page }), [start, end]);

  function selectPeriod(next: QuickPeriod | Range) {
    setSelection(next);
    setPosition(null);
    setStartPickerOpen(false);
    setEndPickerOpen(false);
  }

  return {
    todayDateObj, currentPage, setCurrentPage, startDateFilter: start, endDateFilter: end,
    startPickerOpen, setStartPickerOpen, endPickerOpen, setEndPickerOpen, activeQuickPeriod, selectPeriod,
    handleSelectToday: () => selectPeriod("today"),
    handleSelectCurrentWeek: () => selectPeriod("week"),
    handleSelectCurrentMonth: () => selectPeriod("month"),
  };
}
