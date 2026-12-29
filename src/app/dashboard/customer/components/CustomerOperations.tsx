import { History } from "lucide-react";
import type { CustomerInspectionCharge } from "@/services/customer-balance-history.service";
import { balanceChange, operationTitle, signedAmount } from "@/lib/balance";
import { formatMinskDateTime } from "@/lib/minsk-time";

export interface CustomerOperationsProps {
  monthLabel: string;
  transactions: CustomerInspectionCharge[] | null;
  failed: boolean;
  retry: () => void;
}

export default function CustomerOperations({ monthLabel, transactions, failed, retry }: CustomerOperationsProps) {
  if (failed) return <div role="alert">Не удалось загрузить операции. <button className="pill" onClick={retry}>Повторить</button></div>;
  if (!transactions) return <p role="status">Загрузка операций…</p>;
  return (
    <div className="customer-operations">
      <p className="mt-1 text-sm text-slate-600">{monthLabel} · Операций: {transactions.length}</p>
      <p className="mt-1 text-sm">Итого за осмотры: <b>{signedAmount(balanceChange(transactions))}</b></p>
      <div className="mt-4 space-y-2 lg:max-h-[420px] lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
        {!transactions.length && <div className="rounded-2xl bg-slate-50 p-5 text-center text-sm text-slate-500">За этот месяц операций нет</div>}
        {transactions.map((item) => (
          <article key={item.id} className="flex items-start gap-3 rounded-2xl border border-slate-100 p-3">
            <div className="mt-0.5 shrink-0 rounded-xl bg-[var(--tint)] p-2 text-[var(--ink)]"><History size={16} /></div>
            <div className="min-w-0 text-sm">
              <strong>{operationTitle(item)} · {signedAmount(item.amount)}</strong>
              <div>{item.billed_point_name || "Пункт не зафиксирован"}</div>
              {item.driver_name && <div className="mt-1 text-xs text-slate-600">Водитель: {item.driver_name}</div>}
              <div className="mt-1 text-xs text-slate-500">{formatMinskDateTime(item.created_at)} · №{item.id}</div>
              {item.reverses_transaction_id != null && <div className="text-xs text-slate-600">Возврат списания №{item.reverses_transaction_id}</div>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
