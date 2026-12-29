import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { NextRequest } from "next/server.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "offline-test";
const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
const { inspectionBalanceRows, inspectionBalanceWorkbook, balanceChange, signedAmount } = load("@/lib/balance");
const req = (path, body) => new NextRequest(`https://example.invalid${path}`, {
  headers: { cookie: "ts_auth_session=offline-test" },
  ...(body && { method: "POST", body: JSON.stringify(body) }),
});

function dbMock(t, role, handle, pointId = null) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/get_auth_session")) return Response.json([{
      id: 100, role, login: "tester", inspection_point_id: pointId, expires_at: new Date(Date.now() + 60000).toISOString(),
    }]);
    return handle(pathname.split("/").at(-1), searchParams, options?.body ? JSON.parse(options.body) : null);
  });
}

test("Журнал: роль и пункт берутся из сессии, после её проверки выполняется один запрос", async (t) => {
  const admin = load("@/app/api/admin/inspections/route").GET;
  const employee = load("@/app/api/employee/inspections/route").GET;
  const path = "/api/employee/inspections?actorId=222&pointId=18&page=2&search=test&status=Явиться";
  for (const role of ["admin", "medic", "mechanic", "customer", "driver"]) {
    await t.test(role, async (t) => {
      const calls = [];
      dbMock(t, role, (rpc, _, args) => {
        calls.push({ rpc, args });
        return Response.json({ inspections: [], counts: { Все: 8 }, totalCount: 3, refreshAfterMs: 15203 });
      }, 17);
      for (const method of [admin, employee]) {
        const allowed = method === admin ? role === "admin" : role === "medic" || role === "mechanic";
        const response = await method(req(path));
        assert.equal(response.status, allowed ? 200 : 403);
        if (allowed) {
          assert.equal(response.headers.get("cache-control"), "private, no-store");
          assert.deepEqual(await response.json(), { inspections: [], counts: { Все: 8 }, totalCount: 3, pageSize: 30, refreshAfterMs: 15203 });
          assert.deepEqual(calls.splice(0), [{ rpc: "get_inspection_journal_page", args: {
            p_actor_id: 100, p_point_id: role === "admin" ? null : 17, p_search: "test", p_status: "Явиться",
            p_start: null, p_end: null, p_offset: 30, p_limit: 30,
          } }]);
        } else assert.equal(calls.length, 0);
      }
    });
  }
  dbMock(t, "mechanic", () => Response.json({ code: "PT403", message: "Пункт удалён" }, { status: 403 }), 17);
  assert.equal((await employee(req(path))).status, 403);
});

test("API пополнения не округляет доли копейки и не приводит посторонние типы к числам", async (t) => {
  const { POST } = load("@/app/api/admin/customers/[id]/top-up/route");
  const sent = [];
  dbMock(t, "admin", (rpc, _, body) => {
    sent.push({ rpc, ...body });
    return Response.json(10.15);
  });
  const topUp = (amount) => POST(req("/api/admin/customers/2/top-up", { amount }), { params: Promise.resolve({ id: "2" }) });
  for (const value of [null, [], true, false, [12], "NaN", "0,001", 0.001, 1.234, 0, -1, 1e10]) {
    assert.equal((await topUp(value)).status, 400, String(value));
  }
  assert.equal(sent.length, 0);
  for (const value of ["0,15", 0.15]) assert.deepEqual(await (await topUp(value)).json(), { balance: 10.15 });
  assert.deepEqual(sent.map(({ rpc, p_amount }) => [rpc, p_amount]), [["top_up_customer_balance", 0.15], ["top_up_customer_balance", 0.15]]);
});

test("Операции: API сохраняет возврат, запрашивает вторую страницу и разделяет пополнения", async (t) => {
  const charges = load("@/app/api/inspection-charges/route").GET;
  const deposits = load("@/app/api/customer-deposits/route").GET;
  const calls = [];
  dbMock(t, "customer", (rpc, params, body) => {
    if (rpc === "customers") return Response.json([{ user_id: params.get("id") === "eq.1" ? 100 : 300 }]);
    calls.push({ rpc, params, body });
    if (rpc === "customer_balance_transactions") return Response.json([]);
    return Response.json(params.get("offset") === "0" ? Array(500).fill({ amount: -0.01 }) : [{ amount: 5, reverses_transaction_id: 1 }]);
  });
  const path = "/api/inspection-charges?customerId=1&month=2027-01";
  assert.equal((await charges(req(path.replace("Id=1", "Id=2")))).status, 403);
  assert.equal((await charges(req(path.replace("01", "13")))).status, 400);
  assert.equal(calls.length, 0);
  const items = await (await charges(req(path))).json();
  assert.equal(items.length, 501);
  assert.equal(items.at(-1).reverses_transaction_id, 1);
  assert.equal(balanceChange(items), 0);
  assert.deepEqual(calls[0].body, { p_customer_id: 1, p_start: "2026-12-31T21:00:00.000Z", p_end: "2027-01-31T21:00:00.000Z" });
  assert.equal(calls[1].params.get("offset"), "500");
  await deposits(req(path.replace("inspection-charges", "customer-deposits")));
  assert.equal(calls[2].params.get("type"), "eq.deposit");
  assert.deepEqual(calls[2].params.getAll("created_at"), ["gte.2026-12-31T21:00:00.000Z", "lt.2027-01-31T21:00:00.000Z"]);
});

