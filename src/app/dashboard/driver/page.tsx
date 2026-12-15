/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { Notice } from "../Modal";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthService } from "@/services/auth.service";
import { DriverDashboardService, DriverData } from "@/services/driver-dashboard.service";
import { Wait } from "../Desk";
import DriverHeader from "./components/DriverHeader";
import DriverCalendar from "./components/DriverCalendar";
import DriverActionBlock from "./components/DriverActionBlock";
import DriverHistory from "./components/DriverHistory";
import DriverSidebar from "./components/DriverSidebar";
import DriverWarnings, { DocWarning } from "./components/DriverWarnings";
import { getDisplayStatus, getStatusDot, getStatusStyle } from "./utils";

const parseDate = (value: any): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return value;
  const str = String(value).trim();
  if (/^\d{2}\.\d{2}\.\d{4}/.test(str)) {
    const [day, month, year] = str.split(/[.\s:]/);
    return new Date(Number(year), Number(month) - 1, Number(day));
  }
  const date = new Date(str);
  return Number.isNaN(date.getTime()) ? null : date;
};
export default function DriverPage() {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [driver, setDriver] = useState<DriverData | null>(null);
  const [loadingDriver, setLoadingDriver] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [latestCheck, setLatestCheck] = useState<any>(null);
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [selectedDateChecks, setSelectedDateChecks] = useState<any[]>([]);
  const [monthChecks, setMonthChecks] = useState<Record<string, number>>({});
  const [allChecks, setAllChecks] = useState<any[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [summonCheck, setSummonCheck] = useState<any>(null);
  const [inspectionAddress, setInspectionAddress] = useState("");
  const today = useMemo(() => new Date(), []);
  const [selectedDate, setSelectedDate] = useState(today);
  const [viewDate, setViewDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const scope = String((driver as any)?.inspection_scope || "both").toLowerCase();
  const hasMedical = scope === "both" || scope === "medical";
  const hasMechanic = scope === "both" || scope === "mechanic";
  const iso = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const daysLeft = useCallback(
    (value: any) => {
      const date = parseDate(value);
      if (!date) return null;
      const a = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      const b = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
      return Math.ceil((b - a) / 86400000);
    },
    [today],
  );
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
        ? [{ name, date: String(value), daysLeft: left, expired: left < 0 }]
        : [];
    });
  }, [driver, daysLeft]);
  const hasExpiredDocs = currentWarnings.some((w) => w.expired);
  const completionTime = useCallback(
    (check: any) => {
      if (check.completed_at) {
        const completed = new Date(check.completed_at).getTime();
        if (Number.isFinite(completed)) return completed;
      }
      const values = [
        hasMedical && check.medical_date ? new Date(check.medical_date).getTime() : 0,
        hasMechanic && check.mechanic_date ? new Date(check.mechanic_date).getTime() : 0,
      ].filter(Number.isFinite);
      const max = Math.max(...values, 0);
      if (max > 0) return max;
      const requested = new Date(check.requested_at || check.created_at || 0).getTime();
      return Number.isFinite(requested) ? requested : Date.now();
    },
    [hasMedical, hasMechanic],
  );
  useEffect(() => {
    let active = true;
    const initial = async () => {
      try {
        const session = await AuthService.getServerSession();
        if (!session || session.role !== "driver") {
          if (active) router.replace("/login");
          return;
        }
        const data = await DriverDashboardService.getDriverByNumber(session.login);
        if (active) setDriver(data);
      } catch (e) {
        console.error("Ошибка загрузки водителя:", e);
        if (active) router.replace("/login");
      } finally {
        if (active) setLoadingDriver(false);
      }
    };
    void initial();
    return () => {
      active = false;
    };
  }, [router]);
  useEffect(() => {
    if (!driver) return;
    const unsubscribe = DriverDashboardService.subscribeToChecks(driver.id, (inspections) =>
      setAllChecks(inspections),
    );
    return unsubscribe;
  }, [driver]);
  useEffect(() => {
    if (!driver) return;
    const unsubscribe = DriverDashboardService.subscribeToSettings(driver.inspection_point_id, (set) =>
      setInspectionAddress(String(set.inspection_point_address || "").trim()),
    );
    return unsubscribe;
  }, [driver]);
  useEffect(() => {
    const target = iso(selectedDate);
    const selected = allChecks
      .filter((check) => iso(new Date(check.requested_at || check.created_at)) === target)
      .sort(
        (a, b) =>
          new Date(b.requested_at || b.created_at).getTime() -
          new Date(a.requested_at || a.created_at).getTime(),
      );
    const counts: Record<string, number> = {};
    let latest: any = null;
    let maxTime = 0;
    let summon: any = null;
    for (const check of allChecks) {
      const date = new Date(check.requested_at || check.created_at);
      if (Number.isNaN(date.getTime())) continue;
      const key = iso(date);
      counts[key] = (counts[key] || 0) + 1;
      if (date.getTime() > maxTime) {
        maxTime = date.getTime();
        latest = check;
      }
      if (check.summon === true && !check.summon_acknowledged) summon = check;
    }
    setSelectedDateChecks(selected);
    setMonthChecks(counts);
    setLatestCheck(latest);
    setSummonCheck(summon);
  }, [allChecks, selectedDate]);
  useEffect(() => {
    if (!latestCheck || latestCheck.overall_status === "Просрочен") {
      setTimeRemaining(0);
      return;
    }
    const status = latestCheck.overall_status;
    if (status === "Ожидание" || status === "Явиться") {
      setTimeRemaining(null);
      return;
    }
    const update = () => {
      const completedAt = completionTime(latestCheck);
      const left = Math.max(0, 12 * 60 * 60 * 1000 - (Date.now() - completedAt));
      setTimeRemaining(left);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [latestCheck, completionTime]);
  const requestInspection = async () => {
    if (!driver || hasExpiredDocs || timeRemaining !== 0) return;
    setIsSubmitting(true);
    try {
      await DriverDashboardService.createInspection(driver.id);
    } catch (error) {
      console.error("Ошибка при отправке запроса:", error);
      setNotice("Произошла ошибка при отправке запроса. Пожалуйста, попробуйте снова");
    } finally {
      setIsSubmitting(false);
    }
  };
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const dateTime = (v?: string) =>
    v
      ? new Date(v).toLocaleString("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";
  const time = (v?: string) =>
    v ? new Date(v).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
  const selectedLabel = selectedDate.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const handleLogout = () => {
    void AuthService.logout();
    router.push("/login");
  };
  const handleAcknowledgeSummon = async (id: number) => {
    try {
      await DriverDashboardService.acknowledgeSummon(id);
      setSummonCheck(null);
    } catch (error) {
      console.error("Ошибка подтверждения вызова:", error);
    }
  };
  if (loadingDriver) return <Wait full>Загрузка данных водителя…</Wait>;
  if (!driver)
    return (
      <div role="alert" className="wait whole">
        <h2>Водитель не найден</h2>
        <p>Уточните данные у администратора пункта.</p>
        <button onClick={handleLogout} className="pill solid">
          Вернуться к входу
        </button>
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
        {summonCheck && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
            <span className="mt-0.5 text-amber-600">!</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-800">
                Вас вызывают на пункт предрейсового осмотра
              </p>
              <p className="mt-0.5 text-xs leading-5 text-amber-700">
                {getDisplayStatus("Явиться", inspectionAddress)}
              </p>
              <button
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
              onDateSelect={setSelectedDate}
              onPrev={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))}
              onNext={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1))}
            />
            {sameDay(selectedDate, today) && (
              <DriverActionBlock
                latestCheck={latestCheck}
                inspectionAddress={inspectionAddress}
                getDisplayStatus={getDisplayStatus}
                getStatusStyle={getStatusStyle}
                hasExpiredDocs={hasExpiredDocs}
                timeRemaining={timeRemaining}
                isSubmitting={isSubmitting}
                onRequest={requestInspection}
              />
            )}
            <DriverHistory
              checks={selectedDateChecks}
              hasMedical={hasMedical}
              hasMechanic={hasMechanic}
              selectedLabel={selectedLabel}
              getDisplayStatus={getDisplayStatus}
              statusDot={getStatusDot}
              dateTime={dateTime}
              time={time}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
