"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../../Modal";
import { Status } from "./CheckRow";
import type { DatabaseInspection, Driver } from "@/types/database.types";
import { fetchDriverInspectionHistory } from "@/services/driver-history.service";

interface Props {
  isOpen: boolean;
  driver: Driver | null;
  onClose: () => void;
}

function toDateInput(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function displayDate(value: string) {
  const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}
function parseDisplayDate(value: string): string | null {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length !== 8) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));
  const date = new Date(year, month - 1, day);
  if (
    year < 1900 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  )
    return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
function statusText(status: string | null | undefined) {
  return status || "Ожидание";
}
export default function DriverHistoryModal({ isOpen, driver, onClose }: Props) {
  const today = useMemo(() => new Date(), []);
  const initialStartDate = toDateInput(new Date(today.getFullYear(), today.getMonth(), 1));
  const initialEndDate = toDateInput(today);
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [startInput, setStartInput] = useState(displayDate(initialStartDate));
  const [endInput, setEndInput] = useState(displayDate(initialEndDate));
  const [result, setResult] = useState<{ period: string; data: DatabaseInspection[]; message?: string }>();
  const period = `${startDate}:${endDate}`;
  const invalid = startDate > endDate;
  const loading = !invalid && period !== result?.period;
  const items = loading || invalid ? [] : (result?.data ?? []);
  const [limit, setLimit] = useState(10);
  const [inputError, setError] = useState<string | null>(null);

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
  const error = inputError || (invalid ? "Дата начала не может быть позже даты окончания." : result?.message);

  if (!isOpen || !driver) return null;

  const setPeriod = () => {
    const now = new Date();
    const nextStart = toDateInput(new Date(now.getFullYear(), now.getMonth(), 1));
    const nextEnd = toDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setStartInput(displayDate(nextStart));
    setEndInput(displayDate(nextEnd));
    setError(null);
  };
  const handleDateInput = (value: string, type: "start" | "end") => {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    const formatted = displayDate(digits);
    if (type === "start") setStartInput(formatted);
    else setEndInput(formatted);
    if (digits.length < 8) {
      setError(null);
      return;
    }
    const parsed = parseDisplayDate(digits);
    if (!parsed) {
      setError("Введите корректные даты");
      return;
    }
    setError(null);
    if (type === "start") setStartDate(parsed);
    else setEndDate(parsed);
  };

  const stats = {
    total: items.length,
    allowed: items.filter((x) => x.overall_status === "Допущен").length,
    rejected: items.filter((x) => x.overall_status === "Не допущен").length,
    appear: items.filter((x) => x.overall_status === "Явиться").length,
  };
  const visibleItems = items.slice(0, limit);

  const renderInspectionDetails = (item: DatabaseInspection) => {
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

  function clock(date?: string | null) {
    return date ? new Date(date).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "—";
  }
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
            onChange={(e) => handleDateInput(e.target.value, "start")}
          />
        </label>
        <label>
          По
          <input
            inputMode="numeric"
            placeholder="ДД.ММ.ГГГГ"
            maxLength={10}
            value={endInput}
            onChange={(e) => handleDateInput(e.target.value, "end")}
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
                  {formatDateTime(item.completed_at || item.requested_at)} · №{item.id}
                </strong>
                <Status value={overall} />
              </header>
              {isAppear ? (
                <small>Осмотр ещё не завершён.</small>
              ) : (
                <div className="log-stages">
                  <div>
                    Медосмотр · {clock(item.medical_date)}
                    <strong>{medicalStatus}</strong>
                    <small>Администратор{pressure && ` · АД ${pressure}`}</small>
                  </div>
                  <div>
                    Алкотестер
                    <strong>
                      {item.breathalyzer_value == null ? "—" : `${item.breathalyzer_value.toFixed(2)} мг/л`}
                    </strong>
                  </div>
                  <div>
                    Техосмотр · {clock(item.mechanic_date)}
                    <strong>{mechanicStatus}</strong>
                    <small>Администратор</small>
                  </div>
                </div>
              )}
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
