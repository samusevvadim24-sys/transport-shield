/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Edit, Trash2, History } from "lucide-react";
import { Query, ResetFilters, Wait, Pager } from "../../Desk";
import type { Driver, DriverFormData, CustomerOption } from "@/types/database.types";
import {
  createDriver,
  deleteDriverRecord,
  DRIVERS_PAGE_SIZE,
  fetchDriverCustomers,
  fetchDrivers,
  updateDriver,
} from "@/services/drivers-admin.service";
import { Modal } from "../../Modal";
import DeleteDriverModal from "../components/ui/DeleteDriverModal";

import { LoadingDialog } from "./ui/MobileTools";

const DriverModal = dynamic(() => import("../components/ui/DriverEditModal"), { loading: LoadingDialog });
const DriverHistoryModal = dynamic(() => import("../components/ui/DriverHistoryModal"), { loading: LoadingDialog });

const SEARCH_DEBOUNCE_MS = 350;
function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}.${month}.${year}`;
}

function getExpiryClass(value: string | null | undefined): string {
  if (!value) return "text-slate-800";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return "text-slate-800";

  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const expiryUtc = Date.UTC(year, month - 1, day);
  const diffDays = Math.round((expiryUtc - todayUtc) / 86400000);

  if (diffDays < 0) return "text-red-600";
  if (diffDays <= 3) return "text-amber-600";
  return "text-slate-800";
}

export default function DriversTab({
  initialSearch = "",
  readOnly = false,
}: {
  initialSearch?: string;
  readOnly?: boolean;
}) {
  const [profile, setProfile] = useState<Driver | null>(null);
  const options = useRef<Promise<CustomerOption[]> | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [filter, setFilter] = useState("");
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [historyDriver, setHistoryDriver] = useState<Driver | null>(null);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [deletingDriver, setDeletingDriver] = useState<Driver | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const latestRequestId = useRef(0);

  useEffect(() => {
    const next = search.trim();
    if (next === debouncedSearch) return;
    const timeoutId = setTimeout(
      () => {
        setDebouncedSearch(next);
        setCurrentPage(1);
      },
      next ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timeoutId);
  }, [search, debouncedSearch]);

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setFilter("");
    setCurrentPage(1);
  }

  const loadData = useCallback(async () => {
    const requestId = ++latestRequestId.current;
    setLoading(true);
    setFailed(false);
    try {
      const [{ drivers: data, totalCount }, customerOptions] = await Promise.all([
        fetchDrivers({ currentPage, search: debouncedSearch, filter }),
        readOnly ? Promise.resolve([] as CustomerOption[]) : (options.current ??= fetchDriverCustomers()),
      ]);
      if (requestId !== latestRequestId.current) return;
      setDrivers(data);
      setTotalRecords(totalCount);
      setCustomers(customerOptions);
      if (!customerOptions.length) options.current = null;
    } catch (error) {
      if (requestId !== latestRequestId.current) return;
      options.current = null;
      setFailed(true);
      console.error("Ошибка загрузки водителей:", error);
      setDrivers([]);
      setTotalRecords(0);
    } finally {
      if (requestId === latestRequestId.current) setLoading(false);
    }
  }, [currentPage, debouncedSearch, filter, readOnly]);
  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddDriver = () => {
    setEditingDriver(null);
    setIsModalOpen(true);
  };
  const handleEditDriver = (driver: Driver) => {
    setEditingDriver(driver);
    setIsModalOpen(true);
  };
  const handleDriverHistory = (driver: Driver) => {
    setHistoryDriver(driver);
    setIsHistoryModalOpen(true);
  };

  const handleSaveDriver = async (formData: DriverFormData): Promise<string | void> => {
    try {
      if (editingDriver) {
        const { error } = await updateDriver(editingDriver.id, formData, editingDriver.user_id);
        if (error) return `Не удалось обновить данные водителя: ${error.message}`;
      } else {
        const { error } = await createDriver(formData);
        if (error) return `Не удалось создать водителя: ${error.message}`;
      }
      await loadData();
    } catch (error: any) {
      console.error("Ошибка при сохранении водителя:", error);
      return error?.message || "Произошла непредвиденная ошибка при сохранении водителя.";
    }
  };
  const handleDeleteClick = (driver: Driver) => {
    setDeletingDriver(driver);
    setDeleteError(null);
    setIsDeleteModalOpen(true);
  };
  const handleDeleteConfirm = async () => {
    if (!deletingDriver) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const { error } = await deleteDriverRecord(deletingDriver.id, deletingDriver.user_id);
      if (error) {
        setDeleteError(error.message || "Не удалось удалить водителя. Попробуйте ещё раз.");
        return;
      }
      setIsDeleteModalOpen(false);
      setDeletingDriver(null);
      setDeleteError(null);
      const isLastItemOnPage = drivers.length === 1;
      if (isLastItemOnPage && currentPage > 1) {
        setTotalRecords((prev) => Math.max(0, prev - 1));
        setCurrentPage((prev) => Math.max(1, prev - 1));
        return;
      }
      setDrivers((prev) => prev.filter((driver) => driver.id !== deletingDriver.id));
      setTotalRecords((prev) => Math.max(0, prev - 1));
    } catch (error: any) {
      console.error("Ошибка при удалении водителя:", error);
      setDeleteError(error?.message || "Произошла ошибка при удалении водителя. Попробуйте ещё раз.");
    } finally {
      setDeleteLoading(false);
    }
  };
  const handleCloseDeleteModal = () => {
    if (deleteLoading) return;
    setIsDeleteModalOpen(false);
    setDeletingDriver(null);
    setDeleteError(null);
  };
  function expiry(value?: string | null) {
    const tone = getExpiryClass(value);
    return (
      <span className="expiry">
        {formatDate(value)}
        {tone !== "text-slate-800" && (
          <i
            className="dot"
            data-value={tone === "text-red-600" ? "Не допущен" : "Ожидание"}
            title={tone === "text-red-600" ? "Просрочено" : "Истекает в течение трёх дней"}
          />
        )}
      </span>
    );
  }
  return (
    <div className="directory">
      <div className="metrics">
        <span>
          {filter || debouncedSearch ? "Найдено" : "Всего"} <b>{totalRecords}</b>
        </span>
        <span>
          <i className="dot" data-value="Ожидание" />
          Истекают за 3 дня
        </span>
        <span>
          <i className="dot" data-value="Не допущен" />
          Просрочены
        </span>
      </div>
      <div className="tools">
        <Query value={search} onChange={setSearch} hint="ФИО, заказчик, номер или авто" />
        <select
          className="pill"
          aria-label="Документы"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="">Все документы</option>
          <option value="soon">Истекают</option>
          <option value="expired">Просрочены</option>
        </select>
        <ResetFilters active={Boolean(search || debouncedSearch || filter)} reset={resetFilters} />
        {!readOnly && (
          <button className="pill solid" aria-haspopup="dialog" aria-label="Добавить водителя" title="Добавить водителя" onClick={handleAddDriver}>
            <Plus size={18} />
            <span>Добавить <span className="action-object">водителя</span></span>
          </button>
        )}
      </div>
      {failed ? (
        <div role="alert" className="wait">
          Не удалось загрузить водителей
          <button className="pill" onClick={loadData}>
            Повторить
          </button>
        </div>
      ) : loading ? (
        <Wait>Загрузка водителей…</Wait>
      ) : drivers.length === 0 ? (
        <p className="wait">Водители не найдены</p>
      ) : (
        <table className="registry drivers">
          <thead>
            <tr>
              {[
                "ID",
                "Водитель / Заказчик",
                "Автомобиль",
                "ВУ до",
                "Медсправка до",
                "ТО до",
                "А6 до",
                "Действия",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {drivers.map((d) => (
              <tr key={d.id}>
                <td data-label="ID">{d.driver_id || d.id}</td>
                <td className="person">
                  <button
                    className="link"
                    aria-haspopup="dialog"
                    title="Карточка водителя"
                    onClick={() => setProfile(d)}
                  >
                    {d.name || "Без имени"}
                  </button>
                  <small>{d.customer?.name || "—"}</small>
                  {d.is_blacklisted && <span className="touch-label danger">Чёрный список</span>}
                </td>
                <td data-label="Автомобиль">
                  {d.car_number || "—"}
                  <small>{d.car_brand || "—"}</small>
                </td>
                <td data-label="ВУ до">
                  {expiry(d.license_expiry)}
                  <small>{d.license_number || "—"}</small>
                </td>
                <td data-label="Медсправка до">{expiry(d.medical_expiry)}</td>
                <td data-label="ТО до">{expiry(d.tech_inspection_expiry)}</td>
                <td data-label="А6 до">{expiry(d.insurance_expiry)}</td>
                <td>
                  <div className="actions">
                    <button title="История осмотров" aria-label="История осмотров" onClick={() => handleDriverHistory(d)}>
                      <History />
                      <span className="touch-label">История</span>
                    </button>
                    {!readOnly && (
                      <>
                        <button title="Изменить водителя" aria-label="Изменить водителя" onClick={() => handleEditDriver(d)}>
                          <Edit />
                          <span className="touch-label">Изменить</span>
                        </button>
                        <button title="Удалить водителя" aria-label="Удалить водителя" onClick={() => handleDeleteClick(d)}>
                          <Trash2 />
                          <span className="touch-label">Удалить</span>
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager
        total={totalRecords}
        size={DRIVERS_PAGE_SIZE}
        page={currentPage}
        setPage={setCurrentPage}
        busy={loading}
      />
      {profile && (
        <Modal
          title="Карточка водителя"
          onClose={() => setProfile(null)}
          dismissOutside
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  setProfile(null);
                  handleDriverHistory(profile);
                }}
              >
                <History size={16} />
                История осмотров
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setProfile(null);
                    handleEditDriver(profile);
                  }}
                >
                  <Edit size={16} />
                  Изменить
                </button>
              )}
            </>
          }
        >
          <div className="driver-profile">
            <small>№ {profile.driver_id || profile.id}</small>
            <h3>{profile.name || "Без имени"}</h3>
            <p>{profile.customer?.name || "Заказчик не указан"}</p>
            {profile.is_blacklisted && <p className="danger">Чёрный список</p>}
            <dl>
              <dt>Автомобиль</dt>
              <dd>{[profile.car_brand, profile.car_number].filter(Boolean).join(" · ") || "—"}</dd>
              <dt>Вид осмотра</dt>
              <dd>
                {{ medical: "Медосмотр", mechanic: "Техосмотр", both: "Медосмотр и техосмотр" }[
                  profile.inspection_scope
                ] ?? "—"}
              </dd>
              <dt>Удостоверение</dt>
              <dd>{profile.license_number || "—"}</dd>
              <dt>ВУ до</dt>
              <dd>{expiry(profile.license_expiry)}</dd>
              <dt>Медсправка до</dt>
              <dd>{expiry(profile.medical_expiry)}</dd>
              <dt>ТО до</dt>
              <dd>{expiry(profile.tech_inspection_expiry)}</dd>
              <dt>А6 до</dt>
              <dd>{expiry(profile.insurance_expiry)}</dd>
            </dl>
          </div>
        </Modal>
      )}
      {!readOnly && isModalOpen && (
        <DriverModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingDriver(null);
          }}
          driver={editingDriver}
          customers={customers}
          onSave={handleSaveDriver}
        />
      )}
      {!readOnly && (
        <DeleteDriverModal
          isOpen={isDeleteModalOpen}
          driver={deletingDriver}
          loading={deleteLoading}
          errorMessage={deleteError}
          onClose={handleCloseDeleteModal}
          onConfirm={handleDeleteConfirm}
        />
      )}
      {isHistoryModalOpen && (
        <DriverHistoryModal
          isOpen={isHistoryModalOpen}
          driver={historyDriver}
          onClose={() => {
            setIsHistoryModalOpen(false);
            setHistoryDriver(null);
          }}
        />
      )}
    </div>
  );
}
