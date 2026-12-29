"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { History, LogOut, Menu, X } from "lucide-react";
import { AuthService } from "@/services/auth.service";
import { CustomerDashboardService, type CustomerDriver } from "@/services/customer-dashboard.service";
import { formatMonthLabel, isSameDay, toISO } from "@/app/utils/dates";
import { Modal } from "../Modal";
import { Wait, Topbar, LogoutButton } from "../Desk";
import { useMinskToday } from "../useMinskToday";
import CustomerSidebar from "./components/CustomerSidebar";
import CustomerDriversGrid from "./components/CustomerDriversGrid";
import CustomerDriverMonthlyModal from "./components/CustomerDriverMonthlyModal";
import CustomerDashboardSummary from "./components/CustomerDashboardSummary";
import CustomerOperations from "./components/CustomerOperations";
import { checkStats, driversForDate } from "./types";
import { useCustomerDashboard } from "./useCustomerDashboard";

type Customer = Awaited<ReturnType<typeof CustomerDashboardService.getCustomer>> & { login: string };

export default function CustomerPage() {
  const router = useRouter();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const user = await AuthService.getServerSession();
      if (!active) return;
      if (user?.role !== "customer") return router.replace("/login");
      const profile = await CustomerDashboardService.getCustomer(user);
      if (active) setCustomer({ ...profile, login: user.login });
    }
    load().catch((error) => {
      console.error("Ошибка загрузки профиля заказчика:", error);
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [router]);
  if (failed) return <div role="alert" className="wait whole">Не удалось загрузить профиль заказчика.
    <button className="pill" onClick={() => window.location.reload()}>Повторить</button>
    <LogoutButton className="pill" logout={async () => { await AuthService.logout(); router.replace("/login"); }} /></div>;
  if (!customer) return <Wait full>Загрузка кабинета заказчика…</Wait>;
  return <Dashboard key={customer.id} customer={customer} />;
}

function Dashboard({ customer }: { customer: Customer }) {
  const router = useRouter();
  const today = useMinskToday();
  const [search, setSearch] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [mobileHistory, setMobileHistory] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<CustomerDriver | null>(null);
  const [pickedDate, setPickedDate] = useState<Date | null>(null);
  const selectedDate = pickedDate ?? today;
  const selectedISO = toISO(selectedDate);
  const month = selectedISO.slice(0, 7);
  const { drivers, balance, checks: monthly, history } = useCustomerDashboard(customer.id, month);
  const checks = useMemo(() => monthly.data?.filter((c) => c.dateISO === selectedISO) ?? [], [monthly.data, selectedISO]);
  const visibleDrivers = useMemo(() => driversForDate(drivers.data ?? [], checks), [drivers.data, checks]);
  const selectedDriverChecks = selectedDriver ? monthly.data?.filter((c) => c.driver_id === selectedDriver.id) ?? [] : [];
  const monthLabel = formatMonthLabel(selectedDate);
  const formatted = selectedDate.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  const operations = { monthLabel, transactions: history.data, failed: history.failed, retry: history.reload };
  const logout = async () => {
    await AuthService.logout();
    router.replace("/login");
  };
  return (
    <div className="personal">
      <Topbar
        logout={logout}
        account={customer.login || customer.name}
        menu={
          <button className="lg:hidden" aria-label="Меню заказчика" title="Меню заказчика" onClick={() => setMobileMenu(true)}>
            <Menu />
          </button>
        }
      >
        <span className="role-title">Кабинет заказчика</span>
      </Topbar>
      {mobileMenu && (
        <div className="account-menu fixed inset-0 z-50 bg-slate-950/40 lg:hidden" onClick={() => setMobileMenu(false)}>
          <aside className="flex h-full w-[300px] flex-col overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head mb-4 flex justify-between font-bold">
              Профиль заказчика
              <button className="modal-x" aria-label="Закрыть меню" title="Закрыть меню" onClick={() => setMobileMenu(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              <div className="text-xs text-slate-400">Компания</div>
              <div className="mt-1 font-bold">{customer.name}</div>
              <div className="mt-1 text-xs text-slate-400">{customer.login || "Аккаунт заказчика"}</div>
            </div>
            <div className="mt-6">
              <div className="mb-2 px-1 text-xs font-bold uppercase tracking-[.14em] text-slate-400">Разделы</div>
              <button
                onClick={() => { setMobileMenu(false); setMobileHistory(true); }}
                className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left font-semibold text-slate-800 shadow-sm transition active:bg-slate-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--tint)] text-[var(--ink)]"><History size={19} /></span>
                <span>
                  <span className="block">Списания и возвраты</span>
                  <span className="mt-0.5 block text-xs font-normal text-slate-500">{monthLabel}</span>
                </span>
                <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">{history.data?.length ?? "—"}</span>
              </button>
            </div>
            <LogoutButton logout={logout} className="mt-auto flex w-full gap-3 rounded-xl p-3 pt-6 font-semibold text-red-600 hover:bg-red-50">
              <LogOut size={18} /> Выйти
            </LogoutButton>
          </aside>
        </div>
      )}
      {mobileHistory && (
        <Modal title="Списания и возвраты" closeLabel="Закрыть историю" onClose={() => setMobileHistory(false)}>
          <CustomerOperations {...operations} />
        </Modal>
      )}
      <main className="frame">
        <h1 className="headline">{customer.name}</h1>
        <div className="metrics">
          <span>Водителей <b>{drivers.data?.length ?? "—"}</b></span>
          <span>Осмотров за месяц <b>{monthly.data?.length ?? "—"}</b></span>
          <span>Баланс <b>{balance == null ? "Недоступен" : `${balance.toFixed(2)} BYN`}</b></span>
        </div>
        {drivers.data && monthly.data && (
          <CustomerDashboardSummary drivers={drivers.data} checks={checks} stats={checkStats(checks)} formatted={formatted} />
        )}
        <section className="role-grid client-grid">
          <CustomerSidebar today={today} selectedDate={selectedDate} checks={monthly.data ?? []} operations={operations}
            setSelectedDate={(day) => setPickedDate(isSameDay(day, today) ? null : day)} />
          {monthly.failed || drivers.failed ? (
            <div className="wait" role="alert">Не удалось загрузить данные осмотров.
              <button className="pill" onClick={() => { if (drivers.failed) drivers.reload(); if (monthly.failed) monthly.reload(); }}>Повторить</button>
            </div>
          ) : (
            <CustomerDriversGrid
              drivers={visibleDrivers}
              checks={checks}
              checksLoading={!monthly.data || !drivers.data}
              search={search}
              formatted={formatted}
              setSearch={setSearch}
              onSelectDriver={setSelectedDriver}
            />
          )}
        </section>
      </main>
      {selectedDriver && monthly.data && (
        <CustomerDriverMonthlyModal
          selectedDriver={selectedDriver}
          selectedDriverChecks={selectedDriverChecks}
          monthLabel={monthLabel}
          stats={checkStats(selectedDriverChecks)}
          onClose={() => setSelectedDriver(null)}
        />
      )}
    </div>
  );
}
