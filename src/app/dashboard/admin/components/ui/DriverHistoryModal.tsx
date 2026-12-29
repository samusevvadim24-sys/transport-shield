"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../../Modal";
import { useCurrentChecks } from "../../../InspectionWait";
import { Status } from "./CheckRow";
import type { Driver } from "@/types/database.types";
import { fetchDriverInspectionHistory, type DriverHistoryEntry } from "@/services/driver-history.service";
import { examinerName } from "@/lib/inspection-format";
import { formatCalendarDate, formatMinskDateTime, minskToday, minskTimestamp } from "@/lib/minsk-time";
import { toISO as toDateInput } from "@/app/utils/dates";

interface Props {
  isOpen: boolean;
  driver: Driver | null;
  onClose: () => void;
}

function displayDate(value: string) {
  const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}
function parseDisplayDate(value: string) {
  const iso = value.split(".").reverse().join("-");
  return iso >= "1900-01-01" && formatCalendarDate(iso) ? iso : "";
}
function statusText(status: string | null | undefined) {
  return status || "Ожидание";
}
export default function DriverHistoryModal({ isOpen, driver, onClose }: Props) {
  const today = useMemo(() => minskToday(), []);
  const initialStartDate = toDateInput(new Date(today.getFullYear(), today.getMonth(), 1));
  const initialEndDate = toDateInput(today);
  const [startInput, setStartInput] = useState(displayDate(initialStartDate));
  const [endInput, setEndInput] = useState(displayDate(initialEndDate));
  const startDate = parseDisplayDate(startInput);
  const endDate = parseDisplayDate(endInput);
  const [result, setResult] = useState<{ period: string; data: DriverHistoryEntry[]; message?: string }>();
  const period = `${driver?.id}:${startDate}:${endDate}`;
  const invalid = !startDate || !endDate || startDate > endDate;
  const loading = !invalid && period !== result?.period;
  const items = useCurrentChecks(loading || invalid ? null : result?.data ?? null) ?? [];
  const [limit, setLimit] = useState(10);

  useEffect(() => {
    if (!isOpen || !driver) return;
    if (invalid) return;
    let cancelled = false;
    fetchDriverInspectionHistory(driver.id, startDate, endDate).then(({ data, error: fetchError }) => {
      if (cancelled) return;
      setLimit(10);
      setResult({ period, data, message: fetchError?.message });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, driver, startDate, endDate, period, invalid]);
  const error = !startDate || !endDate ? "Введите корректные даты в формате ДД.ММ.ГГГГ."
    : invalid ? "Дата начала не может быть позже даты окончания." : result?.message;

  if (!isOpen || !driver) return null;

  const setPeriod = () => {
    const now = minskToday();
    const nextStart = toDateInput(new Date(now.getFullYear(), now.getMonth(), 1));
    const nextEnd = toDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    setStartInput(displayDate(nextStart));
    setEndInput(displayDate(nextEnd));
  };

  const stats = {
    total: items.length,
    allowed: items.filter((x) => x.overall_status === "Допущен").length,
    rejected: items.filter((x) => x.overall_status === "Не допущен").length,
    appear: items.filter((x) => x.overall_status === "Явиться").length,
  };
  const visibleItems = items.slice(0, limit);

  const renderInspectionDetails = (item: DriverHistoryEntry) => {
    const overall = statusText(item.overall_status);
    const medicalStatus = statusText(item.medical_status);
    const mechanicStatus = statusText(item.mechanic_status);
    const isAppear = overall === "Явиться";
    const pressure =
      item.blood_pressure_systolic != null && item.blood_pressure_diastolic != null
        ? `${item.blood_pressure_systolic}/${item.blood_pressure_diastolic}`
        : null;
    return { overall, medicalStatus, mechanicStatus, isAppear, pressure };
  };

  return (
    <Modal
      title={`История осмотров · №${driver.driver_id || driver.id}`}
      subtitle={[
        driver.name || "—",
        driver.customer?.name || "Заказчик не указан",
        [driver.car_brand, driver.car_number].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join(" · ")}
      size="wide"
      dismissOutside
      onClose={onClose}
      actions={<button onClick={onClose}>Закрыть</button>}
    >
      <div className="history-filter">
        <label>
          С
          <input
            inputMode="numeric"
            placeholder="ДД.ММ.ГГГГ"
            maxLength={10}
            value={startInput}
            onChange={(e) => setStartInput(displayDate(e.target.value))}
          />
        </label>
        <label>
          По
          <input
            inputMode="numeric"
            placeholder="ДД.ММ.ГГГГ"
            maxLength={10}
            value={endInput}
            onChange={(e) => setEndInput(displayDate(e.target.value))}
          />
        </label>
        <button className="modal-tool" onClick={setPeriod}>
          Этот месяц
        </button>
      </div>
      <div className="counts">
        <span>
          Всего <b>{stats.total}</b>
        </span>
        <span>
          <i className="dot" data-value="Допущен" />
          Допущен <b>{stats.allowed}</b>
        </span>
        <span>
          <i className="dot" data-value="Не допущен" />
          Не допущен <b>{stats.rejected}</b>
        </span>
        <span>
          <i className="dot" data-value="Явиться" />
          Явиться <b>{stats.appear}</b>
        </span>
      </div>
      {loading ? (
        <p role="status" className="wait">
          Загрузка истории…
        </p>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : !visibleItems.length ? (
        <p className="wait">За выбранный период прохождений нет</p>
      ) : (
        visibleItems.map((item) => {
          const { overall, medicalStatus, mechanicStatus, isAppear, pressure } = renderInspectionDetails(item);
          return (
            <article className="log-line" key={item.id}>
              <header>
                <strong>
                  Заявка {formatMinskDateTime(item.requested_at)} · №{item.id}
                </strong>
                <Status value={overall} />
              </header>
              {isAppear && <small>Осмотр ещё не завершён.</small>}
              <div className="log-stages">
                {item.inspection_scope !== "mechanic" && <>
                  <div>
                    Медосмотр · {minskTimestamp(item.medical_date)?.time ?? "—"}
                    <strong>{medicalStatus}</strong>
                    {item.medical_date && <small>
                      {examinerName(item.medical_examiner_name, item.medical_examiner, "Специалист не указан")}
                      {pressure && ` · АД ${pressure}`}
                    </small>}
                  </div>
                  <div>
                    Алкотестер
                    <strong>
                      {item.breathalyzer_value == null ? "—" : `${item.breathalyzer_value.toFixed(2)} мг/л`}
                    </strong>
                  </div>
                </>}
                {item.inspection_scope !== "medical" && <div>
                    Техосмотр · {minskTimestamp(item.mechanic_date)?.time ?? "—"}
                    <strong>{mechanicStatus}</strong>
                    {item.mechanic_date && <small>
                      {examinerName(item.mechanic_examiner_name, item.mechanic_examiner, "Специалист не указан")}
                    </small>}
                </div>}
              </div>
            </article>
          );
        })
      )}
      {limit < items.length && (
        <button className="modal-tool more-records" onClick={() => setLimit((n) => n + 10)}>
          Показать ещё · {items.length - limit}
        </button>
      )}
    </Modal>
  );
}
