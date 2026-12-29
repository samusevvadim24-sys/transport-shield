"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { PAGE_SIZE, type JournalPage } from "@/lib/inspection-journal";
import { supabase } from "@/lib/supabase";
import { fetchInspectionsData } from "@/services/customer-tab.service";
import { fetchEmployeeInspections } from "@/services/employee.service";

type Filters = Parameters<typeof fetchInspectionsData>[0];

export function useJournalPage(
  role: "admin" | "medic" | "mechanic",
  { currentPage, statusFilter, startDateFilter, endDateFilter, search }: Filters,
  setCurrentPage: (page: number) => void,
) {
  const filters = useMemo(() => ({ currentPage, statusFilter, startDateFilter, endDateFilter, search }),
    [currentPage, statusFilter, startDateFilter, endDateFilter, search]);
  const [revision, reload] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<{
    role: typeof role; filters: Filters; revision: number; page: JournalPage | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    let missed = false;
    let timer: number | undefined;
    let fallback: number | undefined;
    const refresh = () => {
      if (!active) return;
      missed = document.hidden;
      if (!missed) reload();
    };
    const resume = () => { if (missed && !document.hidden) refresh(); };
    // Get the first snapshot after subscribing, or after 250 ms on a slow connection.
    const initial = window.setTimeout(refresh, 250);
    const name = role === "admin" ? "public:inspections" : `public:inspections:employee:${role}`;
    const channel = supabase.channel(name)
      .on("postgres_changes", { event: "*", schema: "public", table: "inspections" }, () => {
        if (!active || timer != null) return;
        timer = window.setTimeout(() => {
          timer = undefined;
          refresh();
        }, 200);
      })
      .subscribe((status) => {
        if (!active) return;
        window.clearTimeout(initial);
        if (status === "SUBSCRIBED") {
          window.clearInterval(fallback);
          fallback = undefined;
          refresh();
        } else if (fallback == null) {
          refresh();
          fallback = window.setInterval(refresh, 30_000);
        }
      });
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearTimeout(timer);
      window.clearInterval(fallback);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [role]);

  useEffect(() => {
    if (!revision) return;
    let current = true;
    let deadline: number | undefined;
    let timer: number | undefined;
    // The database sees all pages and statuses. Use its remaining duration so
    // that clock skew on a workstation cannot trigger a loop of early reads.
    const checkDeadline = () => {
      window.clearTimeout(timer);
      if (!current || document.hidden || deadline == null) return;
      const left = deadline - Date.now();
      if (left > 0) {
        timer = window.setTimeout(checkDeadline, Math.min(left, 2_147_483_647));
      } else {
        deadline = undefined;
        reload();
      }
    };
    const load = role === "admin" ? fetchInspectionsData : fetchEmployeeInspections;
    load(filters).then((page) => {
      if (!current) return;
      if (filters.currentPage > Math.max(1, Math.ceil(page.totalCount / PAGE_SIZE))) {
        setCurrentPage(1);
        return;
      }
      setResult({ role, filters, revision, page });
      const delay = page.refreshAfterMs;
      if (delay != null && Number.isFinite(delay) && delay > 0) {
        deadline = Date.now() + delay;
        document.addEventListener("visibilitychange", checkDeadline);
        window.addEventListener("pageshow", checkDeadline);
        checkDeadline();
      }
    }).catch(() => {
      if (current) setResult({ role, filters, revision, page: null });
    });
    return () => {
      current = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkDeadline);
      window.removeEventListener("pageshow", checkDeadline);
    };
  }, [role, filters, revision, setCurrentPage]);

  const snapshot = result?.role === role && result.filters === filters ? result : null;
  return {
    inspections: snapshot?.page?.inspections ?? [], statusCounts: snapshot?.page?.counts ?? {},
    totalRecords: snapshot?.page?.totalCount ?? 0, loading: snapshot?.revision !== revision,
    failed: snapshot?.revision === revision && !snapshot.page, reload,
  };
}