test("Строки Excel включают возврат, исходное списание, знак и минское время", () => {
  const items = [0.1, -0.1, -0.2].map((amount, i) => ({ amount, id: 3 - i, billed_component: "mechanic",
    reverses_transaction_id: i ? null : 2, created_at: "2026-12-31T21:00:00Z" }));
  const rows = inspectionBalanceRows(items);
  assert.equal(rows[0].Дата, "01.01.2027, 00:00");
  assert.equal(rows[0].Операция, "Возврат за техосмотр");
  assert.equal(rows[0]["Возврат списания №"], 2);
  assert.deepEqual(rows.map((row) => row["Изменение, BYN"]), [0.1, -0.1, -0.2]);
  assert.equal(signedAmount(balanceChange(items)), "−0.20 BYN");
});

test("XLSX после записи и чтения сохраняет числа, знаки, ссылки на списания и точный итог", async () => {
  const XLSX = await import("xlsx");
  const amounts = [0.1, -0.1, -0.2];
  const entries = amounts.map((amount, i) => ({ amount, id: 3 - i, billed_component: "medical", balance_after: 1,
    reverses_transaction_id: i ? null : 2, created_at: "2026-12-31T21:00:00Z" }));
  const readSheet = (items) => {
    const bytes = XLSX.write(inspectionBalanceWorkbook(XLSX, items), { type: "buffer", bookType: "xlsx" });
    return XLSX.read(bytes, { type: "buffer" }).Sheets["Списания и возвраты"];
  };
  const sheet = readSheet(entries);
  assert.equal(sheet.A2.v, "01.01.2027, 00:00");
  assert.equal(sheet.B2.v, "Возврат за медосмотр");
  assert.deepEqual([sheet.L2.v, sheet.M2.v, sheet.L3.v], [3, 2, 2]);
  assert.deepEqual([sheet.G2.v, sheet.G3.v, sheet.G4.v], amounts);
  assert.deepEqual([sheet.G2.w, sheet.G3.w, sheet.H2.w], ["+0.10", "-0.10", "1.00"]);
  assert.deepEqual([sheet.A5.v, sheet.G5.t, sheet.G5.v, sheet.G5.w], ["Итого", "n", -0.2, "-0.20"]);
  assert.equal(readSheet(entries.slice(0, 2)).G4.w, "0.00");
  assert.equal(readSheet(entries.slice(0, 1)).G3.w, "+0.10");
});

test("Кабинет: осмотры ограничены владельцем и минским месяцем, доступны вторая страница и состав этапов", async (t) => {
  const { GET } = load("@/app/api/customer/inspections/route");
  const calls = [];
  dbMock(t, "customer", (table, params) => {
    if (table === "customers") return Response.json([{ user_id: params.get("id") === "eq.7" ? 100 : 300 }]);
    assert.equal(table, "inspection_journal");
    calls.push(params);
    return Response.json(params.get("offset") === "0" ? Array(500).fill({ id: 10 }) : [{ id: 11, inspection_scope: "mechanic" }]);
  });
  const path = "/api/customer/inspections?customerId=7&month=2027-01";
  assert.equal((await GET(req(path.replace("Id=7", "Id=2")))).status, 403);
  assert.equal((await GET(req(path.replace("-01", "-13")))).status, 400);
  assert.equal(calls.length, 0);
  const response = await GET(req(path));
  const rows = await response.json();
  assert.equal(rows.length, 501);
  assert.equal(rows.at(-1).inspection_scope, "mechanic");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(calls.map((p) => p.get("offset")), ["0", "500"]);
  for (const p of calls) {
    assert.equal(p.get("customer_id"), "eq.7");
    assert.equal(p.get("order"), "requested_at.desc,id.desc");
    assert.match(p.get("select"), /inspection_scope/);
    assert.deepEqual(p.getAll("requested_at"), ["gte.2026-12-31T21:00:00.000Z", "lt.2027-01-31T21:00:00.000Z"]);
  }
});

