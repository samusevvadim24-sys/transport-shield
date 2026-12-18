"use client";

import { useEffect, useState } from "react";
import { Building2, LockKeyhole, MapPin, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import {
  createInspectionPoint,
  deleteInspectionPoint,
  fetchAdminInspectionPoints,
  fetchSystemSettings,
  updateInspectionPointSettings,
  updateAdminPassword,
  updateSystemSettings,
  type InspectionPointInput,
  type SystemSettings,
} from "../../../../services/settings.service";
import {
  createEmployee,
  deleteEmployee,
  fetchEmployees,
  updateEmployee,
} from "../../../../services/employees.service";
import type { Employee, InspectionPoint } from "../../../../types/database.types";
import { Wait } from "../../Desk";
import { priceError, validPrices } from "@/lib/inspection-prices";
import InspectionPointCreateModal from "./ui/InspectionPointCreateModal";
import DeleteInspectionPointModal from "./ui/DeleteInspectionPointModal";
import EmployeeFormModal, { type EmployeeFormValues } from "./ui/EmployeeFormModal";
import DeleteEmployeeModal from "./ui/DeleteEmployeeModal";

const EMPTY: SystemSettings = {
  id: 1,
  inspection_point_id: null,
  inspection_point_name: "",
  inspection_point_address: "",
  medic_surname: "",
  mechanic_surname: "",
  medical_exam_price: 0,
  mechanic_exam_price: 0,
  organization_name: "",
  organization_address: "",
  organization_bank_account: "",
  organization_unp: "",
  organization_phone: "",
  organization_email: "",
  organization_director_name: "",
};

type PointFields = Pick<
  SystemSettings,
  | "inspection_point_id"
  | "inspection_point_name"
  | "inspection_point_address"
  | "medic_surname"
  | "mechanic_surname"
  | "medical_exam_price"
  | "mechanic_exam_price"
>;

const EMPTY_POINT_FIELDS: PointFields = {
  inspection_point_id: null,
  inspection_point_name: "",
  inspection_point_address: "",
  medic_surname: "",
  mechanic_surname: "",
  medical_exam_price: 0,
  mechanic_exam_price: 0,
};

function pointFields(point: InspectionPoint | null): PointFields {
  if (!point) return EMPTY_POINT_FIELDS;
  return {
    inspection_point_id: point.id,
    inspection_point_name: point.name,
    inspection_point_address: point.address,
    medic_surname: point.medic_surname,
    mechanic_surname: point.mechanic_surname,
    medical_exam_price: point.medical_exam_price,
    mechanic_exam_price: point.mechanic_exam_price,
  };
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
    <label className={className}>
      {label}
      {children}
    </label>
  );
}

