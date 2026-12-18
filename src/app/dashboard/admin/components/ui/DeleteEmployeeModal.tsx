"use client";

import { Removal } from "../../../Modal";
import type { Employee } from "@/types/database.types";

interface DeleteEmployeeModalProps {
  employee: Employee;
  pointName: string;
  loading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export default function DeleteEmployeeModal({
  employee,
  pointName,
  loading = false,
  errorMessage = null,
  onClose,
  onConfirm,
}: DeleteEmployeeModalProps) {
  const roleLabel = employee.role === "medic" ? "Медик" : "Механик";
  return (
    <Removal
      title="Удалить сотрудника?"
      loading={loading}
      onClose={onClose}
      onConfirm={onConfirm}
      error={errorMessage}
      dismissOutside
      consequence="Сотрудник потеряет доступ к системе, его активные сессии будут завершены. История проведённых осмотров сохранится."
    >
      <strong>{employee.login}</strong>
      {employee.surname ? ` (${employee.surname})` : ""}
      {` · ${roleLabel}`}
      {pointName ? ` · ${pointName}` : ""}
    </Removal>
  );
}
