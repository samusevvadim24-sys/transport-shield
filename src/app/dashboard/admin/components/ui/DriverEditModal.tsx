/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import React, { useEffect, useMemo, useState } from "react";

import { FormLinks } from "./MobileTools";
import { Modal } from "../../../Modal";
import type { Driver, DriverFormData, CustomerOption, InspectionScope } from "@/types/database.types";
import { getNextDriverNumber } from "@/services/drivers-admin.service";
import { driverDocumentDates, driverDocuments } from "@/lib/driver-documents";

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
  const [optionLimit, setOptionLimit] = useState(30);
  const [showCustomers, setShowCustomers] = useState(false);
  const [numberLoading, setNumberLoading] = useState(false);
  const [numberRequest, setNumberRequest] = useState(0);
  useEffect(() => {
    if (!isOpen) return;
    if (driver) {
      const existingNumber = driver.driver_id?.trim() || "";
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
  useEffect(() => {
    const customerId = formData.customer_id;
    if (!isOpen || !customerId || formData.driver_id) {
      setNumberLoading(false);
      return;
    }
    let obsolete = false;
    setNumberLoading(true);
    getNextDriverNumber(customerId, driver?.id).then(({ number, error }) => {
      if (obsolete) return;
      setNumberLoading(false);
      if (error || !number) {
        setError(error?.message || "Не удалось определить номер водителя");
        return;
      }
      setFormData((prev) => prev.customer_id === customerId ? { ...prev, driver_id: number, login: number } : prev);
    });
    return () => { obsolete = true; };
  }, [driver?.id, isOpen, formData.customer_id, formData.driver_id, numberRequest]);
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
  const selectCustomer = (customer: CustomerOption) => {
    setCustomerQuery(customer.name);
    setShowCustomers(false);
    setError(null);
    const code = driver?.customer_id === customer.id ? driver.driver_id?.trim() || "" : "";
    setNumberRequest((n) => n + 1);
    setFormData((prev) => ({ ...prev, customer_id: String(customer.id), driver_id: code, login: code }));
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
    if (!formData.car_brand.trim()) {
      setError("Укажите марку автомобиля");
      setLoading(false);
      return;
    }
    if (!formData.driver_id) {
      setError("Не удалось определить номер водителя");
      setLoading(false);
      return;
    }
    if (!driver && !formData.password?.trim()) {
      setError("Укажите пароль для нового водителя");
      setLoading(false);
      return;
    }
    const documents = driverDocumentDates(formData);
    if (!documents.dates) {
      setError(documents.error);
      setLoading(false);
      return;
    }
    const payload: DriverFormData = {
      ...formData,
      ...documents.dates,
      car_brand: formData.car_brand.trim(),
      login: formData.driver_id,
    };
    const saveError = await onSave(payload);
    setLoading(false);
    if (saveError) setError(saveError);
    else onClose();
  };
  const dateField = (name: typeof driverDocuments[number][0], label: string) => (
    <div key={name}>
      <label htmlFor={`driver-${name}`} className="mb-1.5 block text-xs font-medium text-slate-600">{label}</label>
      <input
        id={`driver-${name}`}
        aria-label={label}
        inputMode="numeric"
        value={displayDate(formData[name])}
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
        <FormLinks labels={["Водитель", "Документы", "Доступ"]} />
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
            <div
              className="relative col-span-2 customer-picker"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setShowCustomers(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && showCustomers) {
                  e.preventDefault();
                  setShowCustomers(false);
                }
              }}
            >
              <label htmlFor="driver-field-1" className="mb-1.5 block text-xs font-medium text-slate-600">Фирма (Заказчик) *</label>
              <input
                id="driver-field-1"
                aria-label="Фирма (Заказчик)"
                required
                value={customerQuery}
                onFocus={() => setShowCustomers(true)}
                onClick={() => setShowCustomers(true)}
                onChange={(e) => {
                  setCustomerQuery(e.target.value);
                  setOptionLimit(30);
                  setShowCustomers(true);
                  if (formData.customer_id && e.target.value !== selectedCustomer?.name)
                    setFormData((prev) => ({ ...prev, customer_id: "", driver_id: "", login: "" }));
                }}
                placeholder="Начните вводить название фирмы..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
              />
              {showCustomers && filteredCustomers.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {filteredCustomers.slice(0, optionLimit).map((c) => (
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
                  {optionLimit < filteredCustomers.length && (
                    <button type="button" className="modal-tool more-records"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setOptionLimit((limit) => limit + 30)}>
                      Показать ещё · {filteredCustomers.length - optionLimit}
                    </button>
                  )}
                </div>
              )}
              {showCustomers && !filteredCustomers.length && (
                <p role="status" className="text-xs text-slate-500">Заказчики не найдены</p>
              )}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="driver-field-2" className="mb-1.5 block text-xs font-medium text-slate-600">ФИО водителя *</label>
            <input
              id="driver-field-2"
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
            <label htmlFor="driver-field-3" className="mb-1.5 block text-xs font-medium text-slate-600">Серия и номер В/У</label>
            <input
              id="driver-field-3"
              aria-label="Серия и номер В/У"
              value={formData.license_number}
              onChange={(e) => setField("license_number", e.target.value.toUpperCase())}
              placeholder="AB 1234567"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm uppercase outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
          {driverDocuments.map(([field, label]) => dateField(field, label))}
          <div>
            <label htmlFor="driver-field-4" className="mb-1.5 block text-xs font-medium text-slate-600">Марка автомобиля *</label>
            <input
              id="driver-field-4"
              aria-label="Марка автомобиля"
              required
              value={formData.car_brand}
              onChange={(e) => setField("car_brand", e.target.value)}
              placeholder="Volkswagen Polo"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none transition-all focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="driver-field-5" className="mb-1.5 block text-xs font-medium text-slate-600">Гос. номер</label>
            <input
              id="driver-field-5"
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
            <label htmlFor="driver-field-6" className="mb-1.5 block text-xs font-medium text-slate-600">Пароль {!driver && "*"}</label>
            <input
              id="driver-field-6"
              aria-label="Пароль"
              type="password"
              autoComplete="new-password"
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
