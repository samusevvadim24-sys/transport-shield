import type { Employee, EmployeeRole } from "@/types/database.types";

export interface EmployeeInput {
  login: string;
  surname: string;
  role: EmployeeRole;
  inspection_point_id: number;
  password: string;
}

export interface EmployeeUpdateInput {
  login: string;
  surname: string;
  role: EmployeeRole;
  inspection_point_id: number;
  password?: string;
}

function normalizeEmployee(value: unknown): Employee {
  const row = (value ?? {}) as Record<string, unknown>;
  const role = row.role === "mechanic" ? "mechanic" : "medic";
  const pointId = Number(row.inspection_point_id);
  return {
    id: Number(row.id),
    login: String(row.login ?? ""),
    surname: String(row.surname ?? ""),
    role,
    inspection_point_id: Number.isInteger(pointId) && pointId > 0 ? pointId : null,
  };
}

export async function fetchEmployees(): Promise<Employee[]> {
  const response = await fetch("/api/admin/employees", {
    credentials: "include",
    cache: "no-store",
  });
  let body: { employees?: unknown; error?: string } = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) throw new Error(body.error || "Не удалось загрузить сотрудников");
  return Array.isArray(body.employees) ? body.employees.map(normalizeEmployee) : [];
}

export async function createEmployee(values: EmployeeInput): Promise<{ employee: Employee | null; error: Error | null }> {
  try {
    const response = await fetch("/api/admin/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(values),
    });
    let body: { employee?: unknown; error?: string } = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      return { employee: null, error: new Error(body.error || "Не удалось создать сотрудника") };
    }
    if (!body.employee) {
      return { employee: null, error: new Error("Сервер не вернул созданного сотрудника") };
    }
    return { employee: normalizeEmployee(body.employee), error: null };
  } catch {
    return { employee: null, error: new Error("Сбой соединения. Попробуйте ещё раз.") };
  }
}

export async function updateEmployee(
  id: number,
  values: EmployeeUpdateInput,
): Promise<{ employee: Employee | null; error: Error | null }> {
  try {
    const response = await fetch(`/api/admin/employees/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(values),
    });
    let body: { employee?: unknown; error?: string } = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      return { employee: null, error: new Error(body.error || "Не удалось обновить сотрудника") };
    }
    if (!body.employee) {
      return { employee: null, error: new Error("Сервер не вернул данные сотрудника") };
    }
    return { employee: normalizeEmployee(body.employee), error: null };
  } catch {
    return { employee: null, error: new Error("Сбой соединения. Попробуйте ещё раз.") };
  }
}

export async function deleteEmployee(id: number): Promise<{ error: Error | null }> {
  try {
    const response = await fetch(`/api/admin/employees/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    let body: { error?: string } = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      return { error: new Error(body.error || "Не удалось удалить сотрудника") };
    }
    return { error: null };
  } catch {
    return { error: new Error("Сбой соединения. Попробуйте ещё раз.") };
  }
}
