import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import XLSX from "xlsx-js-style";
import reader from "xlsx";

const load = createJiti(import.meta.url, {
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  jsx: { runtime: "automatic" },
});
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-test";
const { fetchInspectionsData, fetchStatusCounts, fetchJournalExport, PAGE_SIZE } = load("@/services/customer-tab.service");
const { journalPeriod, journalToday } = load("@/lib/inspection-journal");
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
function mockRows(t, rows) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, { method }) => {
    const params = new URL(url).searchParams;
    requests.push({ method, params });
    const offset = Number(params.get("offset"));
    const page = rows.slice(offset, offset + Number(params.get("limit") ?? rows.length));
    const range = page.length ? `${offset}-${offset + page.length - 1}` : "*";
    return new Response(method === "HEAD" ? null : JSON.stringify(page), {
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
  const rows = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({ ...inspection, id: i + 1 }));
  const requests = mockRows(t, rows);
  const progress = [];
  const items = await fetchJournalExport("medical", { ...period, search: "1234" }, (p) => progress.push(p));
  assert.deepEqual(items.map((item) => item.docId), rows.map((row) => String(row.id)));
  assert.deepEqual(progress, [{ current: 1, total: 2 }, { current: 2, total: 2 }]);
  assert.equal(requests[1].params.get("offset"), String(PAGE_SIZE));
  assert.match(requests[1].params.get("drivers.or"), /1234/);
  assert.equal(requests[1].params.get("order"), "medical_date.asc.nullslast,id.asc");
});

test("«Сегодня»: список и счётчик «Явиться» используют дату заявки", async (t) => {
  const requests = mockRows(t, [{ id: 1, requested_at: inspection.requested_at, overall_status: "Явиться", completed_at: null }]);
  await fetchInspectionsData({ ...period, currentPage: 1, statusFilter: "Явиться" });
  await fetchInspectionsData({ ...period, currentPage: 1, statusFilter: "Все" });
  await fetchStatusCounts(period);
  const summoned = requests.filter(({ params }) => params.get("overall_status") === "eq.Явиться");
  assert.deepEqual(summoned.map(({ method }) => method), ["GET", "HEAD"]);
  for (const { params } of summoned) {
    assert.deepEqual(params.getAll("requested_at"), bounds);
    assert.equal(params.has("completed_at"), false);
  }
  const all = requests.filter(({ params }) => params.has("or"));
  assert.deepEqual(all.map(({ method }) => method), ["GET", "HEAD"]);
  for (const { params } of all) {
    assert.match(params.get("or"), /overall_status\.in\.\("Ожидание","Явиться"\),requested_at\.gte\.[^,]+,requested_at\.lt\./);
  }
});

test("«Все»: «Явиться» входит и в односторонние диапазоны дат", async (t) => {
  const requests = mockRows(t, []);
  for (const dates of [{ startDateFilter: "" }, { endDateFilter: "" }]) {
    await fetchInspectionsData({ ...period, ...dates, currentPage: 1, statusFilter: "Все" });
  }
  assert.match(requests[0].params.get("or"), /Явиться"\),requested_at\.lt/);
  assert.match(requests[1].params.get("or"), /Явиться"\),requested_at\.gte/);
  assert.equal(toISO(journalToday(new Date("2026-12-31T21:00:00Z"))), "2027-01-01");
  assert.deepEqual(journalPeriod("2026-02-30", ""), { startIso: null, endIso: null });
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
