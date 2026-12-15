import { Building2, IdCard, FileText, Hash, XCircle } from "lucide-react";
import { DriverData } from "@/services/driver-dashboard.service";
import DriverDocuments from "./DriverDocuments";

interface Props {
  driver: DriverData;
  isOpen: boolean;
  onClose: () => void;
  daysLeft: (value: string) => number | null;
}

export default function DriverSidebar({ driver, isOpen, onClose, daysLeft }: Props) {
  const items: [typeof Building2, string, string][] = [
    [Building2, "Перевозчик", driver.customerName || "—"],
    [
      IdCard,
      "Автомобиль",
      `${driver.car_brand || "Не указан"}${driver.car_number ? ` · ${driver.car_number}` : ""}`,
    ],
    [FileText, "Водительское удостоверение", driver.license_number || "—"],
    [Hash, "Табельный номер", driver.driver_id || "—"],
  ];
  return (
    <>
      <div
        data-expanded={isOpen}
        className={`driver-menu fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto bg-slate-50 p-4 shadow-xl transition-transform md:relative md:col-span-1 md:w-auto md:translate-x-0 md:overflow-visible md:bg-transparent md:p-0 md:shadow-none ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="mb-4 flex items-center justify-between md:hidden">
          <h2 className="text-lg font-bold">Информация</h2>
          <button className="modal-x" onClick={onClose} aria-label="Закрыть меню" title="Закрыть меню">
            <XCircle size={24} />
          </button>
        </div>
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Данные водителя
            </h3>
            <div className="space-y-3">
              {items.map(([Icon, label, value], i) => {
                const C = Icon;
                return (
                  <div key={i}>
                    {i > 0 && <div className="mb-3 h-px bg-slate-100" />}
                    <div className="flex items-start gap-3">
                      <C size={16} className="mt-0.5 shrink-0 text-slate-400" />
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</p>
                        <p className="text-sm font-semibold text-slate-800">{value}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <DriverDocuments driver={driver} daysLeft={daysLeft} />
        </div>
      </div>
      {isOpen && <div className="fixed inset-0 z-40 md:hidden" onClick={onClose} />}
    </>
  );
}
