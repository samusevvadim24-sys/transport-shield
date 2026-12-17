/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useState } from "react";
import { Modal } from "../../../Modal";
import { Download } from "lucide-react";

import { DatabaseCustomer } from "../../../../../types/database.types";
import {
  CustomerDeposit,
  CustomerInspectionCharge,
  fetchCustomerDeposits,
  fetchCustomerInspectionCharges,
} from "../../../../../services/customer-balance-history.service";

interface CustomerBalanceHistoryModalProps {
  isOpen: boolean;
  customer: DatabaseCustomer | null;
  onClose: () => void;
}

type HistoryTab = "charges" | "deposits";

const PAGE_SIZE = 20;

const dateFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value: string) {
  return dateFormatter.format(new Date(value));
}

function safeFileName(customer: DatabaseCustomer) {
  return (customer.name || "заказчик").replace(/[\\/:*?"<>|]/g, "_").trim();
}

async function downloadChargesExcel(customer: DatabaseCustomer, items: CustomerInspectionCharge[]) {
  const rows = items.map((item) => ({
    Дата: formatDate(item.created_at),
    Водитель: item.driver_name || "",
    "Марка автомобиля": item.car_brand || "",
    "Номер автомобиля": item.car_number || "",
    "Осмотр №": item.inspection_id ?? "",
    "Сумма списания, BYN": Number(item.amount || 0),
    "Баланс после, BYN": item.balance_after == null ? "" : Number(item.balance_after),
    Описание: item.description || "",
    "Пункт осмотра": item.billed_point_name || "Не зафиксирован",
    "ID пункта": item.billed_point_id ?? "",
  }));
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 18 },
    { wch: 28 },
    { wch: 22 },
    { wch: 18 },
    { wch: 12 },
    { wch: 20 },
    { wch: 20 },
    { wch: 28 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "История списаний");
  XLSX.writeFile(workbook, `История списаний - ${safeFileName(customer)}.xlsx`);
}

async function downloadDepositsExcel(customer: DatabaseCustomer, items: CustomerDeposit[]) {
  const rows = items.map((item) => ({
    Дата: formatDate(item.created_at),
    "Сумма пополнения, BYN": Number(item.amount || 0),
    "Баланс после, BYN": item.balance_after == null ? "" : Number(item.balance_after),
    Описание: item.description || "",
  }));
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [{ wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 32 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "История пополнений");
  XLSX.writeFile(workbook, `История пополнений - ${safeFileName(customer)}.xlsx`);
}

export default function CustomerBalanceHistoryModal({
  isOpen,
  customer,
  onClose,
}: CustomerBalanceHistoryModalProps) {
  const [tab, setTab] = useState<HistoryTab>("charges");
  const [chargesLimit, setChargesLimit] = useState(PAGE_SIZE);
  const [depositsLimit, setDepositsLimit] = useState(PAGE_SIZE);
  const [charges, setCharges] = useState<CustomerInspectionCharge[]>([]);
  const [deposits, setDeposits] = useState<CustomerDeposit[]>([]);
  const [chargesLoading, setChargesLoading] = useState(true);
  const [depositsLoading, setDepositsLoading] = useState(true);
  const [chargesError, setChargesError] = useState<string | null>(null);
  const [depositsError, setDepositsError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !customer) return;
    let cancelled = false;

    setTab("charges");
    setChargesLimit(PAGE_SIZE);
    setDepositsLimit(PAGE_SIZE);
    setCharges([]);
    setDeposits([]);
    setChargesLoading(true);
    setDepositsLoading(true);
    setChargesError(null);
    setDepositsError(null);

    fetchCustomerInspectionCharges(customer.id)
      .then((result) => {
        if (!cancelled) setCharges(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setChargesError(err?.message || "Не удалось загрузить историю списаний.");
          setCharges([]);
        }
      })
      .finally(() => {
        if (!cancelled) setChargesLoading(false);
      });

    fetchCustomerDeposits(customer.id)
      .then((result) => {
        if (!cancelled) setDeposits(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setDepositsError(err?.message || "Не удалось загрузить историю пополнений.");
          setDeposits([]);
        }
      })
      .finally(() => {
        if (!cancelled) setDepositsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, customer]);

  if (!isOpen || !customer) return null;

  const isCharges = tab === "charges";
  const chargesTotal = charges.reduce((sum, item) => sum + Math.abs(Number(item.amount || 0)), 0);
  const depositsTotal = deposits.reduce((sum, item) => sum + Math.abs(Number(item.amount || 0)), 0);
  const activeLoading = isCharges ? chargesLoading : depositsLoading;
  const activeError = isCharges ? chargesError : depositsError;
  const activeCount = isCharges ? charges.length : deposits.length;
  const canExport = !activeLoading && !activeError && activeCount > 0;

  const exportExcel = () => {
    if (!canExport) return;
    if (isCharges) {
      void downloadChargesExcel(customer, charges);
    } else {
      void downloadDepositsExcel(customer, deposits);
    }
  };

  return (
    <Modal
      title={isCharges ? "История списаний" : "История пополнений"}
      subtitle={
        <>
          {customer.name}
          {customer.number ? ` · №${customer.number}` : ""}
        </>
      }
      onClose={onClose}
      dismissOutside
      tools={
        <button
          className="modal-tool"
          onClick={exportExcel}
          disabled={!canExport}
          title="Скачать историю в Excel"
        >
          <Download size={15} />
          Excel
        </button>
      }
    >
      <div className="history-tabs" role="tablist" aria-label="История операций">
        <button
          type="button"
          role="tab"
          id="customer-history-charges-tab"
          aria-selected={isCharges}
          aria-controls="customer-history-charges-panel"
          onClick={() => setTab("charges")}
        >
          Списания
        </button>
        <button
          type="button"
          role="tab"
          id="customer-history-deposits-tab"
          aria-selected={!isCharges}
          aria-controls="customer-history-deposits-panel"
          onClick={() => setTab("deposits")}
        >
          Пополнения
        </button>
      </div>

      {isCharges ? (
        <div
          role="tabpanel"
          id="customer-history-charges-panel"
          aria-labelledby="customer-history-charges-tab"
        >
          <div className="counts">
            <span>
              Прохождений <b>{charges.length}</b>
            </span>
            <span>
              Списано <b>{chargesTotal.toFixed(2)} BYN</b>
            </span>
          </div>
          {chargesLoading ? (
            <p className="wait" role="status">
              Загрузка истории…
            </p>
          ) : chargesError ? (
            <p className="form-error" role="alert">
              {chargesError}
            </p>
          ) : !charges.length ? (
            <p className="wait">Списаний за прохождение осмотров пока нет.</p>
          ) : (
            charges.slice(0, chargesLimit).map((item) => (
              <article className="ledger" key={item.id}>
                <div>
                  <strong>{item.driver_name || "Водитель без имени"}</strong>
                  <small>{[item.car_brand, item.car_number].filter(Boolean).join(" · ")}</small>
                  <small>
                    {item.inspection_id && `Осмотр №${item.inspection_id} · `}
                    {formatDate(item.created_at)}
                  </small>
                  {item.description && <small>{item.description}</small>}
                  <small>{item.billed_point_name || "Пункт не зафиксирован"}</small>
                </div>
                <div>
                  <strong>−{Math.abs(Number(item.amount || 0)).toFixed(2)} BYN</strong>
                  {item.balance_after != null && (
                    <small>Баланс: {Number(item.balance_after).toFixed(2)} BYN</small>
                  )}
                </div>
              </article>
            ))
          )}
          {!chargesLoading && !chargesError && chargesLimit < charges.length && (
            <button
              className="modal-tool more-records"
              onClick={() => setChargesLimit((n) => n + PAGE_SIZE)}
            >
              Показать ещё · {charges.length - chargesLimit}
            </button>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="customer-history-deposits-panel"
          aria-labelledby="customer-history-deposits-tab"
        >
          <div className="counts">
            <span>
              Пополнений <b>{deposits.length}</b>
            </span>
            <span>
              Пополнено <b>{depositsTotal.toFixed(2)} BYN</b>
            </span>
          </div>
          {depositsLoading ? (
            <p className="wait" role="status">
              Загрузка истории…
            </p>
          ) : depositsError ? (
            <p className="form-error" role="alert">
              {depositsError}
            </p>
          ) : !deposits.length ? (
            <p className="wait">Пополнений баланса пока нет.</p>
          ) : (
            deposits.slice(0, depositsLimit).map((item) => (
              <article className="ledger" key={item.id}>
                <div>
                  <strong>{item.description || "Пополнение баланса"}</strong>
                  <small>{formatDate(item.created_at)}</small>
                </div>
                <div>
                  <strong>+{Math.abs(Number(item.amount || 0)).toFixed(2)} BYN</strong>
                  {item.balance_after != null && (
                    <small>Баланс: {Number(item.balance_after).toFixed(2)} BYN</small>
                  )}
                </div>
              </article>
            ))
          )}
          {!depositsLoading && !depositsError && depositsLimit < deposits.length && (
            <button
              className="modal-tool more-records"
              onClick={() => setDepositsLimit((n) => n + PAGE_SIZE)}
            >
              Показать ещё · {deposits.length - depositsLimit}
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
