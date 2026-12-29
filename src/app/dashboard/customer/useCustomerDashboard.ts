import { useEffect, useEffectEvent, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CustomerDashboardService as service } from "@/services/customer-dashboard.service";
import { checkData } from "./types";
import { useCurrentChecks } from "../InspectionWait";

type ListState<T> = { month: string; data: T[] | null; failed: boolean };

function useList<T>(id: number, month: string, ready: boolean, load: (id: number, month: string, signal: AbortSignal) => Promise<T[]>) {
  const [result, setResult] = useState<ListState<T> | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    load(id, month, signal).then((data) => {
      if (!signal.aborted) setResult({ month, data, failed: false });
    }).catch((error) => {
      if (signal.aborted) return;
      console.error("Ошибка загрузки данных заказчика:", error);
      setResult({ month, data: null, failed: true });
    });
    return () => controller.abort();
  }, [id, month, ready, load, revision]);
  const current = result?.month === month ? result : null;
  return { data: current?.data ?? null, failed: !!current?.failed, reload: () => setRevision((v) => v + 1) };
}

const roster = (id: number, _month: string, signal: AbortSignal) => service.getDrivers(id, signal);
const inspections = async (id: number, month: string, signal: AbortSignal) =>
  (await service.getInspections(id, month, signal)).map(checkData);

export function useCustomerDashboard(id: number, month: string) {
  const [ready, setReady] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const drivers = useList(id, "", ready, roster);
  const checks = useList(id, month, ready, inspections);
  const current = useCurrentChecks(checks.data);
  const history = useList(id, month, ready, service.getBalanceTransactions);

  // Read the latest selection without recreating the Realtime channel on each navigation.
  const refresh = useEffectEvent((rosterChanged: boolean, months: Set<string>, moneyChanged: boolean) => {
    if (rosterChanged) drivers.reload();
    if (rosterChanged || months.has(month)) checks.reload();
    if (moneyChanged) history.reload();
  });
  useEffect(() => {
    let active = true;
    let rosterChanged = false;
    let moneyChanged = false;
    let balanceVersion = 0;
    let lastBalance: number | null = null;
    let timer: number | undefined;
    let fallback: number | undefined;
    const months = new Set<string>();
    const flushSoon = () => {
      if (!active || timer != null || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        if (document.hidden) return;
        refresh(rosterChanged, months, moneyChanged);
        rosterChanged = moneyChanged = false;
        months.clear();
      }, 200);
    };
    let started = false;
    const recover = async () => {
      if (!active || document.hidden) return;
      if (started) {
        rosterChanged = moneyChanged = true;
        flushSoon();
      } else {
        started = true;
        setReady(true);
      }
      const version = ++balanceVersion;
      const { data, error } = await supabase.from("customers").select("balance").eq("id", id).maybeSingle();
      if (!active || version !== balanceVersion) return;
      if (error || !data) setBalance(null);
      else setBalance(lastBalance = Number(data.balance));
    };
    // Take the first snapshot after subscription, closing the gap between loading
    // the profile and receiving updates. A slow socket must not block the page.
    const initial = window.setTimeout(recover, 250);
    const channel = supabase.channel(`customer-dashboard-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_dashboard_updates", filter: `customer_id=eq.${id}` }, ({ new: row }) => {
        if (!("customer_id" in row) || row.customer_id !== id) return;
        if (row.inspection_month) months.add(row.inspection_month);
        else rosterChanged = true;
        flushSoon();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "customers", filter: `id=eq.${id}` }, ({ new: row }) => {
        if (!active || row.id !== id || row.balance == null) return;
        balanceVersion++;
        const value = Number(row.balance);
        setBalance(value);
        if (value === lastBalance) return;
        lastBalance = value;
        moneyChanged = true;
        flushSoon();
      })
      .subscribe((status) => {
        if (!active) return;
        window.clearTimeout(initial);
        if (status === "SUBSCRIBED") {
          void recover();
          window.clearInterval(fallback);
          fallback = undefined;
        } else if (fallback == null) {
          // Poll only during a connection failure and only in the foreground.
          if (!started) void recover();
          fallback = window.setInterval(recover, 60_000);
        }
      });
    window.addEventListener("online", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearTimeout(timer);
      window.clearInterval(fallback);
      window.removeEventListener("online", recover);
      document.removeEventListener("visibilitychange", recover);
      void supabase.removeChannel(channel);
    };
  }, [id]);
  return { balance, drivers, checks: { ...checks, data: current }, history };
}
