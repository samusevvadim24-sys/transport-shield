/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { Modal } from "../Modal";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { AuthService } from "@/services/auth.service";
import { CustomerDashboardService, CustomerDriver } from "@/services/customer-dashboard.service";
import { Wait, Topbar } from "../Desk";
import CustomerSidebar from "./components/CustomerSidebar";
import CustomerDriversGrid from "./components/CustomerDriversGrid";
import CustomerDriverMonthlyModal from "./components/CustomerDriverMonthlyModal";
import CustomerDashboardSummary from "./components/CustomerDashboardSummary";
import { driversForDate, type CheckData } from "./types";
import { History, LogOut, Menu, X } from "lucide-react";

const normalizeString = (value: any): string => (value == null ? "" : String(value).trim());
const normalizeStatus = (value: any): string => {
  const s = normalizeString(value).toLowerCase().replace(/\s+/g, "");
  if (s === "допущен") return "Допущен";
  if (["недопущен", "отстранен", "отстранён"].includes(s)) return "Не допущен";
  if (s === "ожидание") return "Ожидание";
  return normalizeString(value);
};
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function getInspectionTitle(t: any) {
  const text = `${t?.type || ""} ${t?.description || ""}`.toLowerCase().replace(/ё/g, "е");
  if (text.includes("тех") || text.includes("механ")) return "Прохождение механика";
  if (text.includes("мед") || text.includes("медицин") || text.includes("осмотр"))
    return "Прохождение мед. осмотра";
  return "Прохождение осмотра";
}
function isInspectionTransaction(t: any) {
  const text = `${t?.type || ""} ${t?.description || ""}`.toLowerCase().replace(/ё/g, "е");
  return Boolean(t?.inspection_id) && (/мед|медицин|осмотр|тех|механ/.test(text) || !text);
}

