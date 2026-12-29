"use client";

import React, { useState } from "react";
import { Wine, Wrench, Activity } from "lucide-react";
import { Modal } from "../../../Modal";
import { useInspectionClock } from "../../../InspectionWait";
import { inspectionDeadline } from "@/lib/inspection-deadline";
import type { Inspection } from "@/types/database.types";
import { completeInspection, correctInspection } from "@/services/customer-tab.service";
import { completeInspectionStage } from "@/services/employee.service";

const DEFECTS = [
  { key: "firstAidKit", label: "Отсутствие аптечки" },
  { key: "extinguisher", label: "Отсутствие огнетушителя" },
  { key: "baldTires", label: "Лысая резина" },
  { key: "bodyDamage", label: "Повреждение кузова или салона" },
  { key: "lightsFault", label: "Неисправность световых приборов" },
] as const;

type DefectKey = (typeof DEFECTS)[number]["key"];
type DefectState = Record<DefectKey, boolean>;
const KNOWN_ISSUES = new Set<string>(DEFECTS.map((d) => d.label));

interface InspectionResultModalProps {
  isOpen: boolean;
  inspection: Inspection | null;
  mode: "complete" | "correct";
  onClose: () => void;
  onSaved: (message: string) => void;
  onConflict: (message: string) => void;
  employeeRole?: "medic" | "mechanic";
}

