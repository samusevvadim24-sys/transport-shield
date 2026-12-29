"use client";

import { Notice } from "../Modal";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthService } from "@/services/auth.service";
import { DriverDashboardService, type DriverCheck, type DriverData } from "@/services/driver-dashboard.service";
import { Wait, LogoutButton } from "../Desk";
import DriverHeader from "./components/DriverHeader";
import DriverCalendar from "./components/DriverCalendar";
import DriverActionBlock from "./components/DriverActionBlock";
import DriverHistory from "./components/DriverHistory";
import DriverSidebar from "./components/DriverSidebar";
import DriverWarnings, { DocWarning } from "./components/DriverWarnings";
import { cooldownDeadline, currentCheck, getDisplayStatus, getStatusDot, remainingCooldown, requestDeadline } from "./utils";
import { daysUntil, formatCalendarDate, formatMinskDateTime, minskDay, minskTimestamp } from "@/lib/minsk-time";
import { isSameDay, toISO } from "@/app/utils/dates";
import { useMinskToday } from "../useMinskToday";
import { useInspectionClock } from "../InspectionWait";

export default function DriverPage() {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [driver, setDriver] = useState<DriverData | null>(null);
  const [loadingDriver, setLoadingDriver] = useState(true);
  const [profileFailed, setProfileFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [allChecks, setAllChecks] = useState<DriverCheck[] | null>(null);
  const [checksFailed, setChecksFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const today = useMinskToday();
  const [pickedDate, setPickedDate] = useState<Date | null>(null);
  const [pickedMonth, setPickedMonth] = useState<Date | null>(null);
  const selectedDate = pickedDate ?? today;
  const viewDate = pickedMonth ?? today;
  const scope = driver?.inspection_scope ?? "both";
  const hasMedical = scope === "both" || scope === "medical";
  const hasMechanic = scope === "both" || scope === "mechanic";
  const daysLeft = useCallback((value: string) => daysUntil(value, toISO(today)), [today]);
  const currentWarnings = useMemo<DocWarning[]>(() => {
    if (!driver) return [];
    const docs = [
      ["Водительское удостоверение", driver.license_expiry],
      ["Медицинская справка", driver.medical_expiry],
      ["Техосмотр", driver.tech_inspection_expiry],
      ["Страховка", driver.insurance_expiry],
    ] as const;
    return docs.flatMap(([name, value]) => {
      const left = daysLeft(value);
      return left !== null && left <= 3
        ? [{ name, date: formatCalendarDate(value) || value, daysLeft: left, expired: left < 0 }]
        : [];
    });
  }, [driver, daysLeft]);
  const hasExpiredDocs = currentWarnings.some((w) => w.expired);
  useEffect(() => {
    let active = true;
    const initial = async () => {
      try {
        const session = await AuthService.getServerSession();
        if (!session || session.role !== "driver") {
          if (active) router.replace("/login");
          return;
        }
        const data = await DriverDashboardService.getDriver(session);
        if (active) setDriver(data);
      } catch (e) {
        console.error("Ошибка загрузки водителя:", e);
        if (active) setProfileFailed(true);
      } finally {
        if (active) setLoadingDriver(false);
      }
    };
    void initial();
    return () => {
      active = false;
    };
  }, [router]);
  const refreshChecks = useCallback(async () => {
    if (!driver) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      const rows = await DriverDashboardService.getChecks(driver.id, request.signal);
      if (request.signal.aborted) return;
      setAllChecks(rows);
      setChecksFailed(false);
    } catch (error) {
      if (request.signal.aborted) return;
      console.error("Ошибка загрузки осмотров:", error);
      setChecksFailed(true);
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, [driver]);
  useEffect(() => {
    if (!driver) return;
    const unsubscribe = DriverDashboardService.subscribeToChecks(driver.id, refreshChecks);
    return () => {
      pending.current?.abort();
      unsubscribe();
    };
  }, [driver, refreshChecks]);

  // The query returns newest first. Only a single active request is allowed.
  const latest = allChecks?.[0] ?? null;
  const deadline = latest && requestDeadline(latest);
  const now = useInspectionClock(deadline ?? cooldownDeadline(latest), deadline == null);
  const latestCheck = latest && currentCheck(latest, now);
  const timeRemaining = remainingCooldown(latestCheck, now);
  const summonCheck = latestCheck?.overall_status === "Явиться" && latestCheck.summon && !latestCheck.summon_acknowledged
    ? latestCheck : null;
  const { monthChecks, selectedDateChecks } = useMemo(() => {
    const target = toISO(selectedDate);
    const monthChecks: Record<string, number> = {};
    const selectedDateChecks: DriverCheck[] = [];
    for (const check of allChecks ?? []) {
      const day = minskDay(check.requested_at || check.created_at);
      monthChecks[day] = (monthChecks[day] || 0) + 1;
      if (day === target) selectedDateChecks.push(currentCheck(check, now));
    }
    return { monthChecks, selectedDateChecks };
  }, [allChecks, selectedDate, now]);

  function applyAction(update: (rows: DriverCheck[]) => DriverCheck[]) {
    // A read started before this write can still contain the old request or acknowledgement.
    if (pending.current) void refreshChecks();
    setAllChecks((rows) => update(rows ?? []));
    setChecksFailed(false);
  }

  const requestInspection = async () => {
    if (!driver || !allChecks || checksFailed || isSubmitting || hasExpiredDocs || timeRemaining !== 0) return;
    setIsSubmitting(true);
    try {
      const created = await DriverDashboardService.createInspection(driver.id);
      applyAction((rows) => rows.some((row) => row.id === created.id) ? rows : [created, ...rows]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось отправить заявку. Попробуйте снова.");
      void refreshChecks();
    } finally {
      setIsSubmitting(false);
    }
  };
  const selectedLabel = selectedDate.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const handleLogout = async () => {
    await AuthService.logout();
    router.replace("/login");
  };
  const handleAcknowledgeSummon = async (id: number) => {
    if (!driver || isSubmitting || (deadline != null && Date.now() >= deadline)) return;
    setIsSubmitting(true);
    try {
      await DriverDashboardService.acknowledgeSummon(driver.id, id);
      applyAction((rows) => rows.map((row) => row.id === id && row.overall_status === "Явиться"
        ? { ...row, summon_acknowledged: true } : row));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось подтвердить вызов");
      void refreshChecks();
    } finally {
      setIsSubmitting(false);
    }
  };
  if (loadingDriver) return <Wait full>Загрузка данных водителя…</Wait>;
  if (profileFailed) return <div role="alert" className="wait whole">Не удалось загрузить данные водителя.
    <button className="pill" onClick={() => window.location.reload()}>Повторить</button></div>;
  if (!driver)
    return (
      <div role="alert" className="wait whole">
        <h2>Водитель не найден</h2>
        <p>Уточните данные у администратора пункта.</p>
        <LogoutButton logout={handleLogout} className="pill solid">
          Вернуться к входу
        </LogoutButton>
      </div>
    );
  return (
    <div className="personal">
      {notice && <Notice message={notice} onClose={() => setNotice("")} />}
      <DriverHeader name={driver.name} onMenuOpen={() => setIsMobileMenuOpen(true)} onLogout={handleLogout} />
      <main className="frame space-y-5">
        <div>
          <h1 className="headline">{driver.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {driver.customerName} · Таб. № <span className="font-mono font-medium">{driver.driver_id}</span>
          </p>
        </div>
        {summonCheck && !checksFailed && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
            <span className="mt-0.5 text-amber-600">!</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-800">
                Вас вызывают на пункт предрейсового осмотра
              </p>
              <p className="mt-0.5 text-xs leading-5 text-amber-700">
                {getDisplayStatus(summonCheck)}
              </p>
              <button
                disabled={isSubmitting}
                onClick={() => handleAcknowledgeSummon(summonCheck.id)}
                className="mt-3 rounded-lg bg-amber-200 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-300"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
        <DriverWarnings driver={driver} warnings={currentWarnings} />
        <div className="role-grid">
          <DriverSidebar
            driver={driver}
            isOpen={isMobileMenuOpen}
            onClose={() => setIsMobileMenuOpen(false)}
            daysLeft={daysLeft}
          />
          <div className="schedule">
            <DriverCalendar
              viewDate={viewDate}
              selectedDate={selectedDate}
              today={today}
              monthChecks={monthChecks}
              onDateSelect={(date) => setPickedDate(isSameDay(date, today) ? null : date)}
              onPrev={() => setPickedMonth(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))}
              onNext={() => {
                const next = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
                setPickedMonth(next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth() ? null : next);
              }}
            />
            {checksFailed ? (
              <div role="alert" className="wait">Не удалось загрузить осмотры.
                <button className="pill" onClick={refreshChecks}>Повторить</button>
              </div>
            ) : !allChecks ? <Wait>Загрузка осмотров…</Wait> : isSameDay(selectedDate, today) && (
              <DriverActionBlock
                latestCheck={latestCheck}
                hasExpiredDocs={hasExpiredDocs}
                timeRemaining={timeRemaining}
                isSubmitting={isSubmitting}
                onRequest={requestInspection}
              />
            )}
            {allChecks && !checksFailed && <DriverHistory
              checks={selectedDateChecks}
              hasMedical={hasMedical}
              hasMechanic={hasMechanic}
              selectedLabel={selectedLabel}
              statusDot={getStatusDot}
              dateTime={formatMinskDateTime}
              time={(value) => minskTimestamp(value)?.time ?? "—"}
            />}
          </div>
        </div>
      </main>
    </div>
  );
}