export default function CustomerPage() {
  const router = useRouter();
  const today = new Date();
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState("Заказчик");
  const [balance, setBalance] = useState<number | null>(null);
  const [drivers, setDrivers] = useState<CustomerDriver[]>([]);
  const [allChecks, setAllChecks] = useState<CheckData[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [checksLoading, setChecksLoading] = useState(true);
  const [checksFailed, setChecksFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [mobileHistory, setMobileHistory] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<CustomerDriver | null>(null);
  const [selectedDate, setSelectedDate] = useState(today);
  const [viewDate, setViewDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = await AuthService.getServerSession();
        if (!user || user.role !== "customer") {
          if (active) router.replace("/login");
          return;
        }
        if (active) setCurrentUser(user);
        let c: any = null;
        const byUser = await supabase
          .from("customers")
          .select("id,name,type,balance,number")
          .eq("user_id", user.id)
          .maybeSingle();
        if (!byUser.error && byUser.data) c = byUser.data;
        if (!c && user.login) {
          const byNumber = await supabase
            .from("customers")
            .select("id,name,type,balance,number")
            .eq("number", user.login)
            .maybeSingle();
          if (!byNumber.error && byNumber.data) c = byNumber.data;
        }
        if (!c) throw new Error(`Не найдена запись заказчика для login=${user.login}`);
        if (active && !byUser.data && c?.id) setCustomerId(Number(c.id));
        const id = Number(c.id);
        if (active) {
          setCustomerId(id);
          setCustomerName(
            [normalizeString(c.type), normalizeString(c.name)].filter(Boolean).join(" ") || "Заказчик",
          );
          setBalance(Number(c.balance || 0));
        }
      } catch (e) {
        console.error(e);
        if (active) router.replace("/login");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);
  useEffect(() => {
    if (!customerId) return;
    let revision = 0;
    const load = async () => {
      const request = ++revision;
      setChecksLoading(true);
      try {
        const [roster, data] = await Promise.all([
          CustomerDashboardService.getDrivers(customerId),
          CustomerDashboardService.getInspections(customerId),
        ]);
        if (request !== revision) return;
        setDrivers(roster);
        setChecksFailed(false);
        setAllChecks(
          data.map((x) => {
            const d = x.requested_at ? new Date(x.requested_at) : new Date();
            return {
              ...x,
              overall_status: normalizeStatus(x.overall_status),
              medical_status: normalizeStatus(x.medical_status),
              mechanic_status: normalizeStatus(x.mechanic_status),
              dateISO: iso(d),
              time: d.toTimeString().slice(0, 5),
            } as CheckData;
          }),
        );
      } catch (error) {
        if (request === revision) setChecksFailed(true);
        console.error("Ошибка обновления осмотров заказчика:", error);
      } finally {
        if (request === revision) setChecksLoading(false);
      }
    };
    load();
    const ch = supabase
      .channel("customer-inspections-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "inspections" }, load)
      .subscribe();
    return () => {
      revision++;
      supabase.removeChannel(ch);
    };
  }, [customerId]);
  useEffect(() => {
    if (!customerId) return;
    let active = true;
    const load = async () => {
      try {
        const r = await supabase.from("customers").select("balance").eq("id", customerId).maybeSingle();
        if (!r.error && r.data && active) setBalance(Number(r.data.balance || 0));
        const history = await CustomerDashboardService.getBalanceTransactions(customerId);
        if (active) setTransactions(history);
      } catch (e) {
        console.error("Не удалось обновить баланс заказчика", e);
      }
    };
    load();
    const ch = supabase
      .channel(`customer-balance-realtime-${customerId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "customer_balance_transactions",
          filter: `customer_id=eq.${customerId}`,
        },
        load,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "customers", filter: `id=eq.${customerId}` },
        load,
      )
      .subscribe();
    const timer = window.setInterval(load, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
      supabase.removeChannel(ch);
    };
  }, [customerId]);
  const selectedISO = iso(selectedDate);
  const checks = useMemo(() => allChecks.filter((c) => c.dateISO === selectedISO), [allChecks, selectedISO]);
  const visibleDrivers = useMemo(() => driversForDate(drivers, checks), [drivers, checks]);
  const prefix = `${viewDate.getFullYear()}-${String(viewDate.getMonth() + 1).padStart(2, "0")}`;
  const monthChecks = useMemo(() => allChecks.filter((c) => c.dateISO.startsWith(prefix)), [allChecks, prefix]);
  const selectedDriverChecks = selectedDriver
    ? monthChecks.filter((c) => c.driver_id === selectedDriver.id)
    : [];
  const selectedDriverStats = {
    approved: selectedDriverChecks.filter((c) => c.overall_status === "Допущен").length,
    rejected: selectedDriverChecks.filter((c) => c.overall_status === "Не допущен").length,
    pending: selectedDriverChecks.filter((c) => c.overall_status === "Ожидание").length,
  };
  const stats = {
    approved: checks.filter((c) => c.overall_status === "Допущен").length,
    rejected: checks.filter((c) => c.overall_status === "Не допущен").length,
    pending: checks.filter((c) => c.overall_status === "Ожидание").length,
  };
  const monthLabel = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(viewDate);
  const formatted = selectedDate.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const logout = async () => {
    await AuthService.logout();
    router.push("/login");
  };
  const inspectionHistory = useMemo(() => transactions.filter(isInspectionTransaction), [transactions]);
  if (loading) return <Wait full>Загрузка кабинета заказчика…</Wait>;
  return (
    <div className="personal">
      <Topbar
        logout={logout}
        account={currentUser?.login || customerName}
        menu={
          <button className="lg:hidden" aria-label="Меню заказчика" title="Меню заказчика" onClick={() => setMobileMenu(true)}>
            <Menu />
          </button>
        }
      >
        <span className="role-title">Кабинет заказчика</span>
      </Topbar>
      {mobileMenu && (
        <div
          className="account-menu fixed inset-0 z-50 bg-slate-950/40 lg:hidden"
          onClick={() => setMobileMenu(false)}
        >
          <aside
            className="flex h-full w-[300px] flex-col overflow-y-auto bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head mb-4 flex justify-between font-bold">
              Профиль заказчика
              <button className="modal-x" aria-label="Закрыть меню" title="Закрыть меню" onClick={() => setMobileMenu(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              <div className="text-xs text-slate-400">Компания</div>
              <div className="mt-1 font-bold">{customerName}</div>
              <div className="mt-1 text-xs text-slate-400">{currentUser?.login || "Аккаунт заказчика"}</div>
            </div>
            <div className="mt-6">
              <div className="mb-2 px-1 text-xs font-bold uppercase tracking-[.14em] text-slate-400">
                Разделы
              </div>
              <button
                onClick={() => {
                  setMobileMenu(false);
                  setMobileHistory(true);
                }}
                className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left font-semibold text-slate-800 shadow-sm transition active:bg-slate-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--tint)] text-[var(--ink)]">
                  <History size={19} />
                </span>
                <span>
                  <span className="block">История прохождений</span>
                  <span className="mt-0.5 block text-xs font-normal text-slate-400">Все прохождения</span>
                </span>
                <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">
                  {inspectionHistory.length}
                </span>
              </button>
            </div>
            <button
              onClick={logout}
              className="mt-auto flex w-full gap-3 rounded-xl p-3 pt-6 font-semibold text-red-600 hover:bg-red-50"
            >
              <LogOut size={18} />
              Выйти
            </button>
          </aside>
        </div>
      )}
      {mobileHistory && (
        <Modal
          title="История прохождений"
          closeLabel="Закрыть историю"
          onClose={() => setMobileHistory(false)}
          subtitle={`Всего: ${inspectionHistory.length}`}
        >
          {inspectionHistory.length === 0 ? (
            <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-400 shadow-sm">
              Прохождений пока нет
            </div>
          ) : (
            inspectionHistory.map((t: any) => {
              const driver = t.driver_name || t.driver_id;
              return (
                <div key={t.id} className="log-line">
                  <div className="flex items-start gap-3">
                    <div className="rounded-2xl bg-[var(--tint)] p-2.5 text-[var(--ink)]">
                      <History size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{getInspectionTitle(t)}</div>
                      <div>{Math.abs(t.amount).toFixed(2)} BYN · {t.billed_point_name || "Пункт не зафиксирован"}</div>
                      {driver && (
                        <div className="mt-2 text-xs font-medium text-slate-600">Водитель: {driver}</div>
                      )}
                      <div className="mt-2 text-xs text-slate-400">
                        {new Date(t.created_at).toLocaleString("ru-RU", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </Modal>
      )}
      <main className="frame">
        <h1 className="headline">{customerName}</h1>
        <div className="metrics">
          <span>
            Водителей <b>{drivers.length}</b>
          </span>
          <span>
            Осмотров за месяц <b>{monthChecks.length}</b>
          </span>
          {balance !== null && (
            <span>
              Баланс <b>{balance.toFixed(2)} BYN</b>
            </span>
          )}
        </div>
        <CustomerDashboardSummary drivers={drivers} checks={checks} stats={stats} formatted={formatted} />
        <section className="role-grid client-grid">
          <CustomerSidebar
            viewDate={viewDate}
            today={today}
            monthLabel={monthLabel}
            selectedDate={selectedDate}
            transactions={transactions}
            checks={allChecks}
            setViewDate={setViewDate}
            setSelectedDate={setSelectedDate}
          />
          {checksFailed ? (
            <p className="wait" role="alert">Не удалось загрузить осмотры. Обновите страницу.</p>
          ) : (
            <CustomerDriversGrid
              drivers={visibleDrivers}
              checks={checks}
              checksLoading={checksLoading}
              search={search}
              formatted={formatted}
              setSearch={setSearch}
              onSelectDriver={setSelectedDriver}
            />
          )}
        </section>
      </main>
      {selectedDriver && (
        <CustomerDriverMonthlyModal
          selectedDriver={selectedDriver}
          selectedDriverChecks={selectedDriverChecks}
          monthLabel={monthLabel}
          stats={selectedDriverStats}
          onClose={() => setSelectedDriver(null)}
        />
      )}
    </div>
  );
}
