"use client";

import { useEffect, useState } from "react";
import { Building2, LockKeyhole, MapPin } from "lucide-react";
import {
  fetchSystemSettings,
  updateInspectionPointSettings,
  updateAdminPassword,
  updateSystemSettings,
  SystemSettings,
} from "../../../../services/settings.service";

import { Wait } from "../../Desk";
import { priceError, validPrices } from "@/lib/inspection-prices";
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
  const [saved, setSaved] = useState(EMPTY);
  const [v, setV] = useState<SystemSettings>(EMPTY);
  const [pointId, setPointId] = useState<number | null>(null);
  const [failed, fail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [pw, setPw] = useState({ current: "", next: "", repeat: "" });
  const [pmsg, setPmsg] = useState("");

  useEffect(() => {
    let active = true;
    fetchSystemSettings()
      .then((settings) => {
        if (!active) return;
        setPointId(settings.inspection_point_id);
        setV(settings);
        setSaved(settings);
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

  const save = async () => {
    if (!pointId) {
      setMsg("Для этого аккаунта администратора не назначен пункт осмотра");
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
        updateInspectionPointSettings(pointId, {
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
        setSaved(v);
        window.dispatchEvent(
          new CustomEvent("transport-shield:inspection-point-updated", {
            detail: { name: inspection_point_name.trim(), address: inspection_point_address.trim() },
          }),
        );
      }
      setMsg(error ? error.message : "Настройки сохранены");
    } catch {
      setMsg("Сбой соединения. Проверьте сохранённые данные.");
    } finally {
      setSaving(false);
    }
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
  const sections = ["Пункт осмотра", "Организация", "Пароль"];
  const icons = [MapPin, Building2, LockKeyhole];
  return (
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
          {sections[section]} {section === 0 && <small>{pointId ? `№ ${pointId}` : "Не назначен"}</small>}
        </h2>
        {section === 1 && <p>Общие реквизиты для всех пунктов осмотра.</p>}
        <fieldset disabled={saving} className="fields" key={section}>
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
        <footer>
          <span role="status">{section === 2 ? pmsg : msg}</span>
          <button
            disabled={saving}
            onClick={() => {
              if (section === 2) {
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
          <button className="pill solid" disabled={saving} onClick={section === 2 ? change : save}>
            {section === 2 ? "Изменить пароль" : saving ? "Сохранение…" : "Сохранить изменения"}
          </button>
        </footer>
      </section>
    </div>
  );
}
