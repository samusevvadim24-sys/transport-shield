import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-test";
const { minskDay, daysUntil, minskMonth, formatMinskDateTime } = load("@/lib/minsk-time");
const { requestDeadline, remainingCooldown } = load("@/app/dashboard/driver/utils");

test("Календарь, период, документы и время событий используют полночь в Минске", () => {
  assert.equal(minskDay("2026-12-31T20:59:59.999Z"), "2026-12-31");
  assert.equal(minskDay("2026-12-31T21:00:00.000Z"), "2027-01-01");
  assert.equal(formatMinskDateTime("2026-12-31T21:00:00Z"), "01.01.2027, 00:00");
  assert.equal(daysUntil("2026-12-31", "2027-01-01"), -1);
  assert.equal(daysUntil("01.01.2027", "2027-01-01"), 0);
  assert.equal(daysUntil("2028-03-02", "2028-02-28"), 3);
  assert.equal(daysUntil("2027-02-29"), null);
  assert.equal(daysUntil(null), null);
  assert.equal(minskMonth("2026-13"), null);
  assert.deepEqual(minskMonth("2028-02"), { startIso: "2028-01-31T21:00:00.000Z", endIso: "2028-02-29T21:00:00.000Z" });
});

test("Водитель: вызов и ожидание истекают через 12 часов, аннулирование освобождает заявку сразу", () => {
  const requested_at = "2026-12-31T20:59:59Z";
  const completed_at = "2026-12-31T21:20:00Z";
  const deadline = Date.parse("2027-01-01T08:59:59Z");
  for (const overall_status of ["Явиться", "Ожидание"]) {
    const check = { overall_status, requested_at, medical_date: completed_at };
    assert.equal(requestDeadline(check), deadline);
    assert.equal(remainingCooldown(check, deadline - 1), null);
    assert.equal(remainingCooldown(check, deadline), 0);
  }
  for (const overall_status of ["Аннулирован", "Просрочен"]) {
    assert.equal(remainingCooldown({ overall_status, requested_at, completed_at }, Date.parse(completed_at)), 0);
  }
  assert.equal(remainingCooldown({ overall_status: "Допущен", requested_at, completed_at }, Date.parse(completed_at)), 43_200_000);
});

test("История водителя: запрос ограничен минскими сутками и включает данные специалистов", async (t) => {
  const { fetchDriverInspectionHistory } = load("@/services/driver-history.service");
  const { examinerName } = load("@/lib/inspection-format");
  let params;
  t.mock.method(globalThis, "fetch", async (url) => {
    params = new URL(url).searchParams;
    return Response.json([]);
  });
  const result = await fetchDriverInspectionHistory(12, "2026-12-31", "2026-12-31");
  assert.equal(result.error, null);
  assert.deepEqual(params.getAll("requested_at"), ["gte.2026-12-30T21:00:00.000Z", "lt.2026-12-31T21:00:00.000Z"]);
  assert.match(params.get("select"), /medical_examiner:users.*mechanic_examiner:users/);
  assert.equal(examinerName("Иванов", { surname: "Другой" }, "—"), "Иванов");
  assert.equal(examinerName("login", { login: "login", surname: "Петров" }, "—"), "Петров");
});

test("Кабинет водителя: обе страницы используют сохранённое имя или фамилию связанного сотрудника", async (t) => {
  const { DriverDashboardService } = load("@/services/driver-dashboard.service");
  const offsets = [];
  const first = { medical_examiner_name: "Иванов", medical_examiner: { surname: "После замены" },
    mechanic_examiner_name: "tech", mechanic_examiner: { login: "tech", surname: "Петров" } };
  const second = { medical_examiner: { login: "123", surname: "Сидоров" }, mechanic_examiner: null };
  t.mock.method(globalThis, "fetch", async (url) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get("driver_id"), "eq.12");
    assert.match(params.get("select"), /medical_examiner:users.*mechanic_examiner:users/);
    offsets.push(params.get("offset"));
    return Response.json(offsets.length === 1 ? Array(500).fill(first) : [second]);
  });
  const checks = await DriverDashboardService.getChecks(12, new AbortController().signal);
  assert.deepEqual(offsets, ["0", "500"]);
  assert.equal(checks.length, 501);
  assert.equal(checks[0].medical_examiner_name, "Иванов");
  assert.equal(checks[0].mechanic_examiner_name, "Петров");
  assert.equal(checks.at(-1).medical_examiner_name, "Сидоров");
  assert.equal(checks.at(-1).mechanic_examiner_name, null);
});
