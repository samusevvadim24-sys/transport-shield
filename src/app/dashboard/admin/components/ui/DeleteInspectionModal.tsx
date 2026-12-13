import { Removal } from "../../../Modal";

import { Inspection } from "../../../../../types/database.types";

interface DeleteInspectionModalProps {
  isOpen: boolean;
  loading: boolean;
  inspection: Inspection | null;
  onClose: () => void;
  onExecute: () => void;
}

export default function DeleteInspectionModal({
  isOpen,
  loading,
  inspection,
  onClose,
  onExecute,
}: DeleteInspectionModalProps) {
  if (!isOpen || !inspection) return null;
  return (
    <Removal
      loading={loading}
      title="Удалить осмотр?"
      onClose={onClose}
      onConfirm={onExecute}
      consequence="Осмотр будет удалён из базы данных без возможности восстановления."
    >
      <strong>{inspection.driver}</strong>
      <br />
      {inspection.car.number} · {inspection.date}
    </Removal>
  );
}
