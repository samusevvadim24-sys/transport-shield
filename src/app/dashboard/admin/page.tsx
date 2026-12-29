"use client";

import { pageTitle } from "@/lib/brand";
import { useState, useEffect, JSX } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Users, Building2, MapPin, Settings } from "lucide-react";
import { fetchSystemSettings } from "@/services/settings.service";
import { AuthService } from "@/services/auth.service";
import { Topbar, Wait } from "../Desk";
import dynamic from "next/dynamic";
import Viewport from "./components/ui/Viewport";
import ChecksTab from "./components/ChecksTab";
const CustomersTab = dynamic(() => import("./components/CustomersTab"), {
  loading: () => <Wait>Загрузка…</Wait>,
});
const DriversTab = dynamic(() => import("./components/DriversTab"), { loading: () => <Wait>Загрузка…</Wait> });
const AdminSettingsTab = dynamic(() => import("./components/AdminSettingsTab"), {
  loading: () => <Wait>Загрузка…</Wait>,
});

type TabType = "checks" | "drivers" | "customers" | "settings";
const tabs: { id: TabType; label: string; shortLabel: string; icon: JSX.Element }[] = [
  { id: "checks", label: "Журнал осмотров", shortLabel: "Журнал", icon: <ClipboardCheck size={19} /> },
  { id: "drivers", label: "Водители", shortLabel: "Водители", icon: <Users size={19} /> },
  { id: "customers", label: "Заказчики", shortLabel: "Заказчики", icon: <Building2 size={19} /> },
  { id: "settings", label: "Настройки", shortLabel: "Настройки", icon: <Settings size={19} /> },
];

export default function AdminDashboardPage(): JSX.Element {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabType>("checks");
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [account, setAccount] = useState("Администратор");
  const [loading, setLoading] = useState(true);
  const [sessionFailed, setSessionFailed] = useState(false);
  const [inspectionPointAddress, setInspectionPointAddress] = useState("");
  const [inspectionPointName, setInspectionPointName] = useState("");

  useEffect(() => {
    let active = true;
    void AuthService.getServerSession().then((session) => {
      if (!active) return;
      if (!session || session.role !== "admin") {
        router.replace("/login");
        return;
      }
      setAccount(session.login || "Администратор");
      setLoading(false);
    }).catch(() => {
      if (active) setSessionFailed(true);
    });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    const loadInspectionPoint = async () => {
      try {
        const settings = await fetchSystemSettings();
        if (cancelled) return;
        setInspectionPointName(settings.inspection_point_name || "");
        setInspectionPointAddress(settings.inspection_point_address || "");
      } catch (error) {
        console.error("Не удалось загрузить пункт осмотра администратора:", error);
        if (!cancelled) {
          setInspectionPointName("");
          setInspectionPointAddress("");
        }
      }
    };
    void loadInspectionPoint();
    return () => {
      cancelled = true;
    };
  }, [loading]);

  useEffect(() => {
    const handlePointSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string; address?: string }>).detail;
      setInspectionPointName(detail?.name || "");
      setInspectionPointAddress(detail?.address || "");
    };
    window.addEventListener("transport-shield:inspection-point-updated", handlePointSettingsUpdated);
    return () =>
      window.removeEventListener("transport-shield:inspection-point-updated", handlePointSettingsUpdated);
  }, []);

  const heading = tabs.find((tab) => tab.id === activeTab)!.label;
  useEffect(() => {
    document.title = pageTitle(heading);
  }, [heading]);

  useEffect(() => {
    const handler = (event: Event) => {
      const customerId = (event as CustomEvent<string>).detail;
      if (customerId) {
        setSelectedCustomerId(customerId);
        setActiveTab("drivers");
      }
    };
    const showCompany = (e: Event) => {
      setCustomerQuery((e as CustomEvent<string>).detail);
      setActiveTab("customers");
    };
    window.addEventListener("transport-shield:open-customer", handler);
    window.addEventListener("transport-shield:company", showCompany);
    return () => {
      window.removeEventListener("transport-shield:open-customer", handler);
      window.removeEventListener("transport-shield:company", showCompany);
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

  if (sessionFailed) return <div className="wait whole" role="alert">Не удалось проверить сессию.
    <button className="pill" onClick={() => window.location.reload()}>Повторить</button></div>;
  if (loading) return <Wait full>Проверка доступа…</Wait>;
  return (
    <>
      <Viewport />
      <Topbar account={account} logout={logout}>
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
            {inspectionPointAddress || "Адрес не указан"}
            {inspectionPointName && <span> · {inspectionPointName}</span>}
          </div>
        </div>
        <h1 className="headline">{heading}</h1>
        {activeTab === "checks" && <ChecksTab />}
        {activeTab === "drivers" && <DriversTab initialSearch={selectedCustomerId} />}
        {activeTab === "customers" && <CustomersTab initialSearch={customerQuery} />}
        {activeTab === "settings" && <AdminSettingsTab />}
      </main>
    </>
  );
}
