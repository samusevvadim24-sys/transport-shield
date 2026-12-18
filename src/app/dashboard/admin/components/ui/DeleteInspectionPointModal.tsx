"use client";

import { Removal } from "../../../Modal";
import type { InspectionPoint } from "@/types/database.types";

interface DeleteInspectionPointModalProps {
  point: InspectionPoint;
  loading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export default function DeleteInspectionPointModal({
  point,
  loading = false,
  errorMessage = null,
  onClose,
  onConfirm,
}: DeleteInspectionPointModalProps) {
  return (
    <Removal
      title="Удалить пункт осмотра?"
      loading={loading}
      onClose={onClose}
      onConfirm={onConfirm}
      error={errorMessage}
      dismissOutside
      consequence="Водители, сотрудники и незавершённые осмотры будут переведены на первый оставшийся пункт. Завершённые осмотры и история списаний сохранятся."
    >
      <strong>{point.name || `Пункт №${point.id}`}</strong>
      {point.address ? ` · ${point.address}` : ""}
    </Removal>
  );
}
