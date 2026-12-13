"use client";
import { Removal } from "../../../Modal";

import type { Driver } from "@/types/database.types";

interface DeleteDriverModalProps {
  isOpen: boolean;
  driver: Driver | null;
  loading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export default function DeleteDriverModal({
  isOpen,
  driver,
  loading,
  errorMessage,
  onClose,
  onConfirm,
}: DeleteDriverModalProps) {
  if (!isOpen || !driver) return null;
  return (
    <Removal
      title="Удалить водителя?"
      loading={loading}
      onClose={onClose}
      onConfirm={onConfirm}
      error={errorMessage}
      consequence="Водитель исчезнет из списка. История осмотров и списаний заказчика сохранится, включая ФИО и данные автомобиля на момент осмотра."
    >
      <strong>{driver.name || "Без имени"}</strong>
    </Removal>
  );
}