test("Создание и оба маршрута редактирования проверяют марку, номер и логин до записи", async (t) => {
  const create = load("@/app/api/admin/drivers/route").POST;
  const update = load("@/app/api/admin/drivers/[id]/route").PUT;
  const legacy = load("@/app/api/admin/drivers/update/route").POST;
  const calls = [];
  dbMock(t, "admin", (rpc, _, body) => {
    calls.push({ rpc, ...body });
    return Response.json({ id: 1 });
  });
  const data = { name: "ФИО", car_brand: " Авто ", login: "202.3", driver_id: "202.3", driver_id_record: 1, customer_id: 2 };
  for (const method of [create, update, legacy]) {
    const send = (overrides) => method(req("/api/admin/drivers", { ...data, ...overrides }), { params: Promise.resolve({ id: "1" }) });
    for (const invalid of [{ car_brand: "\t " }, { car_brand: null }, { driver_id: "" }, { login: "101.1" },
      { license_expiry: "01.02" }, { tech_inspection_expiry: "2027-02-29" }, { medical_expiry: "31.04.2028" },
      { insurance_expiry: "0000-01-01" }, { medical_expiry: [] }, { insurance_expiry: false }]) {
      const response = await send({ password: "test", ...invalid });
      assert.equal(response.status, 400);
    }
    if (method !== create) assert.equal((await send({ insurance_expiry: "29.02.2028", license_expiry: "2028-06-15", medical_expiry: "" })).status, 200);
  }
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.deepEqual([call.p_driver_id, call.p_driver_code, call.p_login, call.p_car_brand], [1, "202.3", "202.3", "Авто"]);
    assert.deepEqual([call.p_insurance_expiry, call.p_license_expiry, call.p_medical_expiry], ["2028-02-29", "2028-06-15", null]);
  }
});

test("Договор: администратор читает снимок и подтверждает только полные условия с точностью до копейки", async (t) => {
  const { GET, POST } = load("@/app/api/admin/customers/[id]/contract/route");
  const path = "/api/admin/customers/7/contract";
  const context = { params: Promise.resolve({ id: "7" }) };
  const calls = [];
  dbMock(t, "admin", (rpc, _, args) => {
    calls.push({ rpc, args });
    if (args.p_number === "устарел") return Response.json({ code: "PT409", message: "Договор изменился" }, { status: 409 });
    return Response.json({ customer: { id: 7 }, tariffs: args.p_points || [], options: [] });
  });
  const doc = await GET(req(path), context);
  assert.equal(doc.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(calls.pop(), { rpc: "get_customer_contract", args: { p_admin_id: 100, p_customer_id: 7 } });
  const point = { id: 4, name: "Север", address: "Победы, 3", medical_exam_price: 1.01, mechanic_exam_price: 2 };
  const post = (data) => POST(req(path, { confirmed: true, number: "11", date: "2026-01-01", points: [point], ...data }), context);
  for (const data of [{ confirmed: false }, { date: "2025-02-29" }, { number: " " }, { points: [null] },
    { points: [] }, { points: [point, point] }, { points: [{ ...point, address: " " }] },
    { points: [{ ...point, medical_exam_price: 0.001 }] }, { points: [{ ...point, mechanic_exam_price: "2" }] }]) {
    assert.equal((await post(data)).status, 400);
  }
  assert.equal(calls.length, 0);
  const response = await post({});
  assert.equal(response.status, 200);
  assert.deepEqual(calls.pop(), { rpc: "confirm_contract_tariffs", args: {
    p_admin_id: 100, p_customer_id: 7, p_number: "11", p_date: "2026-01-01", p_points: [point],
  } });
  assert.equal((await post({ number: "устарел" })).status, 409);
});

test("Открывать и подтверждать договор может только администратор", async (t) => {
  const { GET, POST } = load("@/app/api/admin/customers/[id]/contract/route");
  dbMock(t, "customer", () => assert.fail("Нет доступа к условиям"));
  for (const method of [GET, POST]) {
    assert.equal((await method(req("/api/admin/customers/7/contract"), { params: Promise.resolve({ id: "7" }) })).status, 403);
  }
});

test("Водитель: один запрос на действие, срок и состав осмотра определяет база", async (t) => {
  const { POST } = load("@/app/api/driver/inspections/actions/route");
  const path = "/api/driver/inspections/actions";
  const send = (extra) => POST(req(path, { action: "create", driverDbId: 21, ...extra }));
  const calls = [];
  dbMock(t, "driver", (rpc, _, args) => {
    calls.push({ rpc, args });
    if (args.p_inspection_id === 31) return Response.json({ code: "PT409", message: "Срок действия заявки истёк" }, { status: 409 });
    if (args.p_driver_id === 22) return Response.json({ ok: false, inspectionId: 16, overall_status: "Явиться" });
    return Response.json({ ok: true, inspection: { id: 30, mechanic_status: "Не требуется" } });
  });
  for (const driverDbId of [null, false, true, 0, -2, 1.5, "3.5", [2], 1e20]) {
    assert.equal((await send({ driverDbId })).status, 400);
    assert.equal((await send({ action: "acknowledge", inspectionId: driverDbId })).status, 400);
  }
  assert.equal((await send({ action: "other" })).status, 400);
  assert.equal(calls.length, 0);
  const created = await send({ actorId: 999, inspectionId: 33, inspection_scope: "both" });
  assert.equal(created.status, 200);
  assert.equal((await created.json()).inspection.mechanic_status, "Не требуется");
  assert.equal((await send({ action: "acknowledge", inspectionId: "30" })).status, 200);
  assert.deepEqual(calls.splice(0), [
    { rpc: "driver_inspection_action", args: { p_actor_id: 100, p_driver_id: 21, p_action: "create", p_inspection_id: null } },
    { rpc: "driver_inspection_action", args: { p_actor_id: 100, p_driver_id: 21, p_action: "acknowledge", p_inspection_id: 30 } },
  ]);
  const conflict = await send({ driverDbId: 22 });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).inspectionId, 16);
  const expired = await send({ action: "acknowledge", inspectionId: 31 });
  assert.equal(expired.status, 409);
  assert.match((await expired.json()).error, /истёк/);
  assert.equal(calls.length, 2);
});

