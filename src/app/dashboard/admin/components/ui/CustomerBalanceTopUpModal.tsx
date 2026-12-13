"use client";

import { FormEvent, useState } from "react";

import { Modal } from "../../../Modal";
import { DatabaseCustomer } from "../../../../../types/database.types";
import { topUpCustomerBalance } from "../../../../../services/customers-admin.service";
interface CustomerBalanceTopUpModalProps {
  isOpen: boolean;
  customer: DatabaseCustomer | null;
  onClose: () => void;
  onSuccess: (newBalance: number) => void;
}

export default function CustomerBalanceTopUpModal({
  isOpen,
  customer,
  onClose,
  onSuccess,
}: CustomerBalanceTopUpModalProps) {
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("Пополнение баланса");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(amount.replace(",", "."));

    if (!Number.isFinite(value) || value <= 0) {
      setError("Введите корректную сумму больше 0 BYN.");
      return;
    }

    if (!customer) return;

    setLoading(true);
    setError(null);
    const result = await topUpCustomerBalance(customer.id, value, description);
    setLoading(false);

    if (result.error) {
      setError(result.error.message || "Не удалось пополнить баланс.");
      return;
    }

    onSuccess(Number(result.balance));
    onClose();
  };

  if (!isOpen || !customer) return null;
  return (
    <Modal
      title="Пополнение баланса"
      subtitle={
        <>
          {customer.name}
          {customer.number ? ` · №${customer.number}` : ""}
        </>
      }
      size="compact"
      onClose={onClose}
      busy={loading}
      dismissOutside
      actions={
        <>
          <button disabled={loading} onClick={onClose}>
            Отмена
          </button>
          <button type="submit" form="credit-form" disabled={loading}>
            {loading ? "Пополнение…" : "Пополнить"}
          </button>
        </>
      }
    >
      <form onSubmit={submit} id="credit-form" className="space-y-5">
        <div className="credit-total">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Текущий баланс</div>
          <div className="mt-1 text-xl font-bold text-slate-900">
            {Number(customer.balance || 0).toFixed(2)} BYN
          </div>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700">Сумма пополнения, BYN</span>
          <input
            data-initial-focus
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="Например, 50.00"
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700">Комментарий</span>
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={200}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
          />
        </label>

        {amount &&
          Number.isFinite(Number(amount.replace(",", "."))) &&
          Number(amount.replace(",", ".")) > 0 && (
            <div className="credit-after">
              После пополнения:{" "}
              <strong>
                {(Number(customer.balance || 0) + Number(amount.replace(",", "."))).toFixed(2)} BYN
              </strong>
            </div>
          )}

        {error && <div className="form-error">{error}</div>}
      </form>
    </Modal>
  );
}
