/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Edit, Trash2, History, FileText } from "lucide-react";
import { Query, ResetFilters, Wait, Pager } from "../../Desk";
import { DatabaseCustomer } from "../../../../types/database.types";
import { formatCalendarDate } from "@/lib/minsk-time";
import {
  fetchCustomers,
  deleteCustomerRecord,
  createCustomer,
  updateCustomer,
  CUSTOMERS_PAGE_SIZE,
} from "../../../../services/customers-admin.service";
import DeleteCustomerModal from "../components/ui/DeleteCustomerModal";

import { LoadingDialog } from "./ui/MobileTools";

const CustomerModal = dynamic(() => import("../components/ui/CustomerEditModal"), { loading: LoadingDialog });
const CustomerBalanceTopUpModal = dynamic(() => import("../components/ui/CustomerBalanceTopUpModal"), { loading: LoadingDialog });
const CustomerBalanceHistoryModal = dynamic(() => import("./ui/CustomerBalanceHistoryModal"), { loading: LoadingDialog });

const SEARCH_DEBOUNCE_MS = 350;

function pluralizeRecords(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 14) return "записей";
  if (mod10 === 1) return "запись";
  if (mod10 >= 2 && mod10 <= 4) return "записи";
  return "записей";
}

export default function CustomersTab({
  initialSearch = "",
  readOnly = false,
}: {
  initialSearch?: string;
  readOnly?: boolean;
}) {
  const [customers, setCustomers] = useState<DatabaseCustomer[]>([]);
  const [history, showHistory] = useState<DatabaseCustomer | null>(null);
  const [filter, setFilter] = useState("");
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<DatabaseCustomer | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<DatabaseCustomer | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [balanceCustomer, setBalanceCustomer] = useState<DatabaseCustomer | null>(null);
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);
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
      const { customers: data, totalCount } = await fetchCustomers({
        currentPage,
        search: debouncedSearch,
        filter,
      });
      if (requestId !== latestRequestId.current) return;
      setCustomers(data);
      setTotalRecords(totalCount);
    } catch (err) {
      if (requestId !== latestRequestId.current) return;
      setFailed(true);
      console.error("Ошибка загрузки заказчиков:", err);
      setCustomers([]);
      setTotalRecords(0);
    } finally {
      if (requestId === latestRequestId.current) setLoading(false);
    }
  }, [currentPage, debouncedSearch, filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveCustomer = async (formData: Partial<DatabaseCustomer>): Promise<string | void> => {
    try {
      if (editingCustomer) {
        const { error } = await updateCustomer(editingCustomer.id, formData);
        if (error) return `Не удалось обновить данные заказчика: ${error.message}`;
      } else {
        const { error } = await createCustomer(formData as Omit<DatabaseCustomer, "id" | "created_at">);
        if (error) return `Не удалось создать заказчика: ${error.message}`;
      }
      await loadData();
    } catch (error: any) {
      console.error("Ошибка при сохранении заказчика:", error);
      return error?.message || "Произошла непредвиденная ошибка при сохранении заказчика. Попробуйте ещё раз.";
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingCustomer) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const { error } = await deleteCustomerRecord(deletingCustomer.id);
      if (error) {
        setDeleteError(error.message || "Не удалось удалить заказчика. Попробуйте ещё раз.");
        return;
      }
      setIsDeleteModalOpen(false);
      setDeletingCustomer(null);
      setDeleteError(null);
      const isLastItemOnPage = customers.length === 1;
      if (isLastItemOnPage && currentPage > 1) {
        setTotalRecords((prev) => Math.max(0, prev - 1));
        setCurrentPage((prev) => Math.max(1, prev - 1));
        return;
      }
      setCustomers((prev) => prev.filter((customer) => customer.id !== deletingCustomer.id));
      setTotalRecords((prev) => Math.max(0, prev - 1));
    } catch (error: any) {
      console.error("Ошибка при удалении заказчика:", error);
      setDeleteError(error?.message || "Произошла ошибка при удалении заказчика. Попробуйте ещё раз.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const openCreate = () => {
    setEditingCustomer(null);
    setIsModalOpen(true);
  };
  const openEdit = (customer: DatabaseCustomer) => {
    setEditingCustomer(customer);
    setIsModalOpen(true);
  };
  const openDelete = (customer: DatabaseCustomer) => {
    setDeletingCustomer(customer);
    setDeleteError(null);
    setIsDeleteModalOpen(true);
  };
  const openBalance = (customer: DatabaseCustomer) => {
    setBalanceCustomer(customer);
    setIsBalanceModalOpen(true);
  };
  const closeDelete = () => {
    if (deleteLoading) return;
    setIsDeleteModalOpen(false);
    setDeletingCustomer(null);
    setDeleteError(null);
  };
  const closeBalance = () => {
    setIsBalanceModalOpen(false);
    setBalanceCustomer(null);
  };

  const handleBalanceSuccess = (newBalance: number) => {
    if (!balanceCustomer) return;
    setCustomers((prev) =>
      prev.map((customer) =>
        customer.id === balanceCustomer.id ? { ...customer, balance: newBalance } : customer,
      ),
    );
    setBalanceCustomer((prev) => (prev ? { ...prev, balance: newBalance } : prev));
  };

  return (
    <div className="directory">
      <div className="metrics">
        <span>
          {filter || debouncedSearch ? "Найдено" : "Компаний"} <b>{totalRecords}</b>
        </span>
        <span>Нажмите на название, чтобы открыть историю списаний, возвратов и пополнений</span>
      </div>
      <div className="tools">
        <Query hint="Название, номер, договор или УНП" value={search} onChange={setSearch} />
        <select
          className="pill"
          aria-label="Баланс"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="">Все балансы</option>
          <option value="positive">Положительный</option>
          <option value="zero">Нулевой</option>
          <option value="debt">Задолженность</option>
        </select>
        <ResetFilters active={Boolean(search || debouncedSearch || filter)} reset={resetFilters} />
        {!readOnly && (
          <button className="pill solid" aria-haspopup="dialog" aria-label="Добавить заказчика" title="Добавить заказчика" onClick={openCreate}>
            <Plus size={18} />
            <span>Добавить <span className="action-object">заказчика</span></span>
          </button>
        )}
      </div>
      {failed ? (
        <div className="wait" role="alert">
          Не удалось загрузить заказчиков
          <button className="pill" onClick={loadData}>
            Повторить
          </button>
        </div>
      ) : loading ? (
        <Wait>Загрузка заказчиков…</Wait>
      ) : !customers.length ? (
        <p className="wait">Нет {pluralizeRecords(0)}</p>
      ) : (
        <table className="registry companies">
          <thead>
            <tr>
              {["Заказчик", "УНП", "Договор", "Баланс, BYN", "Контакты", "Действия"].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => {
              const balance = Number(c.balance ?? 0);
              return (
                <tr key={c.id}>
                  <td className="person">
                    <button className="link" aria-haspopup="dialog" title="История списаний, возвратов и пополнений" onClick={() => showHistory(c)}>
                      {c.type} {c.name}
                    </button>
                    <small>
                      {c.number && `№ ${c.number} · `}
                      {c.address}
                    </small>
                  </td>
                  <td data-label="УНП">{c.unp || "—"}</td>
                  <td data-label="Договор">
                    {readOnly ? (
                      <span className="inline-flex items-center gap-1.5">
                        <FileText size={16} /> {c.contract_number ? `№ ${c.contract_number}` : "Договор"}
                      </span>
                    ) : (
                      <a
                        className="link"
                        title="Печать договора"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={`/dashboard/admin/customers/${c.id}/contract`}
                      >
                        <FileText size={16} /> {c.contract_number ? `№ ${c.contract_number}` : "Договор"}
                      </a>
                    )}
                    <small>{formatCalendarDate(c.contract_date)}</small>
                  </td>
                  <td data-label="Баланс, BYN">
                    <div className="amount">
                      <strong className={balance < 0 ? "danger" : ""}>
                        {balance.toFixed(2)}<span className="touch-label"> BYN</span>
                      </strong>
                      {!readOnly && (
                        <button title="Пополнить баланс" aria-label="Пополнить баланс" onClick={() => openBalance(c)}>
                          <Plus size={17} />
                          <span className="touch-label">Пополнить</span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td data-label="Контакты">
                    {c.contact_person}
                    {c.phone && (
                      <a className="block" href={`tel:${c.phone}`}>
                        {c.phone}
                      </a>
                    )}
                    {c.email && (
                      <small>
                        <a href={`mailto:${c.email}`}>{c.email}</a>
                      </small>
                    )}
                  </td>
                  <td>
                    <div className="actions">
                      <button title="История списаний, возвратов и пополнений" aria-label="История списаний, возвратов и пополнений" onClick={() => showHistory(c)}>
                        <History />
                        <span className="touch-label">История</span>
                      </button>
                      {!readOnly && (
                        <>
                          <button title="Изменить заказчика" aria-label="Изменить заказчика" onClick={() => openEdit(c)}>
                            <Edit />
                            <span className="touch-label">Изменить</span>
                          </button>
                          <button title="Удалить заказчика" aria-label="Удалить заказчика" onClick={() => openDelete(c)}>
                            <Trash2 />
                            <span className="touch-label">Удалить</span>
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Pager
        total={totalRecords}
        size={CUSTOMERS_PAGE_SIZE}
        page={currentPage}
        setPage={setCurrentPage}
        busy={loading}
      />
      {history && (
        <CustomerBalanceHistoryModal isOpen={!!history} customer={history} onClose={() => showHistory(null)} />
      )}
      {!readOnly && isModalOpen && (
        <CustomerModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingCustomer(null);
          }}
          customer={editingCustomer}
          onSave={handleSaveCustomer}
        />
      )}
      {!readOnly && (
        <DeleteCustomerModal
          isOpen={isDeleteModalOpen}
          customer={deletingCustomer}
          onClose={closeDelete}
          onConfirm={handleDeleteConfirm}
          loading={deleteLoading}
          errorMessage={deleteError}
        />
      )}
      {!readOnly && isBalanceModalOpen && (
        <CustomerBalanceTopUpModal
          isOpen={isBalanceModalOpen}
          customer={balanceCustomer}
          onClose={closeBalance}
          onSuccess={handleBalanceSuccess}
        />
      )}
    </div>
  );
}
