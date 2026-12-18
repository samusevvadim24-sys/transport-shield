"use client";

import { useId, useState } from "react";
import { Modal } from "../../../Modal";
import { priceError, validPrices } from "@/lib/inspection-prices";
import type { InspectionPointInput } from "@/services/settings.service";

interface InspectionPointCreateModalProps {
  onClose: () => void;
  onCreate: (values: InspectionPointInput) => Promise<string | null>;
}

const inputClass = "field";

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

export default function InspectionPointCreateModal({ onClose, onCreate }: InspectionPointCreateModalProps) {
  const formId = useId();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [medicSurname, setMedicSurname] = useState("");
  const [mechanicSurname, setMechanicSurname] = useState("");
  const [medicalPrice, setMedicalPrice] = useState(0.9);
  const [mechanicPrice, setMechanicPrice] = useState(0.9);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Укажите название пункта осмотра");
      return;
    }
    if (!validPrices(medicalPrice, mechanicPrice)) {
      setError(priceError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const createError = await onCreate({
        name: trimmedName,
        address: address.trim(),
        medic_surname: medicSurname.trim(),
        mechanic_surname: mechanicSurname.trim(),
        medical_exam_price: medicalPrice,
        mechanic_exam_price: mechanicPrice,
      });
      if (createError) {
        setError(createError);
        setSaving(false);
        return;
      }
      onClose();
    } catch {
      setError("Не удалось создать пункт осмотра. Попробуйте ещё раз.");
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Новый пункт осмотра"
      subtitle="После создания пункт появится в списке, а вы сможете заполнить или изменить его данные."
      size="regular"
      busy={saving}
      onClose={onClose}
      dismissOutside
      actions={
        <>
          <button type="button" disabled={saving} onClick={onClose}>Отмена</button>
          <button type="submit" form={formId} disabled={saving}>
            {saving ? "Создание…" : "Создать пункт"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          {error && (
            <p role="alert" className="form-error sm:col-span-2">{error}</p>
          )}
          <Field label="Название пункта" className="sm:col-span-2">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например, Пункт №3"
              autoFocus
              maxLength={200}
            />
          </Field>
          <Field label="Адрес пункта" className="sm:col-span-2">
            <input
              className={inputClass}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Адрес пункта предрейсового осмотра"
            />
          </Field>
          <Field label="Фамилия медика">
            <input
              className={inputClass}
              value={medicSurname}
              onChange={(e) => setMedicSurname(e.target.value)}
              placeholder="Фамилия"
            />
          </Field>
          <Field label="Фамилия механика">
            <input
              className={inputClass}
              value={mechanicSurname}
              onChange={(e) => setMechanicSurname(e.target.value)}
              placeholder="Фамилия"
            />
          </Field>
          <Field label="Стоимость медосмотра, BYN">
            <input
              className={inputClass}
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={medicalPrice}
              onChange={(e) => setMedicalPrice(Number(e.target.value))}
            />
          </Field>
          <Field label="Стоимость мехосмотра, BYN">
            <input
              className={inputClass}
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={mechanicPrice}
              onChange={(e) => setMechanicPrice(Number(e.target.value))}
            />
          </Field>
        </fieldset>
      </form>
    </Modal>
  );
}
