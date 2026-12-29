"use client";

import { pageTitle } from "@/lib/brand";
import { useState, useEffect, JSX } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Users, Building2, MapPin } from "lucide-react";
import { AuthService } from "@/services/auth.service";
import { Topbar, Wait, LogoutButton } from "../Desk";
import dynamic from "next/dynamic";
import Viewport from "../admin/components/ui/Viewport";
import EmployeeChecksTab from "./components/EmployeeChecksTab";

const CustomersTab = dynamic(() => import("../admin/components/CustomersTab"), {
  loading: () => <Wait>Загрузка…</Wait>,
});
const DriversTab = dynamic(() => import("../admin/components/DriversTab"), {
  loading: () => <Wait>Загрузка…</Wait>,
});

type EmployeeRole = "medic" | "mechanic";
type TabType = "journal" | "drivers" | "customers";

interface EmployeeProfile {
  id: number;
  login: string;
  role: EmployeeRole;
  roleLabel: string;
  inspection_point: {
    id: number;
    name: string;
    address: string;
  };
}

const tabs: { id: TabType; label: string; shortLabel: string; icon: JSX.Element }[] = [
  { id: "journal", label: "Журнал осмотров", shortLabel: "Журнал", icon: <ClipboardCheck size={19} /> },
  { id: "drivers", label: "Водители", shortLabel: "Водители", icon: <Users size={19} /> },
  { id: "customers", label: "Заказчики", shortLabel: "Заказчики", icon: <Building2 size={19} /> },
];

export default function EmployeeDashboardPage(): JSX.Element {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabType>("journal");
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [account, setAccount] = useState("");
  const [role, setRole] = useState<EmployeeRole | null>(null);
  const [pointId, setPointId] = useState<number | null>(null);
  const [pointName, setPointName] = useState("");
  const [pointAddress, setPointAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/employee/profile", {
          credentials: "include",
          cache: "no-store",
        });
        const body = await response.json().catch(() => ({}));
        if (!active) return;
        if (!response.ok || !body?.employee) {
          // A valid session can outlive the assigned point. Redirecting it to
          // /login would immediately send the employee back to this page.
          setProfileError(body?.error || "Не удалось загрузить профиль сотрудника.");
          return;
        }
        const profile = body.employee as EmployeeProfile;
        if ((profile.role !== "medic" && profile.role !== "mechanic") || !profile.inspection_point?.id) {
          setProfileError("Проверьте назначение пункта осмотра у администратора.");
          return;
        }
        setRole(profile.role);
        setAccount(profile.login || "");
        setPointId(profile.inspection_point?.id ?? null);
        setPointName(profile.inspection_point?.name || "");
        setPointAddress(profile.inspection_point?.address || "");
      } catch (error) {
        if (!active) return;
        setProfileError("Не удалось загрузить профиль сотрудника.");
        console.error("Не удалось загрузить данные сотрудника:", error);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const heading = tabs.find((tab) => tab.id === activeTab)!.label;
  useEffect(() => {
    document.title = pageTitle(heading);
  }, [heading]);

  useEffect(() => {
    const openDriver = (event: Event) => {
      const customerId = (event as CustomEvent<string>).detail;
      if (customerId) {
        setSelectedCustomerId(customerId);
        setActiveTab("drivers");
      }
    };
    const openCompany = (event: Event) => {
      setCustomerQuery((event as CustomEvent<string>).detail);
      setActiveTab("customers");
    };
    window.addEventListener("transport-shield:open-customer", openDriver);
    window.addEventListener("transport-shield:company", openCompany);
    return () => {
      window.removeEventListener("transport-shield:open-customer", openDriver);
      window.removeEventListener("transport-shield:company", openCompany);
    };
  }, []);

  const selectTab = (tab: TabType) => {
    if (tab === "customers") setCustomerQuery("");
    if (tab === "drivers") setSelectedCustomerId("");
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  const logout = async () => {
    await AuthService.logout();
    router.replace("/login");
  };

  if (loading) return <Wait full>Проверка доступа…</Wait>;
  if (profileError || !role || pointId == null) return (
    <div className="wait whole" role="alert">
      {profileError || "Пункт осмотра недоступен"}
      <button className="pill" onClick={() => window.location.reload()}>Повторить</button>
      <LogoutButton className="pill" logout={logout} />
    </div>
  );
  const roleLabel = role === "medic" ? "Медик" : "Механик";
  return (
    <>
      <Viewport />
      <Topbar account={account || roleLabel} logout={logout}>
        <nav className="sections" aria-label="Разделы">
          {tabs.map((t) => (
            <button
              key={t.id}
              aria-current={activeTab === t.id ? "page" : undefined}
              onClick={() => selectTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
              <span>{t.shortLabel}</span>
            </button>
          ))}
        </nav>
      </Topbar>
      <main className="frame admin">
        <div className="location">
          <MapPin size={17} />
          <div>
            {pointAddress || "Адрес не указан"}
            {pointName && <span> · {pointName}</span>}
            <span> · {roleLabel}</span>
          </div>
        </div>
        <h1 className="headline">{heading}</h1>
        {activeTab === "journal" && (
          <EmployeeChecksTab role={role} pointId={pointId} />
        )}
        {activeTab === "drivers" && <DriversTab initialSearch={selectedCustomerId} readOnly />}
        {activeTab === "customers" && <CustomersTab initialSearch={customerQuery} readOnly />}
      </main>
    </>
  );
}
