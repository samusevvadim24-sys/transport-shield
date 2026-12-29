import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import XLSX from "xlsx-js-style";
import reader from "xlsx";
import { createClient } from "@supabase/supabase-js";

const load = createJiti(import.meta.url, {
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  jsx: { runtime: "automatic" },
});
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-test";
const { fetchInspectionsData, fetchJournalExport } = load("@/services/customer-tab.service");
const { journalPeriod, journalToday, EXPORT_PAGE_SIZE } = load("@/lib/inspection-journal");
const { readInspectionJournal, readJournalExport } = load("@/lib/inspection-queries");
const { toISO } = load("@/app/utils/dates");
const { buildJournalWorkbook } = load("@/lib/inspection-export");

const period = { startDateFilter: "2026-12-28", endDateFilter: "2026-12-28", search: "" };
const bounds = ["gte.2026-12-27T21:00:00.000Z", "lt.2026-12-28T21:00:00.000Z"];
const inspection = {
  id: 1,
  requested_at: "2026-12-28T08:00:00+03:00",
  medical_date: "2026-12-28T08:12:00+03:00",
  mechanic_date: "2026-12-28T08:25:00+03:00",
  medical_status: "Допущен",
  mechanic_status: "Не допущен",
  overall_status: "Не допущен",
  mechanic_issues: ["Неисправность световых приборов"],
  breathalyzer_value: 0,
  medical_examiner_name: "Иванов",
  mechanic_examiner_name: "Петров",
};

// Exercise the real Supabase query builder without connecting to a database.
function mockRows(t, rows, scope = { role: "admin", actorId: 100 }) {
  const requests = [];
  const db = createClient("https://example.invalid", "offline-test");
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
    if (String(url).startsWith("/api/admin/inspections?")) {
      const params = new URL(url, "https://example.invalid").searchParams;
      const stage = params.get("stage");
      const result = stage ? await readJournalExport(db, stage, params) : await readInspectionJournal(db, scope, params);
      return Response.json(result);
    }
    if (new URL(url).pathname === "/rest/v1/rpc/get_inspection_journal_page") {
      const args = JSON.parse(body);
      requests.push({ method, args });
      const counts = { Все: rows.length, Явиться: rows.filter((row) => row.overall_status === "Явиться").length };
      return Response.json({ inspections: rows.slice(args.p_offset, args.p_offset + args.p_limit), totalCount: rows.length, counts });
    }
    assert.equal(new URL(url).pathname, "/rest/v1/inspection_journal");
    const params = new URL(url).searchParams;
    requests.push({ method, params });
    const offset = Number(params.get("offset"));
    const page = rows.slice(offset, offset + Number(params.get("limit") ?? rows.length));
    const range = page.length ? `${offset}-${offset + page.length - 1}` : "*";
    return new Response(JSON.stringify(page), {
      headers: { "Content-Range": `${range}/${rows.length}` },
    });
  });
  return requests;
}

async function exportSheet(stage, filters = period) {
  const entries = await fetchJournalExport(stage, filters, () => {});
  const workbook = buildJournalWorkbook(stage, entries);
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const saved = reader.read(bytes, { type: "buffer" });
  return saved.Sheets[stage === "medical" ? "Журнал медика" : "Журнал механика"];
}

test("Excel: фактическое время этапа, замечания механика и отметки об аннулировании", async (t) => {
  const requests = mockRows(t, [inspection, { ...inspection, id: 2, overall_status: "Аннулирован" }]);
  const medical = await exportSheet("medical");
  const mechanic = await exportSheet("mechanic");
  assert.deepEqual([medical.D8.v, medical.E8.v, medical.F8.v, medical.I8.v], ["28.12.2026", "08:12", 0, "Иванов"]);
  assert.deepEqual([mechanic.D8.v, mechanic.E8.v, mechanic.I8.v], ["28.12.2026", "08:25", "Петров"]);
  assert.equal(mechanic.F8.v, "Неисправность световых приборов");
  assert.equal(mechanic.H8.v, "Не допущен");
  assert.match(medical.H9.v, /^Аннулирован.*Допущен/s);
  assert.match(mechanic.H9.v, /^Аннулирован.*Не допущен/s);
  for (const [index, stage] of ["medical", "mechanic"].entries()) {
    const { params } = requests[index];
    assert.deepEqual(params.getAll(`${stage}_date`), bounds);
    assert.equal(params.get(`${stage}_status`), "in.(Допущен,Не допущен)");
    assert.equal(params.get("order"), `${stage}_date.asc.nullslast,id.asc`);
    assert.equal(params.has("or"), false);
  }
});

