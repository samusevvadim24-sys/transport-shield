"use client";

import { useState } from "react";
import { Modal } from "../../../Modal";
import type { Inspection } from "@/types/database.types";
import { annulInspection } from "@/services/customer-tab.service";

interface AnnulInspectionModalProps {
  inspection: Inspection | null;
  onClose: () => void;
  onDone: (message: string) => void;
  onConflict: (message: string) => void;
}

export default function AnnulInspectionModal({
  inspection,
  onClose,
  onDone,
  onConflict,
}: AnnulInspectionModalProps) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (!inspection) return null;

  const handleExecute = async () => {
    setMessage("");
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setMessage("Укажите причину аннулирования (не менее 3 символов).");
      return;
    }
    setBusy(true);
    try {
      const result = await annulInspection(inspection.docId, inspection.version ?? 1, trimmedReason);
      if (result.error) {
        if (result.code === "PT409") {
          onConflict(result.error.message);
          return;
        }
        setMessage(result.error.message);
        return;
      }
      const data = result.data as { refund_count?: number; refund_total?: number } | null;
      const refundCount = Number(data?.refund_count ?? 0);
      const refundTotal = Number(data?.refund_total ?? 0);
      onDone(
        refundCount > 0
          ? `Осмотр аннулирован. Создан возврат: ${refundTotal.toFixed(2)} BYN (${refundCount} опер.).`
          : "Осмотр аннулирован.",
      );
    } catch (error) {
      console.error("Ошибка аннулирования осмотра:", error);
      setMessage("Не удалось аннулировать осмотр.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Аннулировать осмотр?"
      subtitle={`${inspection.driver} · ${inspection.car.number} · Заявка № ${inspection.docId}`}
      onClose={onClose}
      busy={busy}
      size="compact"
      actions={
        <>
          {message && (
            <p role="alert" className="form-error">
              {message}
            </p>
          )}
          <button onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button className="remove" onClick={handleExecute} disabled={busy}>
            {busy ? "Аннулирование…" : "Аннулировать"}
          </button>
        </>
      }
    >
      <div className="exam-stages" onChange={() => setMessage("")}>
        <p>
          Осмотр будет помечен как «Аннулирован» и останется в журнале. Исходные списания сохраняются; по каждому
          из них создаётся отдельная корректирующая операция возврата на баланс заказчика.
        </p>
        <div>
          <label htmlFor="annul-reason" className="mb-1 block text-xs font-medium text-slate-700">
            Причина аннулирования <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="annul-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Например: ошибочно созданная заявка"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
          />
        </div>
      </div>
    </Modal>
  );
}
