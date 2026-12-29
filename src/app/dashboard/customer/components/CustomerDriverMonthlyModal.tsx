"use client";

import { Modal } from "../../Modal";
import type { CustomerDriver } from "@/services/customer-dashboard.service";
import type { CheckData } from "../types";
import { formatMinskDateTime } from "@/lib/minsk-time";

interface Props {
  selectedDriver: CustomerDriver;
  selectedDriverChecks: CheckData[];
  monthLabel: string;
  stats: { approved: number; rejected: number; pending: number };
  onClose: () => void;
}

export default function CustomerDriverMonthlyModal({
  selectedDriver,
  selectedDriverChecks,
  monthLabel,
  stats,
  onClose,
}: Props) {
  return (
    <Modal
      title={`${selectedDriver.name || "Без имени"}${selectedDriver.archived ? " · Архив" : ""}`}
      subtitle={`Сводка за ${monthLabel} · ${selectedDriver.car_brand || "Автомобиль"} ${selectedDriver.car_number || ""}`}
      onClose={onClose}
      dismissOutside
    >
      <div className="counts">
        {(["Допущен", "Не допущен", "Ожидание"] as const).map((label, i) => (
          <span key={label}>
            <i className="dot" data-value={label} />
            {label} <b>{[stats.approved, stats.rejected, stats.pending][i]}</b>
          </span>
        ))}
      </div>
      {!selectedDriverChecks.length && <p className="wait">За этот месяц осмотров нет</p>}
      {selectedDriverChecks.map((c) => (
        <article className="log-line" key={c.id}>
          <header>
            <strong>
              {formatMinskDateTime(c.requested_at)}
            </strong>
            <span className="result">
              <i className="dot" data-value={c.overall_status} />
              {c.overall_status}
            </span>
          </header>
          {(c.car_number || c.car_brand) && (c.car_number !== selectedDriver.car_number || c.car_brand !== selectedDriver.car_brand) && (
            <small>{[c.car_brand, c.car_number].filter(Boolean).join(" · ")}</small>
          )}
          <div className="log-stages">
            {c.inspection_scope !== "mechanic" && <div>Медик<strong>{c.medical_status || "—"}</strong></div>}
            {c.inspection_scope !== "medical" && <div>Механик<strong>{c.mechanic_status || "—"}</strong></div>}
          </div>
        </article>
      ))}
    </Modal>
  );
}
