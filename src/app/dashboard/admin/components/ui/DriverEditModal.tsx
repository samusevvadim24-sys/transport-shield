/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import React, { useEffect, useMemo, useState } from "react";

import { Modal } from "../../../Modal";
import type { Driver, DriverFormData, CustomerOption, InspectionScope } from "@/types/database.types";
import { getNextDriverNumber } from "@/services/drivers-admin.service";

interface DriverModalProps {
  isOpen: boolean;
  onClose: () => void;
  driver: Driver | null;
  customers: CustomerOption[];
  onSave: (data: DriverFormData) => Promise<string | void>;
}
const initialFormData: DriverFormData = {
  name: "",
  car_brand: "",
  car_number: "",
  customer_id: "",
  login: "",
  password: "",
  driver_id: "",
  insurance_expiry: "",
  license_expiry: "",
  license_number: "",
  medical_expiry: "",
  tech_inspection_expiry: "",
  inspection_scope: "both",
  is_blacklisted: false,
};
function displayDate(value: string | null | undefined) {
  if (!value) return "";
  const parts = value.split("-");
  return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : value;
}
function isoDate(value: string) {
  const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
}
function formatDateInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

export default function DriverModal({ isOpen, onClose, driver, customers, onSave }: DriverModalProps) {
  const [formData, setFormData] = useState<DriverFormData>(initialFormData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [showCustomers, setShowCustomers] = useState(false);
  const [numberLoading, setNumberLoading] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    if (driver) {
      const existingNumber = driver.driver_id || driver.user?.login || "";
      setFormData({
        name: driver.name || "",
        car_brand: driver.car_brand || "",
        car_number: driver.car_number || "",
        customer_id: String(driver.customer_id),
        login: existingNumber,
        password: "",
        driver_id: existingNumber,
        insurance_expiry: driver.insurance_expiry || "",
        license_expiry: driver.license_expiry || "",
        license_number: driver.license_number || "",
        medical_expiry: driver.medical_expiry || "",
        tech_inspection_expiry: driver.tech_inspection_expiry || "",
        inspection_scope: driver.inspection_scope || "both",
        is_blacklisted: driver.is_blacklisted === true,
      });
      setCustomerQuery(driver.customer?.name || "");
    } else {
      setFormData(initialFormData);
      setCustomerQuery("");
    }
    setError(null);
  }, [isOpen, driver]);
  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(formData.customer_id)),
    [customers, formData.customer_id],
  );
  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    return q
      ? customers.filter((c) => c.name.toLowerCase().includes(q) || String(c.number ?? "").includes(q))
      : customers;
  }, [customers, customerQuery]);
  if (!isOpen) return null;
  const setField = (name: keyof DriverFormData, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
  };
  const selectCustomer = async (customer: CustomerOption) => {
    setCustomerQuery(customer.name);
    setShowCustomers(false);
    setField("customer_id", String(customer.id));
    if (!driver) {
      setNumberLoading(true);
      setError(null);
      const result = await getNextDriverNumber(customer.id);
      setNumberLoading(false);
      if (result.error || !result.number) {
        setFormData((prev) => ({ ...prev, customer_id: String(customer.id), driver_id: "", login: "" }));
        setError(result.error?.message || "Не удалось определить номер водителя");
        return;
      }
      const driverNumber = result.number ?? "";
      setFormData((prev) => ({
        ...prev,
        customer_id: String(customer.id),
        driver_id: driverNumber,
        login: driverNumber,
      }));
    }
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || numberLoading) return;
    setLoading(true);
    setError(null);
    if (!formData.customer_id) {
      setError("Выберите заказчика");
      setLoading(false);
      return;
    }
    if (!formData.name.trim()) {
      setError("Введите ФИО водителя");
      setLoading(false);
      return;
    }
    if (!driver && !formData.driver_id) {
      setError("Не удалось определить номер водителя");
      setLoading(false);
      return;
    }
    if (!driver && !formData.password?.trim()) {
      setError("Укажите пароль для нового водителя");
      setLoading(false);
      return;
    }
    const payload: DriverFormData = {
      ...formData,
      login: formData.driver_id,
      license_expiry: formData.license_expiry ? isoDate(formData.license_expiry) : "",
      medical_expiry: formData.medical_expiry ? isoDate(formData.medical_expiry) : "",
      tech_inspection_expiry: formData.tech_inspection_expiry ? isoDate(formData.tech_inspection_expiry) : "",
      insurance_expiry: formData.insurance_expiry ? isoDate(formData.insurance_expiry) : "",
    };
    const saveError = await onSave(payload);
    setLoading(false);
    if (saveError) setError(saveError);
    else onClose();
  };
  const dateField = (name: keyof DriverFormData, label: string) => (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-slate-600">{label}</label>
      <input
        aria-label={label}
        inputMode="numeric"
        value={displayDate(formData[name] as string)}
        onChange={(e) => setField(name, formatDateInput(e.target.value))}
        placeholder="ДД.ММ.ГГГГ"
        maxLength={10}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
      />
    </div>
  );
  const scopeOptions: { value: InspectionScope; title: string; description: string }[] = [
    { value: "both", title: "Медик + механик", description: "Полный осмотр" },
    { value: "medical", title: "Только медик", description: "Только медицинский осмотр" },
    { value: "mechanic", title: "Только механик", description: "Только технический осмотр" },
  ];
  return (
    <Modal
      title={driver ? "Редактирование водителя" : "Новый водитель"}
      busy={loading}
      size="wide"
      onClose={onClose}
      actions={
        <>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={loading}>
            Отмена
          </button>
          <button type="submit" form="driver-form" disabled={loading || numberLoading}>
            {loading ? "Сохранение…" : driver ? "Сохранить изменения" : "Создать водителя"}
          </button>
        </>
      }
    >
      <form id="driver-form" onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">Номер</label>
              <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-700">
                {numberLoading ? (
                  <span className="text-slate-400">Определение...</span>
                ) : (
                  <span className={formData.driver_id ? "font-semibold text-slate-800" : "text-slate-400"}>
                    {formData.driver_id || "—"}
                  </span>
                )}
              </div>
            </div>
            <div className="relative col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-600">Фирма (Заказчик) *</label>
              <input
                aria-label="Фирма (Заказчик)"
                required
                value={customerQuery}
                onFocus={() => setShowCustomers(true)}
                onChange={(e) => {
                  setCustomerQuery(e.target.value);
                  setShowCustomers(true);
                  if (selectedCustomer && e.target.value !== selectedCustomer.name)
                    setFormData((prev) => ({ ...prev, customer_id: "", driver_id: "", login: "" }));
                }}
                placeholder="Начните вводить название фирмы..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
              />
              {showCustomers && filteredCustomers.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {filteredCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectCustomer(c)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50"
                    >
                      <span className="min-w-0 truncate">{c.name}</span>
                      {c.number && (
                        <span className="shrink-0 font-mono text-xs text-slate-400">№{c.number}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-600">ФИО водителя *</label>
            <input
              aria-label="ФИО водителя"
              required
              value={formData.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="Иванов Иван Иванович"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
          <div className="scope-block sm:col-span-2">
            <div className="mb-2">
              <label className="block text-xs font-semibold text-slate-700">Что проходит водитель *</label>
              <p className="mt-0.5 text-xs text-slate-400">
                Это определяет, какие этапы будут создаваться и оплачиваться при осмотре.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {scopeOptions.map((option) => (
                <label key={option.value} className="scope-option">
                  <input
                    type="radio"
                    name="inspection_scope"
                    value={option.value}
                    checked={formData.inspection_scope === option.value}
                    onChange={() => setField("inspection_scope", option.value)}
                    className="h-4 w-4 accent-[var(--ink)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800">{option.title}</span>
                    <span className="block text-xs text-slate-400">{option.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="watch-block sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={formData.is_blacklisted === true}
                onChange={(e) => setField("is_blacklisted", e.target.checked)}
                className="h-5 w-5 rounded border-rose-300 accent-rose-600"
              />
              <span>
                <span className="block text-xs font-semibold text-[var(--ink)]">Чёрный список</span>
                <span className="block text-xs text-[var(--muted)]">
                  Водитель будет отмечен в журнале осмотров как находящийся в чёрном списке.
                </span>
              </span>
            </label>
          </div>
          <h3 className="group-title sm:col-span-2">Документы и автомобиль</h3>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Серия и номер В/У</label>
            <input
              aria-label="Серия и номер В/У"
              value={formData.license_number}
              onChange={(e) => setField("license_number", e.target.value.toUpperCase())}
              placeholder="AB 1234567"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm uppercase outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
          {dateField("license_expiry", "В/У (дата окончания)")}
          {dateField("medical_expiry", "Мед. справка (окончание)")}
          {dateField("tech_inspection_expiry", "Техосмотр (окончание)")}
          {dateField("insurance_expiry", "Страховка А6 (окончание)")}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Марка автомобиля</label>
            <input
              aria-label="Марка автомобиля"
              value={formData.car_brand}
              onChange={(e) => setField("car_brand", e.target.value)}
              placeholder="Volkswagen Polo"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Гос. номер</label>
            <input
              aria-label="Гос. номер"
              value={formData.car_number}
              onChange={(e) => setField("car_number", e.target.value.toUpperCase())}
              placeholder="1234AB-7"
              maxLength={9}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm uppercase outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
            <p className="mt-1 text-xs text-slate-400">Формат: 6 символов, дефис и регион (0-8)</p>
          </div>
          <h3 className="group-title sm:col-span-2">Вход в кабинет</h3>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Логин</label>
            <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-sm font-semibold text-slate-700">
              {formData.driver_id || "—"}
            </div>
            <p className="mt-1 text-xs text-slate-400">Логин автоматически совпадает с номером водителя</p>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Пароль {!driver && "*"}</label>
            <input
              aria-label="Пароль"
              type="password"
              required={!driver}
              value={formData.password || ""}
              onChange={(e) => setField("password", e.target.value)}
              placeholder={driver ? "Не менять" : "Пароль"}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