test("Excel: отказ без замечаний, несколько причин и успешный осмотр", async (t) => {
  mockRows(t, [
    { ...inspection, mechanic_issues: null },
    { ...inspection, id: 2, mechanic_issues: ["Лысая резина", "Отсутствие аптечки"] },
    { ...inspection, id: 3, mechanic_status: "Допущен", mechanic_issues: [] },
  ]);
  const sheet = await exportSheet("mechanic");
  assert.equal(sheet.F8.v, "Причина не указана");
  assert.equal(sheet.F9.v, "Лысая резина; Отсутствие аптечки");
  assert.equal(sheet.F10.v, "Исправно");
});

test("Excel: переход через полночь по Минску и отсутствие времени у старой записи", async (t) => {
  mockRows(t, [
    { ...inspection, medical_date: "2026-12-31T20:59:59Z", mechanic_date: "2026-12-31T21:00:00Z" },
    { ...inspection, id: 2, medical_date: null, mechanic_date: null },
  ]);
  const all = { startDateFilter: "", endDateFilter: "", search: "" };
  const medical = await exportSheet("medical", all);
  const mechanic = await exportSheet("mechanic", all);
  assert.deepEqual([medical.D8.v, medical.E8.v], ["31.12.2026", "23:59"]);
  assert.deepEqual([mechanic.D8.v, mechanic.E8.v], ["01.01.2027", "00:00"]);
  assert.match(mechanic.H4.v, /2027/);
  for (const sheet of [medical, mechanic]) assert.deepEqual([sheet.D9.v, sheet.E9.v], ["—", "—"]);
});

test("Excel: на второй странице сохраняются поиск и сортировка по этапу", async (t) => {
  const rows = Array.from({ length: EXPORT_PAGE_SIZE + 1 }, (_, i) => ({ ...inspection, id: i + 1 }));
  const requests = mockRows(t, rows);
  const progress = [];
  const items = await fetchJournalExport("medical", { ...period, search: "1234" }, (p) => progress.push(p));
  assert.deepEqual(items.map((item) => item.docId), rows.map((row) => String(row.id)));
  assert.deepEqual(progress, [{ current: 1, total: 2 }, { current: 2, total: 2 }]);
  assert.equal(requests[1].params.get("offset"), String(EXPORT_PAGE_SIZE));
  assert.equal(requests[1].params.get("search_text"), "ilike.%1234%");
  assert.equal(requests[1].params.get("order"), "medical_date.asc.nullslast,id.asc");
});

test("«Сегодня»: одна RPC на список и все счётчики с точными границами по Минску", async (t) => {
  const requests = mockRows(t, [{ id: 1, requested_at: inspection.requested_at, overall_status: "Явиться", completed_at: null }]);
  for (const statusFilter of ["Явиться", "Все", "Просрочен"]) {
    const page = await fetchInspectionsData({ ...period, currentPage: 1, statusFilter });
    assert.deepEqual(requests.splice(0), [{ method: "POST", args: {
      p_actor_id: 100, p_point_id: null, p_status: statusFilter, p_search: null,
      p_start: bounds[0].slice(4), p_end: bounds[1].slice(3), p_offset: 0, p_limit: 30,
    } }]);
    assert.deepEqual(page.counts, { Все: 1, Явиться: 1 });
    assert.equal(page.pageSize, 30);
  }
});

test("Журнал: односторонние границы, страницы и резервный фильтр для неизвестного статуса", async (t) => {
  const requests = mockRows(t, []);
  for (const dates of [{ startDateFilter: "" }, { endDateFilter: "" }]) {
    await fetchInspectionsData({ ...period, ...dates, currentPage: 3, statusFilter: "Несуществующий" });
  }
  assert.deepEqual(requests.map(({ args }) => [args.p_start, args.p_end, args.p_offset, args.p_status]), [
    [null, bounds[1].slice(3), 60, "Все"], [bounds[0].slice(4), null, 60, "Все"],
  ]);
  assert.equal(toISO(journalToday(new Date("2026-12-31T21:00:00Z"))), "2027-01-01");
  assert.deepEqual(journalPeriod("2026-02-30", ""), { startIso: null, endIso: null });
});

const archived = {
  ...inspection, driver_id: null, driver_record_id: 101, driver_code: "42.1", driver_name: "Тестовый Водитель",
  customer_name: "Старый парк", customer_deleted: true, car_number: "1234АА", car_brand: "Марка",
  license_number: "ВУ-123", license_expiry: "2030-01-01", medical_expiry: "2031-01-01", tech_inspection_expiry: "2032-01-01",
};

