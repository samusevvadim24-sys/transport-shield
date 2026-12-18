"use client";

import { useId, useState } from "react";
import { Modal } from "../../../Modal";
import type { Employee, EmployeeRole, InspectionPoint } from "@/types/database.types";

export interface EmployeeFormValues {
  login: string;
  surname: string;
  role: EmployeeRole;
  inspection_point_id: number;
  password: string;
}

interface EmployeeFormModalProps {
  employee: Employee | null;
  points: InspectionPoint[];
  onClose: () => void;
  onSubmit: (values: EmployeeFormValues) => Promise<string | null>;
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

export default function EmployeeFormModal({ employee, points, onClose, onSubmit }: EmployeeFormModalProps) {
  const formId = useId();
  const [login, setLogin] = useState(employee?.login ?? "");
  const [surname, setSurname] = useState(employee?.surname ?? "");
  const [role, setRole] = useState<EmployeeRole>(employee?.role ?? "medic");
  const [pointId, setPointId] = useState<number>(() => {
    if (employee?.inspection_point_id && points.some((point) => point.id === employee.inspection_point_id)) {
      return employee.inspection_point_id;
    }
    return points[0]?.id ?? 0;
  });
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = Boolean(employee);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const trimmedLogin = login.trim();
    const trimmedSurname = surname.trim();
    if (trimmedLogin.length < 3 || trimmedLogin.length > 50 || /\s/.test(trimmedLogin)) {
      setError("Логин должен содержать от 3 до 50 символов без пробелов");
      return;
    }
    if (trimmedSurname.length > 100) {
      setError("Фамилия не должна превышать 100 символов");
      return;
    }
    if (!pointId || !points.some((point) => point.id === pointId)) {
      setError("Укажите пункт осмотра");
      return;
    }
    if (!editing && password.trim().length < 6) {
      setError("Пароль должен содержать минимум 6 символов");
      return;
    }
    if (editing && password.trim() && password.trim().length < 6) {
      setError("Пароль должен содержать минимум 6 символов");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const submitError = await onSubmit({
        login: trimmedLogin,
        surname: trimmedSurname,
        role,
        inspection_point_id: pointId,
        password: password.trim(),
      });
      if (submitError) {
        setError(submitError);
        setSaving(false);
        return;
      }
      onClose();
    } catch {
      setError("Не удалось сохранить сотрудника. Попробуйте ещё раз.");
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? "Изменить сотрудника" : "Новый сотрудник"}
      subtitle={
        editing
          ? "Изменение роли или пункта осмотра применяется при следующем входе сотрудника."
          : "Сотрудник сможет войти по указанному логину и паролю."
      }
      size="regular"
      busy={saving}
      onClose={onClose}
      dismissOutside
      actions={
        <>
          <button type="button" disabled={saving} onClick={onClose}>
            Отмена
          </button>
          <button type="submit" form={formId} disabled={saving}>
            {saving ? "Сохранение…" : editing ? "Сохранить изменения" : "Создать сотрудника"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          {error && (
            <p role="alert" className="form-error sm:col-span-2">
              {error}
            </p>
          )}
          <Field label="Логин">
            <input
              className={inputClass}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder="Например, medic1"
              autoComplete="off"
              autoFocus
              maxLength={50}
            />
          </Field>
          <Field label="Фамилия">
            <input
              className={inputClass}
              value={surname}
              onChange={(e) => setSurname(e.target.value)}
              placeholder="Например, Иванов"
              autoComplete="off"
              maxLength={100}
            />
          </Field>
          <Field label="Роль">
            <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as EmployeeRole)}>
              <option value="medic">Медик</option>
              <option value="mechanic">Механик</option>
            </select>
          </Field>
          <Field label="Пункт осмотра">
            <select
              className={inputClass}
              value={pointId}
              onChange={(e) => setPointId(Number(e.target.value))}
            >
              {points.map((point) => (
                <option key={point.id} value={point.id}>
                  {point.name || `Пункт №${point.id}`}
                </option>
              ))}
            </select>
          </Field>
          <Field label={editing ? "Новый пароль (необязательно)" : "Пароль"} className="sm:col-span-2">
            <input
              className={inputClass}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={editing ? "Оставьте пустым, чтобы не менять пароль" : "Минимум 6 символов"}
              maxLength={200}
            />
          </Field>
          {editing && (
            <p className="text-xs text-slate-500 sm:col-span-2">
              При смене пароля активные сессии сотрудника будут завершены.
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
