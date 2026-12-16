"use client";

import { useEffect, useState } from "react";
import { Modal } from "../../../Modal";
import { Download } from "lucide-react";

import { DatabaseCustomer } from "../../../../../types/database.types";
import {
  CustomerInspectionCharge,
  fetchCustomerInspectionCharges,
} from "../../../../../services/customer-balance-history.service";

interface CustomerBalanceHistoryModalProps {
  isOpen: boolean;
  customer: DatabaseCustomer | null;
  onClose: () => void;
}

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

async function downloadExcel(customer: DatabaseCustomer, items: CustomerInspectionCharge[]) {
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
  const safeName = (customer.name || "заказчик").replace(/[\\/:*?"<>|]/g, "_").trim();
  XLSX.writeFile(workbook, `История списаний - ${safeName}.xlsx`);
}

export default function CustomerBalanceHistoryModal({
  isOpen,
  customer,
  onClose,
}: CustomerBalanceHistoryModalProps) {
  const [limit, setLimit] = useState(20);
  const [items, setItems] = useState<CustomerInspectionCharge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !customer) return;
    let cancelled = false;

    fetchCustomerInspectionCharges(customer.id)
      .then((result) => {
        if (cancelled) return;
        setItems(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || "Не удалось загрузить историю списаний.");
          setItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, customer]);

  if (!isOpen || !customer) return null;
  const total = items.reduce((sum, item) => sum + Math.abs(Number(item.amount || 0)), 0);

  return (
    <Modal
      title="История списаний"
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
          onClick={() => downloadExcel(customer, items)}
          disabled={loading || !items.length}
          title="Скачать историю в Excel"
        >
          <Download size={15} />
          Excel
        </button>
      }
    >
      <div className="counts">
        <span>
          Прохождений <b>{items.length}</b>
        </span>
        <span>
          Списано <b>{total.toFixed(2)} BYN</b>
        </span>
      </div>
      {loading ? (
        <p className="wait" role="status">
          Загрузка истории…
        </p>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : !items.length ? (
        <p className="wait">Списаний за прохождение осмотров пока нет.</p>
      ) : (
        items.slice(0, limit).map((item) => (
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
              {item.balance_after != null && <small>Баланс: {Number(item.balance_after).toFixed(2)} BYN</small>}
            </div>
          </article>
        ))
      )}
      {!loading && !error && limit < items.length && (
        <button className="modal-tool more-records" onClick={() => setLimit((n) => n + 20)}>
          Показать ещё · {items.length - limit}
        </button>
      )}
    </Modal>
  );
}