test("Удалённые участники: журнал, карточка, поиск, счётчики и обе выгрузки берут сохранённые сведения", async (t) => {
  const requests = mockRows(t, [archived]);
  const filters = { ...period, search: "Старый парк" };
  const { inspections, totalCount } = await fetchInspectionsData({ ...filters, currentPage: 1, statusFilter: "Все" });
  const [item] = inspections;
  assert.equal(totalCount, 1);
  assert.equal(item.driverDeleted, true);
  assert.equal(item.customerDeleted, true);
  assert.equal(item.driverCode, archived.driver_code);
  assert.deepEqual(item.documents, { license: "ВУ-123", licenseExpires: "2030-01-01", medical: "2031-01-01", inspection: "2032-01-01" });
  const { CheckRow } = load("@/app/dashboard/admin/components/ui/CheckRow");
  const { CheckCard } = load("@/app/dashboard/admin/components/ui/CheckCard");
  for (const component of [CheckRow, CheckCard]) {
    const html = renderToStaticMarkup(createElement(component, { item }));
    assert.match(html, /Тестовый Водитель/);
    assert.match(html, /Старый парк/);
    assert.match(html, /1234АА/);
    assert.doesNotMatch(html, /Не указан|Повторный осмотр|Вызвать на пункт/);
  }
  for (const stage of ["medical", "mechanic"]) {
    const sheet = await exportSheet(stage, filters);
    assert.deepEqual([sheet.B8.v, sheet.C8.v, sheet.K8.v, sheet.L8.v], ["Тестовый Водитель", "Старый парк", "1234АА", "Марка"]);
  }
  assert.equal(requests[0].args.p_search, "Старый парк");
  for (const { params } of requests.slice(1)) assert.equal(params.get("search_text"), "ilike.%Старый парк%");
});

test("Журнал сотрудника сохраняет ограничение по пункту при поиске удалённого водителя", async (t) => {
  const requests = mockRows(t, [archived], { role: "employee", actorId: 123, pointId: 17 });
  const result = await fetchInspectionsData({ ...period, search: "42.1", currentPage: 1, statusFilter: "Все" });
  assert.equal(result.inspections[0].driver, archived.driver_name);
  assert.equal(requests.length, 1);
  const { args } = requests[0];
  assert.deepEqual([args.p_actor_id, args.p_point_id, args.p_search], [123, 17, "42.1"]);
});

test("Кабинет заказчика: водитель из архива не заменяет действующего с тем же номером", async (t) => {
  const { driversForDate } = load("@/app/dashboard/customer/types");
  const { CustomerDashboardService } = load("@/services/customer-dashboard.service");
  const Summary = load("@/app/dashboard/customer/components/CustomerDashboardSummary").default;
  const Grid = load("@/app/dashboard/customer/components/CustomerDriversGrid").default;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "/api/customer/inspections?customerId=7&month=2026-12");
    return Response.json([archived, { ...archived, id: 2 }]);
  });
  const checks = await CustomerDashboardService.getInspections(7, "2026-12");
  const roster = [{ id: 202, name: "Новый водитель", driver_id: archived.driver_code }];
  const visible = driversForDate(roster, checks);
  assert.equal(visible.length, 2);
  assert.equal(visible[1].name, archived.driver_name);
  assert.equal(visible[1].archived, true);
  assert.equal(visible[0].name, "Новый водитель");
  assert.equal(driversForDate([], checks).length, 1);
  assert.deepEqual(driversForDate(roster, []), roster);
  const grid = renderToStaticMarkup(createElement(Grid, { drivers: visible, checks, search: "Тестовый" }));
  assert.match(grid, /Архив/);
  assert.match(grid, /2 прохождения/);
  assert.doesNotMatch(grid, /Новый водитель/);
  const summary = renderToStaticMarkup(createElement(Summary, {
    drivers: roster, checks, stats: { approved: 0, rejected: 2, pending: 0 },
  }));
  assert.match(summary, /Без осмотра <b>1<\/b>/);
});

test("Вызов: уведомление, действия и история используют пункт текущего осмотра", () => {
  const { getDisplayStatus } = load("@/app/dashboard/driver/utils");
  const ActionBlock = load("@/app/dashboard/driver/components/DriverActionBlock").default;
  const History = load("@/app/dashboard/driver/components/DriverHistory").default;
  const check = { overall_status: "Явиться", inspection_points: { name: "Пункт Б", address: "  Улица Б, 2  " } };
  const message = getDisplayStatus(check);
  assert.match(message, /по адресу: Улица Б, 2$/);
  const block = renderToStaticMarkup(createElement(ActionBlock, { latestCheck: check, inspectionAddress: "Улица А, 1" }));
  const history = renderToStaticMarkup(createElement(History, { checks: [check], dateTime: () => "08:00" }));
  assert.ok(block.includes(message) && history.includes(message));
  assert.doesNotMatch(block, /Улица А/);
  assert.match(getDisplayStatus({ ...check, inspection_points: { name: "Пункт Б" } }), /Пункт Б.*Уточните адрес/);
  assert.match(getDisplayStatus({ ...check, inspection_points: null }), /Уточните адрес/);
});
