import React, { useState } from "react";
import { Wine, Wrench, Activity } from "lucide-react";
import { Modal } from "../../../Modal";
import { Inspection } from "../../../../../types/database.types";
import { updateInspectionMedical } from "../../../../../services/customer-tab.service";

interface RejectInspectionModalProps {
  isOpen: boolean;
  inspection: Inspection | null;
  rejectReasons: {
    firstAidKit: boolean;
    extinguisher: boolean;
    baldTires: boolean;
    bodyDamage: boolean;
    lightsFault: boolean;
  };
  onClose: () => void;
  enterReading: (key: string) => void;
  getFormattedAlcoholNumber: () => number;
  setRejectReasons: React.Dispatch<
    React.SetStateAction<{
      firstAidKit: boolean;
      extinguisher: boolean;
      baldTires: boolean;
      bodyDamage: boolean;
      lightsFault: boolean;
    }>
  >;
  onExecute: () => void;
}

export default function RejectInspectionModal({
  isOpen,
  inspection,
  rejectReasons,
  onClose,
  enterReading,
  getFormattedAlcoholNumber,
  setRejectReasons,
  onExecute,
}: RejectInspectionModalProps) {
  const [systolic, setSystolic] = useState(inspection?.bloodPressureSystolic?.toString() ?? "120");
  const [diastolic, setDiastolic] = useState(inspection?.bloodPressureDiastolic?.toString() ?? "80");
  const [drugIntoxication, setDrugIntoxication] = useState(inspection?.drugIntoxication ?? false);
  const [savingMedical, setSavingMedical] = useState(false);
  const [message, setMessage] = useState("");

  if (!isOpen || !inspection) return null;

  // formatInspectionItem exposes the scope as inspectionScope.
  // Fall back to inspection_scope for compatibility with any raw Inspection objects.
  const scope =
    inspection.inspectionScope ??
    (inspection as Inspection & { inspection_scope?: string }).inspection_scope ??
    "both";
  const showMedical = scope === "medical" || scope === "both";
  const showMechanic = scope === "mechanic" || scope === "both";

  const alcoholValue = getFormattedAlcoholNumber();
  const alcoholDisplay = alcoholValue.toFixed(2);
  const systolicNumber = systolic.trim() ? Number(systolic) : null;
  const diastolicNumber = diastolic.trim() ? Number(diastolic) : null;
  const hasPressure =
    systolicNumber !== null &&
    diastolicNumber !== null &&
    Number.isFinite(systolicNumber) &&
    Number.isFinite(diastolicNumber);
  const pressureOutOfRange =
    !hasPressure || systolicNumber < 90 || systolicNumber > 140 || diastolicNumber < 60 || diastolicNumber > 90;
  const medicalNotAdmitted = pressureOutOfRange || drugIntoxication || alcoholValue !== 0;
  const mechanicNotAdmitted = Object.values(rejectReasons).some(Boolean);

  const handleAlcoholInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (/^\d$/.test(e.key) || e.key === "Backspace") {
      e.preventDefault();
      enterReading(e.key);
    }
  };

  const handleExecute = async () => {
    setMessage("");
    if (showMedical) {
      if (!hasPressure) {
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

      setSavingMedical(true);
      try {
        const now = new Date().toISOString();
        const { error } = await updateInspectionMedical(
          inspection.docId,
          now,
          alcoholValue,
          systolicNumber,
          diastolicNumber,
          drugIntoxication,
        );
        if (error) {
          setMessage(`Не удалось сохранить медицинские показатели: ${error.message}`);
          return;
        }
        onExecute();
      } catch (error) {
        console.error("Ошибка сохранения медицинских показателей:", error);
        setMessage("Не удалось сохранить медицинские показатели.");
      } finally {
        setSavingMedical(false);
      }
      return;
    }

    // Только механик: медицинские параметры не нужны и не сохраняются.
    onExecute();
  };

  return (
    <Modal
      title="Проведение осмотра"
      subtitle={`${inspection.driver} · ${inspection.car.number}`}
      onClose={onClose}
      busy={savingMedical}
      size={showMedical && showMechanic ? "wide" : "regular"}
      actions={
        <>
          {message && (
            <p role="alert" className="form-error">
              {message}
            </p>
          )}
          <button onClick={onClose} disabled={savingMedical}>
            Отмена
          </button>
          <button onClick={handleExecute} disabled={savingMedical}>
            {savingMedical ? "Сохранение…" : "Сохранить результаты осмотра"}
          </button>
        </>
      }
    >
      <div className="exam-stages" onChange={() => setMessage("")}>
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
                  <span className="key-hint text-xs text-slate-400">(вводите цифры с клавиатуры)</span>
                </label>
                <input
                  id="alcohol"
                  aria-label="Показания алкотестера"
                  type="text"
                  readOnly
                  onKeyDown={handleAlcoholInputKeyDown}
                  value={alcoholDisplay}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-mono font-bold text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
                  placeholder="0.00"
                />
                <div className="touch-keys" role="group" aria-label="Ввод показаний">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Backspace"].map((key) => (
                    <button type="button" key={key} disabled={savingMedical} onClick={() => enterReading(key)}
                      aria-label={key === "Backspace" ? "Стереть цифру" : key === "Clear" ? "Обнулить" : key} title={key === "Backspace" ? "Стереть цифру" : key === "Clear" ? "Обнулить" : key}>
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
                    <label htmlFor="sys" className="mb-1 block text-xs text-slate-500">Верхнее</label>
                    <input
                      id="sys"
                      type="number"
                      inputMode="numeric"
                      aria-label="Верхнее давление"
                      min={50}
                      max={300}
                      value={systolic}
                      onChange={(e) => setSystolic(e.target.value)}
                      placeholder="120"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="dia" className="mb-1 block text-xs text-slate-500">Нижнее</label>
                    <input
                      id="dia"
                      type="number"
                      inputMode="numeric"
                      aria-label="Нижнее давление"
                      min={30}
                      max={200}
                      value={diastolic}
                      onChange={(e) => setDiastolic(e.target.value)}
                      placeholder="80"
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
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={drugIntoxication}
                  onChange={(e) => setDrugIntoxication(e.target.checked)}
                  className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                />
                <span className={drugIntoxication ? "font-semibold text-rose-600" : ""}>
                  Наркотическое опьянение
                </span>
              </label>
              <p className="mt-1 text-xs">
                {medicalNotAdmitted ? (
                  <span className="font-medium text-rose-600">Статус медика: Не допущен</span>
                ) : (
                  <span className="font-medium text-emerald-600">Статус медика: Допущен</span>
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
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={rejectReasons.firstAidKit}
                  onChange={(e) => setRejectReasons({ ...rejectReasons, firstAidKit: e.target.checked })}
                  className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                />
                <span>Отсутствие аптечки</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={rejectReasons.extinguisher}
                  onChange={(e) => setRejectReasons({ ...rejectReasons, extinguisher: e.target.checked })}
                  className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                />
                <span>Отсутствие огнетушителя</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={rejectReasons.baldTires}
                  onChange={(e) => setRejectReasons({ ...rejectReasons, baldTires: e.target.checked })}
                  className="rounded bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors"
                />
                <span>Лысая резина</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={rejectReasons.bodyDamage}
                  onChange={(e) => setRejectReasons({ ...rejectReasons, bodyDamage: e.target.checked })}
                  className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                />
                <span>Повреждение кузова или салона</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-white p-2 border border-slate-200 hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={rejectReasons.lightsFault}
                  onChange={(e) => setRejectReasons({ ...rejectReasons, lightsFault: e.target.checked })}
                  className="rounded border-slate-300 text-[var(--ink)] focus:ring-[var(--ink)]"
                />
                <span>Неисправность световых приборов</span>
              </label>
            </div>
            <p className="mt-2 text-xs">
              {mechanicNotAdmitted ? (
                <span className="font-medium text-rose-600">Статус механика: Не допущен</span>
              ) : (
                <span className="font-medium text-emerald-600">Статус механика: Допущен</span>
              )}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