test("Сотрудники: этап берётся из роли, история незавершённого осмотра учитывает пункт и дату этапа", async (t) => {
  const { POST } = load("@/app/api/employee/inspections/complete/route");
  const { GET } = load("@/app/api/employee/inspections/history/route");
  const charges = load("@/app/api/inspection-charges/route").GET;
  const driverAction = load("@/app/api/driver/inspections/actions/route").POST;
  const payload = { id: 12, version: 3, medical: { drug: true }, mechanic: { issues: [] }, p_actor_id: 77 };
  for (const role of ["medic", "mechanic"]) {
    await t.test(role, async (t) => {
      let pointActive = true;
      const start = Date.parse("2026-12-28T12:00:00Z");
      t.mock.timers.enable({ apis: ["Date"], now: start + 43_199_999 });
      let inspection = { id: 12, inspection_point_id: 19, overall_status: "Явиться", medical_status: "Явиться",
        requested_at: new Date(start).toISOString(), mechanic_status: "Не требуется", completed_at: null, mechanic_date: null, medical_date: null };
      const calls = [];
      dbMock(t, role, (table, params, args) => {
        if (table === "inspection_points") {
          assert.equal(params.get("id"), "eq.17");
          assert.equal(params.get("deleted_at"), "is.null");
          return Response.json(pointActive ? [{ id: 17 }] : []);
        }
        if (table === "inspections") {
          assert.match(params.get("select"), /requested_at/);
          assert.match(params.get("select"), /medical_date,mechanic_date/);
          return Response.json([inspection]);
        }
        calls.push({ table, args });
        return Response.json([]);
      }, 17);
      assert.equal((await driverAction(req("/api/driver/inspections/actions", { action: "create", driverDbId: 1 }))).status, 403);
      const completeStage = () => POST(req("/api/employee/inspections/complete", payload));
      const history = () => GET(req("/api/employee/inspections/history?id=12"));
      assert.equal((await completeStage()).status, 200);
      const component = role === "medic" ? "medical" : "mechanic";
      assert.deepEqual(calls.splice(0), [{ table: "complete_inspection_stage", args: {
        p_actor_id: 100, p_inspection_id: 12, p_expected_version: 3, p_component: component, p_payload: payload[component],
      } }]);
      assert.equal((await history()).status, 200);
      assert.equal(calls.pop().table, "inspection_events");
      t.mock.timers.tick(1);
      assert.equal((await history()).status, 403, "Истёкшая заявка другого пункта больше не общая");
      inspection = { ...inspection, requested_at: new Date(start + 60_000).toISOString(), medical_date: "2026-12-28T18:00:00Z" };
      assert.equal((await history()).status, 403);
      inspection = { ...inspection, inspection_point_id: 17 };
      assert.equal((await history()).status, 200);
      assert.equal(calls.pop().table, "inspection_events");
      pointActive = false;
      assert.equal((await history()).status, 403);
      assert.equal((await completeStage()).status, 403);
      assert.equal((await charges(req("/api/inspection-charges?customerId=3"))).status, 403);
      assert.equal(calls.length, 0);
    });
  }
});
