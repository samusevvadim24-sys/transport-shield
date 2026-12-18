import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Stethoscope, Wrench, X } from "lucide-react";
import type { Inspection } from "@/types/database.types";
import { Status } from "./CheckRow";
import { InspectionWait } from "../../../InspectionWait";

type Props = {
  item: Inspection;
  close: () => void;
  onComplete?: () => void;
  onCorrect?: () => void;
  onSummon?: () => Promise<void>;
  onRepeat?: () => Promise<void>;
  onAnnul?: () => void;
  employeeRole?: "medic" | "mechanic";
  employeePointId?: number;
};

type HistoryEvent = {
  id: number;
  action: string;
  reason: string | null;
  actor_name: string | null;
  old_values: unknown;
  new_values: unknown;
  details: unknown;
  created_at: string;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const displayValue = (value: unknown) =>
  value === null || value === undefined || value === "" ? "—" : String(value);

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function historyLabel(action: string, reason: string | null) {
  switch (action) {
    case "created":
      return "Осмотр создан";
    case "completed":
      return "Осмотр завершён";
    case "medical_completed":
      return "Медосмотр проведён";
    case "mechanic_completed":
      return "Техосмотр проведён";
    case "employee_deleted":
      return "Сотрудник удалён";
    case "corrected":
      return "Результат исправлен";
    case "annulled":
      return "Осмотр аннулирован";
    case "refund_created":
      return "Корректирующий возврат";
    case "repeat_created":
      return "Создан повторный осмотр";
    case "status_changed":
      return reason === "Вызов на пункт" ? "Вызов на пункт" : "Изменение статуса";
    default:
      return "Изменение осмотра";
  }
}

function eventDetails(event: HistoryEvent): string[] {
  const details = asRecord(event.details);
  if (!details) return [];
  if (event.action === "refund_created") {
    return [`Возврат: ${displayValue(details.refund_total)} BYN, операций: ${displayValue(details.refund_count)}`];
  }
  if (event.action === "repeat_created") {
    return [`Новая заявка № ${displayValue(details.new_inspection_id)}`];
  }
  return [];
}

function eventChanges(event: HistoryEvent): string[] {
  const oldValues = asRecord(event.old_values);
  const newValues = asRecord(event.new_values);
  if (!oldValues || !newValues) return [];
  const lines: string[] = [];
  if (oldValues.overall_status !== newValues.overall_status) {
    lines.push(`Статус: ${displayValue(oldValues.overall_status)} → ${displayValue(newValues.overall_status)}`);
  }
  if (oldValues.medical_status !== newValues.medical_status) {
    lines.push(`Медосмотр: ${displayValue(oldValues.medical_status)} → ${displayValue(newValues.medical_status)}`);
  }
  if (oldValues.mechanic_status !== newValues.mechanic_status) {
    lines.push(`Техосмотр: ${displayValue(oldValues.mechanic_status)} → ${displayValue(newValues.mechanic_status)}`);
  }
  const bloodPressure = (values: Record<string, unknown>) =>
    values.blood_pressure_systolic == null
      ? "—"
      : `${values.blood_pressure_systolic}/${values.blood_pressure_diastolic ?? "—"}`;
  if (bloodPressure(oldValues) !== bloodPressure(newValues)) {
    lines.push(`Давление: ${bloodPressure(oldValues)} → ${bloodPressure(newValues)}`);
  }
  if (oldValues.breathalyzer_value !== newValues.breathalyzer_value) {
    lines.push(
      `Алкоголь: ${displayValue(oldValues.breathalyzer_value)} → ${displayValue(newValues.breathalyzer_value)}`,
    );
  }
  const drug = (values: Record<string, unknown>) =>
    values.drug_intoxication === true
      ? "Положительный"
      : values.drug_intoxication === false
        ? "Отрицательный"
        : "—";
  if (drug(oldValues) !== drug(newValues)) {
    lines.push(`Наркотест: ${drug(oldValues)} → ${drug(newValues)}`);
  }
  const issues = (values: Record<string, unknown>) => {
    const list = values.mechanic_issues;
    return Array.isArray(list) && list.length ? list.join(", ") : "—";
  };
  if (issues(oldValues) !== issues(newValues)) {
    lines.push(`Замечания: ${issues(oldValues)} → ${issues(newValues)}`);
  }
  return lines;
}

function lookup(value: string, company = false) {
  window.dispatchEvent(
    new CustomEvent(company ? "transport-shield:company" : "transport-shield:open-customer", { detail: value }),
  );
  window.scrollTo(0, 0);
}

export function CheckCard({
  item,
  close,
  onComplete,
  onCorrect,
  onSummon,
  onRepeat,
  onAnnul,
  employeeRole,
  employeePointId,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const historyKey = `${item.docId}:${item.version ?? 0}`;
  const [historyState, setHistoryState] = useState<{ key: string; events: HistoryEvent[] }>({
    key: "",
    events: [],
  });
  const historyLoading = historyState.key !== historyKey;
  const history = historyLoading ? [] : historyState.events;

  useLayoutEffect(() => {
    const d = dialog.current!;
    const small = matchMedia("(max-width: 1099px)");
    function present() {
      if (d.open) d.close();
      if (small.matches) d.showModal();
      else d.show();
    }
    present();
    small.addEventListener("change", present);
    return () => {
      small.removeEventListener("change", present);
      d.close();
    };
  }, []);

  useEffect(() => {
    let current = true;
    const endpoint = employeeRole ? "/api/employee/inspections/history" : "/api/admin/inspections/history";
    fetch(`${endpoint}?id=${encodeURIComponent(item.docId)}`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : { events: [] }))
      .then((body) => {
        if (!current) return;
        setHistoryState({
          key: historyKey,
          events: Array.isArray(body?.events) ? (body.events as HistoryEvent[]) : [],
        });
      })
      .catch(() => {
        if (current) setHistoryState({ key: historyKey, events: [] });
      });
    return () => {
      current = false;
    };
  }, [historyKey, item.docId, employeeRole]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const docs = item.documents;
  const drugText =
    item.drugIntoxication === true
      ? "Положительный"
      : item.drugIntoxication === false
        ? "Отрицательный"
        : "—";
  const showMedicalDetails =
    item.medicStatus === "Допущен" || item.medicStatus === "Не допущен" || item.medicTime !== "—";
  const showMechanicDetails =
    item.mechanicStatus === "Допущен" || item.mechanicStatus === "Не допущен" || item.mechanicTime !== "—";
  const ownStageDone =
    employeeRole === "medic"
      ? item.medicStatus === "Допущен" || item.medicStatus === "Не допущен"
      : item.mechanicStatus === "Допущен" || item.mechanicStatus === "Не допущен";
  const ownStageRequired =
    employeeRole === "medic"
      ? item.inspectionScope !== "mechanic"
      : employeeRole === "mechanic"
        ? item.inspectionScope !== "medical"
        : false;
  const otherStageDone =
    employeeRole === "medic"
      ? item.mechanicStatus === "Допущен" || item.mechanicStatus === "Не допущен"
      : employeeRole === "mechanic"
        ? item.medicStatus === "Допущен" || item.medicStatus === "Не допущен"
        : false;
  const pointMatches =
    employeePointId != null &&
    (item.inspectionPointId == null || item.inspectionPointId === employeePointId);
  // An active inspection without completed stages may be accepted by an
  // employee of any active point. Once the other stage is already done, the
  // inspection must belong to the employee's point.
  const pointAllowsOwnStage = !otherStageDone || pointMatches;
  const canCompleteOwnStage =
    Boolean(employeeRole) &&
    Boolean(onComplete) &&
    ownStageRequired &&
    !ownStageDone &&
    (item.status === "Ожидание" || item.status === "Явиться") &&
    pointAllowsOwnStage;

  return (
    <dialog
      ref={dialog}
      className="inspection"
      aria-label={`Осмотр № ${item.docId}`}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div className="sheet-top">
        Осмотр № {item.docId}
        <button aria-label="Закрыть осмотр" title="Закрыть осмотр" onClick={close}>
          <X />
        </button>
      </div>
      <div className="inspection-body">
        <small>{item.date}</small>
        {item.status === "Ожидание" && <InspectionWait since={item.dateISO} />}
        {item.status === "Просрочен" && <small>Срок ожидания истёк через 12 часов</small>}
        {item.repeatOfInspectionId != null && <small>Повторный осмотр по заявке № {item.repeatOfInspectionId}</small>}
        <h2>
          <button className="link" onClick={() => lookup(item.driver)}>
            {item.driver}
          </button>
        </h2>
        <button className="link" onClick={() => lookup(item.customer, true)}>
          {item.customer}
        </button>{" "}
        · ID {String(item.id).split("_")[0]}
        {item.isBlacklisted && <p className="danger">Примечание</p>}
        <p className="mt-3">
          <Status value={item.status} />
        </p>
        {item.status === "Аннулирован" && (
          <section className="annul-info">
            <h3>Аннулирование</h3>
            <p>{item.annulledReason || "Причина не указана"}</p>
            <small>
              {item.annulledByName || "—"} · {formatDateTime(item.annulledAt)}
            </small>
          </section>
        )}
        <section>
          <h3>Автомобиль</h3>
          {item.car.number} · {item.car.brand}
        </section>
        <section>
          <h3>Документы</h3>
          <dl>
            <dt>ВУ {docs.license}</dt>
            <dd>до {docs.licenseExpires}</dd>
            <dt>Медсправка</dt>
            <dd>{docs.medical}</dd>
            <dt>Техосмотр</dt>
            <dd>{docs.inspection}</dd>
          </dl>
        </section>
        {item.inspectionScope !== "mechanic" && (
          <section>
            <h3>
              <Stethoscope size={20} />
              Медосмотр
            </h3>
            <Status value={item.medicStatus} />
            <p>
              {item.medic} · {item.medicTime}
            </p>
            {showMedicalDetails && (
              <dl>
                <dt>Давление</dt>
                <dd>
                  {item.bloodPressureSystolic != null && item.bloodPressureDiastolic != null
                    ? `${item.bloodPressureSystolic}/${item.bloodPressureDiastolic}`
                    : "—"}
                </dd>
                <dt>Алкоголь, мг/л</dt>
                <dd>{item.alcohol != null ? Number(item.alcohol).toFixed(2) : "—"}</dd>
                <dt>Наркотест</dt>
                <dd className={item.drugIntoxication === true ? "danger" : ""}>{drugText}</dd>
              </dl>
            )}
          </section>
        )}
        {item.inspectionScope !== "medical" && (
          <section>
            <h3>
              <Wrench size={20} />
              Техосмотр
            </h3>
            <Status value={item.mechanicStatus} />
            <p>
              {item.mechanic} · {item.mechanicTime}
            </p>
            {showMechanicDetails && (
              <p>{item.mechanicReasons?.length ? item.mechanicReasons.join(", ") : "Без замечаний"}</p>
            )}
          </section>
        )}
        <section className="history">
          <h3>История</h3>
          {historyLoading ? (
            <p>Загрузка истории…</p>
          ) : history.length === 0 ? (
            <p>Нет записей об изменениях</p>
          ) : (
            <ol>
              {history.map((event) => {
                const lines = [...eventDetails(event), ...eventChanges(event)];
                return (
                  <li key={event.id}>
                    <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
                    <strong>
                      {historyLabel(event.action, event.reason)}
                      {event.actor_name ? ` · ${event.actor_name}` : ""}
                    </strong>
                    {event.reason && event.action !== "repeat_created" && (
                      <p>Причина: {event.reason}</p>
                    )}
                    {lines.map((line, index) => (
                      <p key={index}>{line}</p>
                    ))}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
      {employeeRole ? (
        canCompleteOwnStage && (
          <fieldset className="decisions" disabled={busy}>
            <button className="pill solid" onClick={onComplete}>
              {employeeRole === "medic" ? "Провести медосмотр" : "Провести техосмотр"}
            </button>
          </fieldset>
        )
      ) : (
        <>
          {item.status === "Ожидание" && (
            <fieldset className="decisions" disabled={busy}>
              <button className="pill solid" onClick={onComplete}>
                Оформить результат
              </button>
              <button className="underline" onClick={() => onSummon && run(onSummon)}>
                Вызвать на пункт
              </button>
              <button className="pill danger" onClick={onAnnul}>
                Аннулировать
              </button>
            </fieldset>
          )}
          {item.status === "Явиться" && (
            <fieldset className="decisions" disabled={busy}>
              <button className="pill solid" onClick={onComplete}>
                Оформить результат
              </button>
              <button className="pill danger" onClick={onAnnul}>
                Аннулировать
              </button>
            </fieldset>
          )}
          {(item.status === "Допущен" || item.status === "Не допущен") && (
            <fieldset className="decisions" disabled={busy}>
              <button className="pill solid" onClick={onCorrect}>
                Исправить результат
              </button>
              <button className="pill" onClick={() => onRepeat && run(onRepeat)}>
                Повторный осмотр
              </button>
              <button className="pill danger" onClick={onAnnul}>
                Аннулировать
              </button>
            </fieldset>
          )}
          {item.status === "Просрочен" && (
            <fieldset className="decisions" disabled={busy}>
              <button className="pill" onClick={() => onRepeat && run(onRepeat)}>
                Повторный осмотр
              </button>
              <button className="pill danger" onClick={onAnnul}>
                Аннулировать
              </button>
            </fieldset>
          )}
          {item.status === "Аннулирован" && (
            <fieldset className="decisions" disabled={busy}>
              <button className="pill" onClick={() => onRepeat && run(onRepeat)}>
                Повторный осмотр
              </button>
            </fieldset>
          )}
        </>
      )}
    </dialog>
  );
}