export default function AdminSettingsTab() {
  const [section, select] = useState(0);
  const [points, setPoints] = useState<InspectionPoint[]>([]);
  const [adminPointId, setAdminPointId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [saved, setSaved] = useState(EMPTY);
  const [v, setV] = useState<SystemSettings>(EMPTY);
  const [failed, fail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [deletingOpen, setDeletingOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<Employee | null>(null);
  const [employeeDeleting, setEmployeeDeleting] = useState(false);
  const [employeeDeleteError, setEmployeeDeleteError] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", repeat: "" });
  const [pmsg, setPmsg] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchAdminInspectionPoints(),
      fetchSystemSettings(),
      fetchEmployees().catch(() => [] as Employee[]),
    ])
      .then(([catalog, settings, employeeList]) => {
        if (!active) return;
        const effectiveAdminId = catalog.currentPointId ?? catalog.points[0]?.id ?? null;
        const initialPoint = catalog.points.find((point) => point.id === effectiveAdminId) ?? null;
        const next = { ...settings, ...pointFields(initialPoint) };
        setPoints(catalog.points);
        setAdminPointId(effectiveAdminId);
        setSelectedId(effectiveAdminId);
        setV(next);
        setSaved(next);
        setEmployees(employeeList);
      })
      .catch(() => {
        if (active) fail(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const set = (key: keyof SystemSettings, value: string | number) => setV((x) => ({ ...x, [key]: value }));

  const selectedPoint = points.find((point) => point.id === selectedId) ?? null;

  const notifyPointUpdated = (point: InspectionPoint | null) => {
    window.dispatchEvent(
      new CustomEvent("transport-shield:inspection-point-updated", {
        detail: { name: point?.name.trim() ?? "", address: point?.address.trim() ?? "" },
      }),
    );
  };

  const choosePoint = (id: number) => {
    if (id === selectedId) return;
    const point = points.find((item) => item.id === id);
    if (!point) return;
    setSelectedId(point.id);
    setV((current) => ({ ...current, ...pointFields(point) }));
    setSaved((current) => ({ ...current, ...pointFields(point) }));
    setMsg("");
  };

  const save = async () => {
    if (!selectedId) {
      setMsg("Сначала добавьте пункт осмотра");
      return;
    }
    if (!v.inspection_point_name.trim()) {
      setMsg("Укажите название пункта осмотра");
      return;
    }
    if (!validPrices(v.medical_exam_price, v.mechanic_exam_price)) {
      setMsg(priceError);
      return;
    }
    setSaving(true);
    setMsg("");
    const {
      inspection_point_name,
      inspection_point_address,
      medic_surname,
      mechanic_surname,
      medical_exam_price,
      mechanic_exam_price,
      organization_name,
      organization_address,
      organization_bank_account,
      organization_unp,
      organization_phone,
      organization_email,
      organization_director_name,
    } = v;
    try {
      const [pointResult, orgResult] = await Promise.all([
        updateInspectionPointSettings(selectedId, {
          name: inspection_point_name,
          address: inspection_point_address,
          medic_surname,
          mechanic_surname,
          medical_exam_price,
          mechanic_exam_price,
        }),
        updateSystemSettings({
          organization_name,
          organization_address,
          organization_bank_account,
          organization_unp,
          organization_phone,
          organization_email,
          organization_director_name,
        }),
      ]);
      const error = pointResult.error || orgResult.error;
      if (!error) {
        const updatedPoint = pointResult.data;
        let nextV = v;
        if (updatedPoint) {
          setPoints((current) => current.map((point) => (point.id === updatedPoint.id ? updatedPoint : point)));
          nextV = { ...v, ...pointFields(updatedPoint) };
          setV(nextV);
        }
        setSaved(nextV);
        if (selectedId === adminPointId) {
          const savedPoint = updatedPoint ?? points.find((point) => point.id === selectedId) ?? null;
          if (savedPoint) {
            notifyPointUpdated({
              ...savedPoint,
              name: savedPoint.name.trim(),
              address: savedPoint.address.trim(),
            });
          }
        }
      }
      setMsg(error ? error.message : "Настройки сохранены");
    } catch {
      setMsg("Сбой соединения. Проверьте сохранённые данные.");
    } finally {
      setSaving(false);
    }
  };

  const createPoint = async (values: InspectionPointInput): Promise<string | null> => {
    const { point, error } = await createInspectionPoint(values);
    if (error || !point) return error?.message || "Не удалось создать пункт осмотра";
    const wasWithoutAdminPoint = adminPointId === null;
    setPoints((current) => [...current, point].sort((a, b) => a.id - b.id));
    setSelectedId(point.id);
    setV((current) => ({ ...current, ...pointFields(point) }));
    setSaved((current) => ({ ...current, ...pointFields(point) }));
    setMsg("Пункт осмотра добавлен");
    if (wasWithoutAdminPoint) {
      setAdminPointId(point.id);
      notifyPointUpdated(point);
    }
    return null;
  };

  const confirmDelete = async () => {
    if (!selectedId) return;
    const target = points.find((point) => point.id === selectedId);
    if (!target) return;
    setDeleting(true);
    setDeleteError(null);
    const { fallbackPointId, error } = await deleteInspectionPoint(target.id);
    if (error) {
      setDeleteError(error.message);
      setDeleting(false);
      return;
    }
    const remaining = points.filter((point) => point.id !== target.id);
    const fallback = fallbackPointId !== null ? remaining.find((point) => point.id === fallbackPointId) ?? null : null;
    const nextSelected = fallback ?? remaining[0] ?? null;

    let nextAdminPointId = adminPointId;
    if (adminPointId === target.id || !remaining.some((point) => point.id === adminPointId)) {
      const candidate = fallbackPointId !== null
        ? remaining.find((point) => point.id === fallbackPointId)
        : undefined;
      nextAdminPointId = candidate?.id ?? remaining[0]?.id ?? null;
    }
    const adminPointChanged = nextAdminPointId !== adminPointId;
    const nextAdminPoint = remaining.find((point) => point.id === nextAdminPointId) ?? null;

    setPoints(remaining);
    setAdminPointId(nextAdminPointId);
    setSelectedId(nextSelected?.id ?? null);
    setV((current) => ({ ...current, ...pointFields(nextSelected) }));
    setSaved((current) => ({ ...current, ...pointFields(nextSelected) }));
    setDeleting(false);
    setDeletingOpen(false);
    setMsg("Пункт осмотра удалён");
    if (adminPointChanged) notifyPointUpdated(nextAdminPoint);
    // Employees of the deleted point are transferred to the fallback point.
    const refreshedEmployees = await fetchEmployees().catch(() => null);
    if (refreshedEmployees) setEmployees(refreshedEmployees);
  };

  const submitEmployee = async (values: EmployeeFormValues): Promise<string | null> => {
    if (editingEmployee) {
      const { employee, error } = await updateEmployee(editingEmployee.id, {
        login: values.login,
        role: values.role,
        inspection_point_id: values.inspection_point_id,
        ...(values.password ? { password: values.password } : {}),
      });
      if (error || !employee) return error?.message || "Не удалось обновить сотрудника";
      setEmployees((current) =>
        current
          .map((item) => (item.id === employee.id ? employee : item))
          .sort((a, b) => a.login.localeCompare(b.login, "ru")),
      );
      setMsg(`Сотрудник ${employee.login} обновлён`);
      return null;
    }
    const { employee, error } = await createEmployee(values);
    if (error || !employee) return error?.message || "Не удалось создать сотрудника";
    setEmployees((current) =>
      [...current, employee].sort((a, b) => a.login.localeCompare(b.login, "ru")),
    );
    setMsg(`Сотрудник ${employee.login} добавлен`);
    return null;
  };

  const confirmDeleteEmployee = async () => {
    if (!deletingEmployee) return;
    setEmployeeDeleting(true);
    setEmployeeDeleteError(null);
    const { error } = await deleteEmployee(deletingEmployee.id);
    if (error) {
      setEmployeeDeleteError(error.message);
      setEmployeeDeleting(false);
      return;
    }
    setEmployees((current) => current.filter((item) => item.id !== deletingEmployee.id));
    setMsg(`Сотрудник ${deletingEmployee.login} удалён`);
    setDeletingEmployee(null);
    setEmployeeDeleting(false);
  };

  const change = async () => {
    setPmsg("");
    if (!pw.current || !pw.next) {
      setPmsg("Заполните текущий и новый пароль");
      return;
    }
    if (pw.next !== pw.repeat) {
      setPmsg("Новые пароли не совпадают");
      return;
    }
    const raw = localStorage.getItem("ts_user_session");
    const session = raw ? JSON.parse(raw) : null;
    if (!session?.id || session.role !== "admin") {
      setPmsg("Сессия администратора не найдена");
      return;
    }
    const { error } = await updateAdminPassword(session.id, pw.current, pw.next);
    setPmsg(error ? error.message : "Пароль успешно изменён");
    if (!error) setPw({ current: "", next: "", repeat: "" });
  };

  if (loading) return <Wait>Загрузка настроек…</Wait>;
  if (failed)
    return (
      <div role="alert" className="wait">
        Не удалось загрузить настройки
        <button className="pill" onClick={() => window.location.reload()}>
          Обновить страницу
        </button>
      </div>
    );
  const sections = ["Пункт осмотра", "Организация", "Сотрудники", "Пароль"];
  const icons = [MapPin, Building2, UserRound, LockKeyhole];
  const isEmployeesSection = section === 2;
  const isPasswordSection = section === 3;
  const pointName = (id: number | null) => {
    if (!id) return "Пункт не назначен";
    return points.find((point) => point.id === id)?.name || `Пункт №${id}`;
  };
  const noPoints = section === 0 && points.length === 0;
  return (
    <>
      <div className="preferences">
        <nav aria-label="Настройки">
          {sections.map((label, i) => {
            const Icon = icons[i];
            return (
              <button key={label} aria-current={section === i ? "page" : undefined} onClick={() => select(i)}>
                <Icon size={20} />
                {label}
              </button>
            );
          })}
        </nav>
        <section>
          <h2>
            {sections[section]} {section === 0 && <small>{selectedPoint ? `№ ${selectedPoint.id}` : "Нет пунктов"}</small>}
            {isEmployeesSection && <small>{employees.length}</small>}
          </h2>
          {section === 1 && <p>Общие реквизиты для всех пунктов осмотра.</p>}
          {isEmployeesSection && (
            <div className="employee-manager">
              {employees.length > 0 ? (
                <ul className="employee-list">
                  {employees.map((employee) => (
                    <li key={employee.id} className="employee-row">
                      <div className="employee-info">
                        <strong>{employee.login}</strong>
                        <small>
                          {employee.role === "medic" ? "Медик" : "Механик"} · {pointName(employee.inspection_point_id)}
                        </small>
                      </div>
                      <div className="employee-actions">
                        <button
                          type="button"
                          className="pill"
                          aria-label={`Изменить сотрудника ${employee.login}`}
                          disabled={saving || deleting}
                          onClick={() => {
                            setEditingEmployee(employee);
                            setEmployeeModalOpen(true);
                          }}
                        >
                          <Pencil size={16} />
                          <span>Изменить</span>
                        </button>
                        <button
                          type="button"
                          className="pill danger"
                          aria-label={`Удалить сотрудника ${employee.login}`}
                          disabled={saving || deleting}
                          onClick={() => {
                            setEmployeeDeleteError(null);
                            setDeletingEmployee(employee);
                          }}
                        >
                          <Trash2 size={16} />
                          <span>Удалить</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="point-empty">
                  Сотрудники ещё не созданы. Добавьте медика или механика и привяжите его к пункту осмотра.
                </p>
              )}
              <div className="point-toolbar">
                <button
                  type="button"
                  className="pill"
                  disabled={saving || deleting || points.length === 0}
                  title={points.length === 0 ? "Сначала добавьте пункт осмотра" : undefined}
                  onClick={() => {
                    setEditingEmployee(null);
                    setEmployeeModalOpen(true);
                  }}
                >
                  <Plus size={16} /> Добавить сотрудника
                </button>
              </div>
              <p className="employee-hint">
                Медик проводит только медосмотр, механик — только техосмотр. Сотрудник видит журнал осмотров своего
                пункта, а также водителей и заказчиков без права редактирования.
              </p>
            </div>
          )}
          {section === 0 && (
            <div className="point-manager">
              {points.length > 0 ? (
                <div className="point-list" role="group" aria-label="Пункты осмотра">
                  {points.map((point) => (
                    <button
                      key={point.id}
                      type="button"
                      aria-pressed={point.id === selectedId}
                      disabled={saving || deleting}
                      onClick={() => choosePoint(point.id)}
                    >
                      <span>{point.name || `Пункт №${point.id}`}</span>
                      <small>{point.address || "Адрес не указан"}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="point-empty">
                  Пункты осмотра ещё не созданы. Добавьте первый пункт — он будет назначен администратору по умолчанию.
                </p>
              )}
              <div className="point-toolbar">
                <button
                  type="button"
                  className="pill"
                  disabled={saving || deleting}
                  onClick={() => setCreatingOpen(true)}
                >
                  <Plus size={16} /> Добавить пункт
                </button>
                {selectedPoint && (
                  <button
                    type="button"
                    className="pill danger"
                    disabled={saving || deleting || points.length <= 1}
                    title={points.length <= 1 ? "Нельзя удалить единственный пункт осмотра" : undefined}
                    onClick={() => {
                      setDeleteError(null);
                      setDeletingOpen(true);
                    }}
                  >
                    <Trash2 size={16} /> Удалить пункт
                  </button>
                )}
              </div>
            </div>
          )}
          {!noPoints && !isEmployeesSection && (
            <fieldset disabled={saving} className="fields" key={`${section}-${selectedId ?? "none"}`}>
              {section === 0 ? (
                <>
                  <Field className="sm:col-span-2" label="Название пункта">
                    <input
                      className={inputClass}
                      value={v.inspection_point_name}
                      onChange={(e) => set("inspection_point_name", e.target.value)}
                      placeholder="Пункт №1"
                    />
                  </Field>
                  <Field className="sm:col-span-2" label="Адрес пункта">
                    <input
                      className={inputClass}
                      value={v.inspection_point_address}
                      onChange={(e) => set("inspection_point_address", e.target.value)}
                      placeholder="Адрес пункта предрейсового осмотра"
                    />
                  </Field>
                  <Field label="Фамилия медика">
                    <input
                      className={inputClass}
                      value={v.medic_surname}
                      onChange={(e) => set("medic_surname", e.target.value)}
                      placeholder="Фамилия"
                    />
                  </Field>
                  <Field label="Фамилия механика">
                    <input
                      className={inputClass}
                      value={v.mechanic_surname}
                      onChange={(e) => set("mechanic_surname", e.target.value)}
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
                      value={v.medical_exam_price}
                      onChange={(e) => set("medical_exam_price", Number(e.target.value))}
                    />
                  </Field>
                  <Field label="Стоимость мехосмотра, BYN">
                    <input
                      className={inputClass}
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      value={v.mechanic_exam_price}
                      onChange={(e) => set("mechanic_exam_price", Number(e.target.value))}
                    />
                  </Field>
                </>
              ) : section === 1 ? (
                <>
                  <Field label="Название организации" className="sm:col-span-2">
                    <input
                      className={inputClass}
                      value={v.organization_name}
                      onChange={(e) => set("organization_name", e.target.value)}
                      placeholder="Название организации"
                    />
                  </Field>
                  <Field label="Имя директора">
                    <input
                      className={inputClass}
                      value={v.organization_director_name}
                      onChange={(e) => set("organization_director_name", e.target.value)}
                      placeholder="ФИО директора"
                    />
                  </Field>
                  <Field label="Расчётный счёт">
                    <input
                      className={inputClass}
                      value={v.organization_bank_account}
                      onChange={(e) => set("organization_bank_account", e.target.value)}
                      placeholder="Расчётный счёт"
                    />
                  </Field>
                  <Field label="УНП">
                    <input
                      className={inputClass}
                      inputMode="numeric"
                      value={v.organization_unp}
                      onChange={(e) => set("organization_unp", e.target.value)}
                      placeholder="УНП"
                    />
                  </Field>
                  <Field label="Телефон">
                    <input
                      className={inputClass}
                      inputMode="tel"
                      value={v.organization_phone}
                      onChange={(e) => set("organization_phone", e.target.value)}
                      placeholder="Телефон"
                    />
                  </Field>
                  <Field label="Email">
                    <input
                      className={inputClass}
                      type="email"
                      value={v.organization_email}
                      onChange={(e) => set("organization_email", e.target.value)}
                      placeholder="Email"
                    />
                  </Field>
                </>
              ) : (
                <>
                  <Field className="sm:col-span-2" label="Текущий пароль">
                    <input
                      className={inputClass}
                      type="password"
                      autoComplete="current-password"
                      value={pw.current}
                      onChange={(e) => setPw((x) => ({ ...x, current: e.target.value }))}
                      placeholder="Введите текущий пароль"
                    />
                  </Field>
                  <Field className="sm:col-span-2" label="Новый пароль">
                    <input
                      className={inputClass}
                      type="password"
                      autoComplete="new-password"
                      value={pw.next}
                      onChange={(e) => setPw((x) => ({ ...x, next: e.target.value }))}
                      placeholder="Введите новый пароль"
                    />
                  </Field>
                  <Field className="sm:col-span-2" label="Повторите новый пароль">
                    <input
                      className={inputClass}
                      type="password"
                      autoComplete="new-password"
                      value={pw.repeat}
                      onChange={(e) => setPw((x) => ({ ...x, repeat: e.target.value }))}
                      placeholder="Повторите новый пароль"
                    />
                  </Field>
                </>
              )}
            </fieldset>
          )}
          {!noPoints && !isEmployeesSection && (
            <footer>
              <span role="status">{isPasswordSection ? pmsg : msg}</span>
              <button
                disabled={saving}
                onClick={() => {
                  if (isPasswordSection) {
                    setPw({ current: "", next: "", repeat: "" });
                    setPmsg("");
                  } else {
                    setV(saved);
                    setMsg("");
                  }
                }}
              >
                Отмена
              </button>
              <button
                className="pill solid"
                disabled={saving || (section === 0 && !selectedId)}
                onClick={isPasswordSection ? change : save}
              >
                {isPasswordSection ? "Изменить пароль" : saving ? "Сохранение…" : "Сохранить изменения"}
              </button>
            </footer>
          )}
        </section>
      </div>
      {creatingOpen && (
        <InspectionPointCreateModal
          onClose={() => setCreatingOpen(false)}
          onCreate={createPoint}
        />
      )}
      {deletingOpen && selectedPoint && (
        <DeleteInspectionPointModal
          point={selectedPoint}
          loading={deleting}
          errorMessage={deleteError}
          onClose={() => {
            if (deleting) return;
            setDeletingOpen(false);
            setDeleteError(null);
          }}
          onConfirm={confirmDelete}
        />
      )}
      {employeeModalOpen && (
        <EmployeeFormModal
          key={editingEmployee ? `edit-${editingEmployee.id}` : "create"}
          employee={editingEmployee}
          points={points}
          onClose={() => {
            setEmployeeModalOpen(false);
            setEditingEmployee(null);
          }}
          onSubmit={submitEmployee}
        />
      )}
      {deletingEmployee && (
        <DeleteEmployeeModal
          employee={deletingEmployee}
          pointName={pointName(deletingEmployee.inspection_point_id)}
          loading={employeeDeleting}
          errorMessage={employeeDeleteError}
          onClose={() => {
            if (employeeDeleting) return;
            setDeletingEmployee(null);
            setEmployeeDeleteError(null);
          }}
          onConfirm={confirmDeleteEmployee}
        />
      )}
    </>
  );
}