export default function InspectionResultModal({
  isOpen,
  inspection,
  mode,
  onClose,
  onSaved,
  onConflict,
  employeeRole,
}: InspectionResultModalProps) {
  const initialIssues = inspection?.mechanicReasons ?? [];
  const previous = mode === "correct" ? inspection : null;
  const [systolic, setSystolic] = useState(String(previous?.bloodPressureSystolic ?? ""));
  const [diastolic, setDiastolic] = useState(String(previous?.bloodPressureDiastolic ?? ""));
  const [drug, setDrug] = useState<boolean | null>(previous?.drugIntoxication ?? null);
  // A saved reading is displayed until edited. It never occupies a digit of a new reading.
  const [typedDigits, setTypedDigits] = useState<string | null>(null);
  const alcoholDigits = typedDigits ?? (previous?.alcohol == null ? "" : String(Math.round(previous.alcohol * 100)));
  const [reasons, setReasons] = useState<DefectState>(() => ({
    firstAidKit: initialIssues.includes("Отсутствие аптечки"),
    extinguisher: initialIssues.includes("Отсутствие огнетушителя"),
    baldTires: initialIssues.includes("Лысая резина"),
    bodyDamage: initialIssues.includes("Повреждение кузова или салона"),
    lightsFault: initialIssues.includes("Неисправность световых приборов"),
  }));
  const [extraIssues] = useState<string[]>(() => initialIssues.filter((issue) => !KNOWN_ISSUES.has(issue)));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const deadline = isOpen && mode === "complete" ? inspectionDeadline(inspection?.dateISO) : null;
  const now = useInspectionClock(deadline);
  const expired = deadline != null && now >= deadline;
  const expiryMessage = "Срок действия заявки истёк. Оформить результат можно только по новой заявке.";

  if (!isOpen || !inspection) return null;

  const scope =
    inspection.inspectionScope ??
    (inspection as Inspection & { inspection_scope?: string }).inspection_scope ??
    "both";
  const needsMedical = scope === "medical" || scope === "both";
  const needsMechanic = scope === "mechanic" || scope === "both";
  const medCompleted = inspection.medicStatus === "Допущен" || inspection.medicStatus === "Не допущен";
  const mechCompleted = inspection.mechanicStatus === "Допущен" || inspection.mechanicStatus === "Не допущен";
  const employeeStage =
    employeeRole === "medic" ? "medical" : employeeRole === "mechanic" ? "mechanic" : null;
  // Administrators complete only the remaining stages; employees always work
  // with their own single stage.
  const showMedical =
    needsMedical &&
    (mode === "correct" || !medCompleted) &&
    (!employeeStage || employeeStage === "medical");
  const showMechanic =
    needsMechanic &&
    (mode === "correct" || !mechCompleted) &&
    (!employeeStage || employeeStage === "mechanic");

  const tooManyDigits = alcoholDigits.length > 3;
  const alcoholValue = !alcoholDigits || tooManyDigits ? null : Number(alcoholDigits) / 100;
  const alcoholDisplay = alcoholValue === null ? alcoholDigits : alcoholValue.toFixed(2).replace(".", ",");
  const systolicNumber = systolic.trim() ? Number(systolic) : null;
  const diastolicNumber = diastolic.trim() ? Number(diastolic) : null;
  const pressureComplete = systolicNumber !== null && diastolicNumber !== null;
  const pressureSanityValid =
    pressureComplete &&
    Number.isInteger(systolicNumber) &&
    Number.isInteger(diastolicNumber) &&
    systolicNumber >= 50 &&
    systolicNumber <= 300 &&
    diastolicNumber >= 30 &&
    diastolicNumber <= 200 &&
    systolicNumber > diastolicNumber;
  const pressureOutOfRange =
    pressureSanityValid &&
    (systolicNumber < 90 || systolicNumber > 140 || diastolicNumber < 60 || diastolicNumber > 90);
  const medicalComplete = !showMedical || (pressureSanityValid && alcoholValue !== null && drug !== null);
  const medicalOk =
    !showMedical ||
    (pressureSanityValid &&
      systolicNumber >= 90 &&
      systolicNumber <= 140 &&
      diastolicNumber >= 60 &&
      diastolicNumber <= 90 &&
      alcoholValue === 0 &&
      drug === false);

  const selectedIssues = DEFECTS.filter((defect) => reasons[defect.key]).map((defect) => defect.label);
  const allIssues = [...selectedIssues, ...extraIssues];
  const mechanicOk = !showMechanic || allIssues.length === 0;
  const effectiveMedicalOk = needsMedical
    ? showMedical
      ? medicalOk
      : inspection.medicStatus === "Допущен"
    : true;
  const effectiveMechanicOk = needsMechanic
    ? showMechanic
      ? mechanicOk
      : inspection.mechanicStatus === "Допущен"
    : true;
  const allStagesResolved =
    (!needsMedical || (showMedical ? medicalComplete : medCompleted)) &&
    (!needsMechanic || (showMechanic ? true : mechCompleted));
  const overallOk = effectiveMedicalOk && effectiveMechanicOk;
  const canPreviewOverall = allStagesResolved && (!showMedical || medicalComplete);

  const appendDigit = (digit: string) => {
    setMessage("");
    setTypedDigits((prev) => ((prev ?? "") + digit).slice(0, 4));
  };
  const backspaceDigit = () => {
    setMessage("");
    setTypedDigits((prev) => (prev ?? alcoholDigits).slice(0, -1));
  };
  const clearDigits = () => {
    setMessage("");
    setTypedDigits("");
  };

  const handleAlcoholInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (saving || e.altKey || e.metaKey || e.ctrlKey) return;
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      appendDigit(e.key);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      backspaceDigit();
    } else if (e.key === "Delete") {
      e.preventDefault();
      clearDigits();
    }
  };

  const handleExecute = async () => {
    if (saving) return;
    if (deadline != null && Date.now() >= deadline) {
      setMessage(expiryMessage);
      return;
    }
    setMessage("");
    if (mode === "complete" && !showMedical && !showMechanic) {
      setMessage("Нет незавершённых этапов осмотра.");
      return;
    }
    if (showMedical) {
      if (!pressureComplete) {
        setMessage("Укажите оба показания давления.");
        return;
      }
      if (!Number.isInteger(systolicNumber) || systolicNumber < 50 || systolicNumber > 300) {
        setMessage("Укажите верхнее давление от 50 до 300 мм рт. ст.");
        return;
      }
      if (!Number.isInteger(diastolicNumber) || diastolicNumber < 30 || diastolicNumber > 200) {
        setMessage("Укажите нижнее давление от 30 до 200 мм рт. ст.");
        return;
      }
      if (systolicNumber <= diastolicNumber) {
        setMessage("Верхнее давление должно быть выше нижнего.");
        return;
      }
      if (alcoholValue === null) {
        setMessage("Введите показания алкотестера.");
        return;
      }
      if (drug === null) {
        setMessage("Выберите результат теста на наркотическое опьянение.");
        return;
      }
    }
    const trimmedReason = reason.trim();
    if (mode === "correct" && trimmedReason.length < 3) {
      setMessage("Укажите причину исправления (не менее 3 символов).");
      return;
    }

    const medical = showMedical
      ? {
          systolic: systolicNumber as number,
          diastolic: diastolicNumber as number,
          alcohol: alcoholValue as number,
          drug: drug as boolean,
        }
      : null;
    const mechanic = showMechanic ? { issues: allIssues } : null;

    setSaving(true);
    try {
      const result = employeeRole
        ? await completeInspectionStage(inspection.docId, inspection.version ?? 1, { medical, mechanic })
        : mode === "complete"
          ? await completeInspection(inspection.docId, inspection.version ?? 1, { medical, mechanic })
          : await correctInspection(inspection.docId, inspection.version ?? 1, trimmedReason, { medical, mechanic });

      if (result.error) {
        if (result.code === "PT409") {
          onConflict(result.error.message);
          return;
        }
        setMessage(result.error.message);
        return;
      }
      const data = result.data as { overall_status?: string } | null;
      if (mode === "correct") {
        onSaved(data?.overall_status ? `Результат исправлен: ${data.overall_status}` : "Результат осмотра исправлен");
      } else if (data?.overall_status === "Допущен" || data?.overall_status === "Не допущен") {
        onSaved(`Осмотр завершён: ${data.overall_status}`);
      } else {
        onSaved("Этап осмотра завершён");
      }
    } catch (error) {
      console.error("Ошибка сохранения результатов осмотра:", error);
      setMessage("Не удалось сохранить результаты осмотра.");
    } finally {
      setSaving(false);
    }
  };

  const modalTitle =
    mode === "correct"
      ? "Исправление результата осмотра"
      : employeeRole === "medic"
        ? "Проведение медицинского осмотра"
        : employeeRole === "mechanic"
          ? "Проведение технического осмотра"
          : "Проведение осмотра";
  const submitLabel = saving
    ? "Сохранение…"
    : mode === "correct"
      ? "Сохранить исправление"
      : employeeRole
        ? "Завершить этап"
        : "Завершить осмотр";

  return (
    <Modal
      title={modalTitle}
      subtitle={`${inspection.driver} · ${inspection.car.number} · Заявка № ${inspection.docId}`}
      onClose={onClose}
      busy={saving}
      size={showMedical && showMechanic ? "wide" : "regular"}
      actions={
        <>
          {(expired || message) && (
            <p role="alert" className="form-error">
              {expired ? expiryMessage : message}
            </p>
          )}
          <button onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <button onClick={handleExecute} disabled={saving || expired}>
            {submitLabel}
          </button>
        </>
      }
    >
      <div className="exam-stages" inert={expired || saving} onChange={() => setMessage("")}>
        {mode === "correct" && (
          <div className="exam-stage">
            <label htmlFor="correction-reason" className="mb-1 block text-xs font-medium text-slate-700">
              Причина исправления <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="correction-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Например: ошибка при вводе показаний давления"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
            <p className="mt-1 text-xs text-slate-500">
              Списание за осмотр не создаётся повторно. Изменение будет сохранено в истории осмотра.
            </p>
          </div>
        )}

        {showMedical && (
          <div className="exam-stage">
            <div className="mb-3 flex items-center gap-2 group-title">
              <Wine size={15} />
              <span>Медицинский осмотр</span>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="alcohol" className="mb-1 block text-xs font-medium text-slate-700">
                  Показания алкотестера (мг/л):{" "}
                  <span className="text-xs text-slate-500">До трёх цифр, например 005 = 0,05</span>
                </label>
                <input
                  id="alcohol"
                  aria-label="Показания алкотестера"
                  type="text"
                  inputMode="numeric"
                  readOnly
                  aria-invalid={tooManyDigits}
                  onKeyDown={handleAlcoholInputKeyDown}
                  value={alcoholDisplay}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-mono font-bold text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
                  placeholder="Введите показания"
                />
                {tooManyDigits && <p role="alert" className="form-error">Лишняя цифра. Исправьте показания алкотестера.</p>}
                <div className="touch-keys" role="group" aria-label="Ввод показаний">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Backspace"].map((key) => (
                    <button
                      type="button"
                      key={key}
                      disabled={saving}
                      onClick={() => {
                        if (key === "Backspace") backspaceDigit();
                        else if (key === "Clear") clearDigits();
                        else appendDigit(key);
                      }}
                      aria-label={key === "Backspace" ? "Стереть цифру" : key === "Clear" ? "Очистить" : key}
                      title={key === "Backspace" ? "Стереть цифру" : key === "Clear" ? "Очистить" : key}
                    >
                      {key === "Backspace" ? "⌫" : key === "Clear" ? "Сброс" : key}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-700">
                  <Activity size={14} className="text-teal-700" />
                  <span>Артериальное давление (мм рт. ст.)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="sys" className="mb-1 block text-xs text-slate-500">
                      Верхнее
                    </label>
                    <input
                      id="sys"
                      type="number"
                      inputMode="numeric"
                      aria-label="Верхнее давление"
                      min={50}
                      max={300}
                      value={systolic}
                      onChange={(e) => setSystolic(e.target.value)}
                      placeholder="—"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="dia" className="mb-1 block text-xs text-slate-500">
                      Нижнее
                    </label>
                    <input
                      id="dia"
                      type="number"
                      inputMode="numeric"
                      aria-label="Нижнее давление"
                      min={30}
                      max={200}
                      value={diastolic}
                      onChange={(e) => setDiastolic(e.target.value)}
                      placeholder="—"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
                    />
                  </div>
                </div>
                {pressureOutOfRange && (
                  <p className="mt-2 rounded-md bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-600">
                    Давление вне допустимого диапазона: 90–140 / 60–90 мм рт. ст.
                  </p>
                )}
              </div>
              <fieldset className="rounded-lg border border-slate-200 bg-white p-2.5">
                <legend className="px-1 text-xs font-medium text-slate-700">Наркотическое опьянение</legend>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-xs transition-colors ${
                      drug === false
                        ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-700"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`drug-${inspection.docId}`}
                      checked={drug === false}
                      onChange={() => {
                        setMessage("");
                        setDrug(false);
                      }}
                      className="accent-emerald-600"
                    />
                    Отрицательный
                  </label>
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-xs transition-colors ${
                      drug === true
                        ? "border-rose-500 bg-rose-50 font-semibold text-rose-700"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`drug-${inspection.docId}`}
                      checked={drug === true}
                      onChange={() => {
                        setMessage("");
                        setDrug(true);
                      }}
                      className="accent-rose-600"
                    />
                    Положительный
                  </label>
                </div>
              </fieldset>
              <p className="mt-1 text-xs">
                {!medicalComplete ? (
                  <span className="font-medium text-slate-500">Заполните все медицинские показатели</span>
                ) : medicalOk ? (
                  <span className="font-medium text-emerald-600">Статус медика: Допущен</span>
                ) : (
                  <span className="font-medium text-rose-600">Статус медика: Не допущен</span>
                )}
              </p>
            </div>
          </div>
        )}

        {showMechanic && (
          <div className="exam-stage">
            <div className="mb-2 flex items-center gap-2 group-title">
              <Wrench size={15} />
              <span>Технический осмотр (Замечания)</span>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs text-slate-700">
              {DEFECTS.map((defect) => (
                <label
                  key={defect.key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={reasons[defect.key]}
                    onChange={(e) => {
                      setMessage("");
                      setReasons({ ...reasons, [defect.key]: e.target.checked });
                    }}
                    className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                  />
                  <span>{defect.label}</span>
                </label>
              ))}
            </div>
            {extraIssues.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">Прочие замечания (сохраняются): {extraIssues.join(", ")}</p>
            )}
            <p className="mt-2 text-xs">
              {mechanicOk ? (
                <span className="font-medium text-emerald-600">Статус механика: Допущен</span>
              ) : (
                <span className="font-medium text-rose-600">Статус механика: Не допущен</span>
              )}
            </p>
          </div>
        )}

        {canPreviewOverall && (
          <p className="text-sm font-semibold">
            Итог по результатам ввода:{" "}
            <span className={overallOk ? "text-emerald-600" : "text-rose-600"}>
              {overallOk ? "Допущен" : "Не допущен"}
            </span>
          </p>
        )}
      </div>
    </Modal>
  );
}
