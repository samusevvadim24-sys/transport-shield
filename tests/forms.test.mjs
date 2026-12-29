import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { JSDOM } from "jsdom";
import { act, createElement as h } from "react";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-test";
const load = createJiti(import.meta.url, {
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  jsx: { runtime: "automatic" },
});
// Initialize the offline Supabase client before adding a browser environment.
load("@/lib/supabase");
const { window } = new JSDOM("<div id='root'></div>", { url: "https://example.invalid", pretendToBeVisual: true });
Object.assign(globalThis, {
  window, document: window.document, HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement, IS_REACT_ACT_ENVIRONMENT: true,
});
window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
window.HTMLDialogElement.prototype.show = window.HTMLDialogElement.prototype.showModal;
window.HTMLDialogElement.prototype.close = function () { this.open = false; };
const { createRoot } = await import("react-dom/client");
after(() => window.close());

const $ = (selector) => document.querySelector(selector);
const click = (selector) => act(async () => $(selector).click());
const fill = (selector, value) => act(async () => {
  const input = $(selector);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
});
async function render(t, element) {
  const root = createRoot($("#root"));
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(element));
}

test("Вход: при смене сессии старый ответ не инициирует второй переход в кабинет", async (t) => {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const { PathnameContext } = load("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { AuthService, AUTH_CHANGE_EVENT } = load("@/services/auth.service");
  const AuthSync = load("@/components/auth/AuthSync").default;
  const pending = Promise.withResolvers();
  const reads = t.mock.method(AuthService, "getServerSession", () => pending.promise);
  const redirects = [];
  await render(t, h(AppRouterContext.Provider, { value: { replace: (path) => redirects.push(path) } },
    h(PathnameContext.Provider, { value: "/login" }, h(AuthSync))));
  await act(async () => {
    window.dispatchEvent(new window.Event(AUTH_CHANGE_EVENT));
    pending.resolve({ role: "medic", login: "test", id: 1 });
  });
  assert.equal(reads.mock.callCount(), 1);
  assert.deepEqual(redirects, []);
});

test("Профиль: touch-потеря фокуса без нового элемента не скрывает кнопку выхода до click", async (t) => {
  const { Topbar } = load("@/app/dashboard/Desk");
  let exits = 0;
  await render(t, h(Topbar, { account: "Тест", logout: () => { exits++; } }));
  const profile = $(".profile");
  profile.open = true;
  await act(async () => $(".profile summary").dispatchEvent(new window.FocusEvent("focusout", {
    bubbles: true, relatedTarget: null,
  })));
  assert.equal(profile.open, true);
  await click(".profile button");
  assert.equal(exits, 1);
});

test("Профиль: переход фокуса наружу и Escape по-прежнему закрывают меню", async (t) => {
  const { Topbar } = load("@/app/dashboard/Desk");
  await render(t, h(Topbar, { account: "Тест", logout: () => undefined }));
  const profile = $(".profile");
  profile.open = true;
  await act(async () => $(".profile summary").dispatchEvent(new window.FocusEvent("focusout", {
    bubbles: true, relatedTarget: $(".appearance button"),
  })));
  assert.equal(profile.open, false);
  profile.open = true;
  await act(async () => profile.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(profile.open, false);
});

test("Выход: ошибка сети видна пользователю, повторное нажатие доступно после завершения запроса", async (t) => {
  const { Topbar } = load("@/app/dashboard/Desk");
  const pending = Promise.withResolvers();
  const logout = t.mock.fn(() => pending.promise);
  await render(t, h(Topbar, { account: "Тест", logout }));
  await click(".profile button");
  assert.equal($(".profile button").disabled, true);
  await click(".profile button");
  assert.equal(logout.mock.callCount(), 1);
  await act(async () => pending.reject(new Error("Проверьте подключение и повторите выход")));
  assert.match($(".profile [role=alert]").textContent, /повторите выход/);
  assert.equal($(".profile button").disabled, false);
});

test("Сессия: временная ошибка не отправляет ко входу, восстановление сети повторяет проверку", async (t) => {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const { PathnameContext } = load("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { AuthService } = load("@/services/auth.service");
  const AuthSync = load("@/components/auth/AuthSync").default;
  const redirects = [];
  let online = false;
  const reads = t.mock.method(AuthService, "getServerSession", async () => {
    if (!online) throw new Error("Временная ошибка сети");
    return null;
  });
  await render(t, h(AppRouterContext.Provider, { value: { replace: (path) => redirects.push(path) } },
    h(PathnameContext.Provider, { value: "/dashboard/driver" }, h(AuthSync))));
  assert.deepEqual(redirects, []);
  online = true;
  await act(async () => window.dispatchEvent(new window.Event("online")));
  assert.equal(reads.mock.callCount(), 2);
  assert.deepEqual(redirects, ["/login"]);
});

test("Сессия: возврат к странице повторяет проверку, скрытая вкладка не запускает запросы", async (t) => {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const { PathnameContext } = load("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { AuthService } = load("@/services/auth.service");
  const AuthSync = load("@/components/auth/AuthSync").default;
  const redirects = [];
  const reads = t.mock.method(AuthService, "getServerSession", async () => ({ id: 1, login: "test", role: "driver" }));
  let hidden = false;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => hidden ? "hidden" : "visible" });
  t.after(() => { delete document.visibilityState; });
  await render(t, h(AppRouterContext.Provider, { value: { replace: (path) => redirects.push(path) } },
    h(PathnameContext.Provider, { value: "/dashboard/driver" }, h(AuthSync))));
  for (const event of ["focus", "pageshow", "online"]) {
    await act(async () => window.dispatchEvent(new window.Event(event)));
  }
  await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
  assert.equal(reads.mock.callCount(), 5);
  hidden = true;
  await act(async () => {
    document.dispatchEvent(new window.Event("visibilitychange"));
    window.dispatchEvent(new window.Event("focus"));
  });
  assert.equal(reads.mock.callCount(), 5);
  hidden = false;
  await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
  assert.equal(reads.mock.callCount(), 6);
  assert.deepEqual(redirects, []);
});

test("Сессия: одновременные события не дублируют проверку, ответ после размонтирования игнорируется", async (t) => {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const { PathnameContext } = load("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { AuthService } = load("@/services/auth.service");
  const AuthSync = load("@/components/auth/AuthSync").default;
  const pending = Promise.withResolvers();
  const reads = t.mock.method(AuthService, "getServerSession", () => pending.promise);
  const redirects = [];
  const root = createRoot($("#root"));
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(h(AppRouterContext.Provider, { value: { replace: (path) => redirects.push(path) } },
    h(PathnameContext.Provider, { value: "/dashboard/driver" }, h(AuthSync)))));
  await act(async () => {
    window.dispatchEvent(new window.Event("focus"));
    window.dispatchEvent(new window.Event("online"));
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  assert.equal(reads.mock.callCount(), 1);
  await act(async () => root.render(null));
  await act(async () => {
    pending.resolve(null);
    window.dispatchEvent(new window.Event("pageshow"));
  });
  assert.equal(reads.mock.callCount(), 1);
  assert.deepEqual(redirects, []);
});

test("Недоступный пункт: сотрудник видит ошибку и выходит без повторных переходов на форму входа", async (t) => {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const Page = load("@/app/dashboard/employee/page").default;
  const { AuthService } = load("@/services/auth.service");
  const actions = [];
  t.mock.method(AuthService, "logout", async () => { actions.push("logout"); });
  t.mock.method(globalThis, "fetch", async (url) => {
    actions.push(url);
    return Response.json({ error: "Пункт осмотра недоступен" }, { status: 403 });
  });
  await render(t, h(AppRouterContext.Provider, { value: { replace: (path) => actions.push(path) } }, h(Page)));
  assert.match($("[role=alert]").textContent, /Пункт осмотра недоступен/);
  assert.deepEqual(actions, ["/api/employee/profile"]);
  await pressButton("Выйти");
  assert.deepEqual(actions, ["/api/employee/profile", "logout", "/login"]);
});

const Result = load("@/app/dashboard/admin/components/ui/InspectionResultModal").default;
const inspection = {
  docId: "21", version: 1, inspectionScope: "medical", driver: "Тест", car: { number: "А" },
  medicStatus: "Ожидание", mechanicStatus: "Не требуется",
};
const key = (value) => act(async () => {
  $("#alcohol").dispatchEvent(new window.KeyboardEvent("keydown", { key: value, bubbles: true }));
});
const button = (value) => click(`.touch-keys button[aria-label="${value}"]`);
const submit = () => click(".modal-foot button:last-child");

for (const [method, press, employeeRole] of [["клавиатура", key, "medic"], ["экранные кнопки", button, undefined]]) {
  test(`Медосмотр: обязательный ввод и точность показаний (${method})`, async (t) => {
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
      sent.push({ url, ...JSON.parse(options.body) });
      return Response.json({ data: { overall_status: "Не допущен" } });
    });
    await render(t, h(Result, { inspection, employeeRole, isOpen: true, mode: "complete", onSaved() {} }));
    assert.deepEqual([$("#sys").value, $("#dia").value, $("#alcohol").value, $("input:checked")], ["", "", "", null]);
    await submit();
    assert.match($("[role=alert]").textContent, /давления/);
    await fill("#sys", "120");
    await fill("#dia", "80");
    await submit();
    assert.match($("[role=alert]").textContent, /алкотестера/);
    for (const digit of "005") await press(digit);
    assert.equal($("#alcohol").value, "0,05");
    await submit();
    assert.match($("[role=alert]").textContent, /опьянение/);
    await click("input[type=radio]");
    assert.match(document.body.textContent, /Статус медика: Не допущен/);
    assert.equal(sent.length, 0);
    await submit();
    assert.deepEqual(sent[0].medical, { systolic: 120, diastolic: 80, alcohol: 0.05, drug: false });
    assert.equal(sent[0].url, employeeRole ? "/api/employee/inspections/complete" : "/api/admin/inspections/actions");
    await press("9");
    await submit();
    assert.equal(sent.length, 1, "Extra digits must not silently truncate a reading");
    await key("Backspace");
    assert.equal($("#alcohol").value, "0,05");
    await button("Очистить");
    for (const digit of "123") await press(digit);
    assert.equal($("#alcohol").value, "1,23");
    await submit();
    assert.equal(sent[1].medical.alcohol, 1.23);
    await key("Delete");
    await press("0");
    assert.match(document.body.textContent, /Статус медика: Допущен/);
    await submit();
    assert.equal(sent[2].medical.alcohol, 0);
  });
}

test("Исправление: сохранённый ноль не отнимает первую цифру нового показания", async (t) => {
  const saved = { ...inspection, dateISO: "2020-01-01T07:00:00Z", medicStatus: "Допущен", alcohol: 0, drugIntoxication: false,
    bloodPressureSystolic: 122, bloodPressureDiastolic: 75 };
  await render(t, h(Result, { inspection: saved, isOpen: true, mode: "correct" }));
  assert.equal($("#alcohol").value, "0,00");
  assert.equal($("#sys").value, "122");
  assert.ok($("input:checked"));
  assert.equal($(".modal-foot button:last-child").disabled, false);
  for (const digit of "005") await key(digit);
  assert.equal($("#alcohol").value, "0,05");
});

const requestStart = "2026-12-29T02:00:00Z";
const expiry = Date.parse("2026-12-29T14:00:00Z");
const called = {
  id: 31, requested_at: requestStart, created_at: requestStart, overall_status: "Явиться", inspection_scope: "both",
  medical_date: "2026-12-29T12:20:00Z", medical_status: "Допущен", medical_examiner_name: "Иванов",
  mechanic_status: "Явиться", summon: true, summon_acknowledged: false,
  inspection_points: { name: "Пункт", address: "Адрес вызова" },
};

test("Поворот планшета: карточка не открывается поверх ввода, после закрытия формы восстанавливается", async (t) => {
  const { CheckCard } = load("@/app/dashboard/admin/components/ui/CheckCard");
  const { formatInspectionItem } = load("@/lib/inspection-format");
  const item = formatInspectionItem(called);
  const media = new window.EventTarget();
  media.matches = false;
  globalThis.matchMedia = () => media;
  t.after(() => { delete globalThis.matchMedia; });
  const history = t.mock.method(globalThis, "fetch", async () => Response.json({ events: [] }));
  const root = createRoot($("#root"));
  t.after(() => act(async () => root.unmount()));
  const show = (suspended) => act(async () => root.render(h("div", null,
    h(CheckCard, { item, suspended, close() {} }),
    suspended && h(Result, { inspection: item, isOpen: true, mode: "complete" }))));
  await show(false);
  assert.ok($(".inspection").open);
  await show(true);
  media.matches = true;
  media.dispatchEvent(new window.Event("change"));
  assert.deepEqual([...document.querySelectorAll("dialog[open]")].map((el) => el.className), ["modal"]);
  await show(false);
  assert.ok($(".inspection").open);
  assert.equal(history.mock.callCount(), 1);
});

test("Месячный список: один таймер для совпадающих сроков и следующий срок после возврата во вкладку", async (t) => {
  const { useCurrentChecks } = load("@/app/dashboard/InspectionWait");
  const later = (ms) => ({ ...called, requested_at: new Date(Date.parse(requestStart) + ms).toISOString() });
  const checks = [later(3800), called, later(0), later(1500), { ...called, overall_status: "Аннулирован" }];
  const timers = [];
  t.mock.timers.enable({ apis: ["Date"], now: expiry - 2345 });
  t.mock.method(window, "setTimeout", (run, delay) => timers.push({ run, delay }));
  function List() {
    const items = useCurrentChecks(checks);
    return h("output", null, items.map((item) => item.overall_status).join("/"));
  }
  await render(t, h(List));
  assert.deepEqual(timers.map((item) => item.delay), [2345]);
  await act(async () => { t.mock.timers.setTime(expiry); timers.shift().run(); });
  assert.equal($("output").textContent, "Явиться/Просрочен/Просрочен/Явиться/Аннулирован");
  assert.deepEqual(timers.map((item) => item.delay), [1500]);
  Object.defineProperty(document, "hidden", { value: true, configurable: true });
  t.after(() => { delete document.hidden; });
  await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
  timers.length = 0;
  t.mock.timers.setTime(expiry + 2000);
  delete document.hidden;
  await act(async () => window.dispatchEvent(new window.Event("pageshow")));
  assert.equal($("output").textContent, "Явиться/Просрочен/Просрочен/Просрочен/Аннулирован");
  assert.deepEqual(timers.map((item) => item.delay), [1800]);
  await act(async () => { t.mock.timers.tick(1800); timers.shift().run(); });
  assert.equal($("output").textContent, "Просрочен/Просрочен/Просрочен/Просрочен/Аннулирован");
  assert.equal(timers.length, 0);
  assert.equal(called.overall_status, "Явиться");
});

for (const role of [undefined, "mechanic"]) {
  test(`Срок заявки: строка, карточка и открытая форма (${role ?? "администратор"})`, async (t) => {
    const { formatInspectionItem } = load("@/lib/inspection-format");
    const { CheckRow } = load("@/app/dashboard/admin/components/ui/CheckRow");
    const { CheckCard } = load("@/app/dashboard/admin/components/ui/CheckCard");
    const item = formatInspectionItem({ ...called, inspection_point_id: 12 });
    const requests = [];
    const timers = [];
    const timeout = window.setTimeout.bind(window);
    t.mock.timers.enable({ apis: ["Date"], now: expiry - 2345 });
    t.mock.method(window, "setTimeout", (cb, ms) => ms === 2345 ? timers.push(cb) : timeout(cb, ms));
    globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    t.after(() => { delete globalThis.matchMedia; });
    t.mock.method(globalThis, "fetch", async (url) => {
      requests.push(url);
      return Response.json({ events: [] });
    });
    await render(t, h("div", null,
      h(CheckRow, { item }),
      h(CheckCard, { item, onComplete() {}, employeeRole: role, employeePointId: 12 }),
      h(Result, { inspection: item, employeeRole: role, isOpen: true, mode: "complete" })));
    assert.match($(".entry").textContent, /Ожидание: 11 ч 59 мин.*Явиться/);
    assert.match($(".inspection").textContent, role ? /Провести техосмотр/ : /Оформить результат/);
    assert.equal($(".modal-foot button:last-child").disabled, false);
    assert.deepEqual(requests, [`/api/${role ? "employee" : "admin"}/inspections/history?id=31`]);
    t.mock.timers.setTime(expiry);
    if (role) {
      await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
    } else {
      // A click can arrive before the browser processes the timer.
      await submit();
      assert.equal(requests.length, 1);
      await act(async () => { for (const cb of timers) cb(); });
    }
    assert.match($(".entry").textContent, /Просрочен/);
    assert.doesNotMatch($(".inspection").textContent, /Оформить результат|Провести техосмотр|Вызвать на пункт|Явиться/);
    assert.match($(".inspection").textContent, /Просрочен.*МедосмотрДопущен.*Иванов.*ТехосмотрПросрочен/);
    if (!role) assert.match($(".inspection").textContent, /Повторный осмотр/);
    assert.match($(".modal-foot [role=alert]").textContent, /Срок действия заявки истёк/);
    assert.ok($(".modal-foot button:last-child").disabled);
    assert.ok($(".exam-stages").hasAttribute("inert"));
    await submit();
    assert.equal(requests.length, 1);
  });
}

function driverPage(t, getChecks, profile = {}) {
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const Page = load("@/app/dashboard/driver/page").default;
  const { AuthService } = load("@/services/auth.service");
  const { DriverDashboardService: service } = load("@/services/driver-dashboard.service");
  const { supabase } = load("@/lib/supabase");
  const session = { role: "driver", id: 42, login: "101.1" };
  const calls = [];
  const handlers = {};
  t.mock.timers.enable({ apis: ["Date"], now: expiry - 5000 });
  t.mock.method(AuthService, "getServerSession", async () => session);
  t.mock.method(service, "getChecks", getChecks);
  t.mock.method(supabase, "channel", () => ({
    on(_, options, cb) { handlers[options.table] = { ...options, cb }; return this; },
    subscribe(cb) { handlers.connection = cb; cb("SUBSCRIBED"); return this; },
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "/api/driver/inspections/actions") {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.action === "acknowledge") return Response.json({ ok: true });
      return Response.json({ ok: true, inspection: {
        id: 32, requested_at: new Date().toISOString(), created_at: new Date().toISOString(), inspection_scope: "medical",
        overall_status: "Ожидание", medical_status: "Ожидание", mechanic_status: "Не требуется",
      } });
    }
    const { pathname, searchParams } = new URL(url, "https://example.invalid");
    assert.equal(pathname, "/rest/v1/drivers");
    assert.equal(searchParams.get("user_id"), "eq.42");
    calls.push("profile");
    return Response.json([{ id: 5, name: "Водитель", driver_id: session.login, inspection_scope: "both", customers: { name: "Перевозчик" }, ...profile }]);
  });
  return { handlers, calls, mount: () => render(t, h(AppRouterContext.Provider, { value: {} }, h(Page))) };
}

const pressButton = (text) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text).click());

test("Водитель: подтверждение сохраняется при смене даты и запоздалом обновлении, повторная заявка видна без Realtime", async (t) => {
  const reads = [];
  const { handlers, calls, mount } = driverPage(t, async (driverId, signal) => {
    const request = Promise.withResolvers();
    reads.push({ ...request, driverId, signal });
    return request.promise;
  });
  await mount();
  assert.match(document.body.textContent, /Загрузка осмотров/);
  assert.doesNotMatch(document.body.textContent, /Получить подтверждение/);
  assert.equal(handlers.inspections.filter, "driver_id=eq.5");
  assert.equal(reads[0].driverId, 5);
  await act(async () => reads[0].resolve([called]));
  assert.match(document.body.textContent, /Вас вызывают.*Адрес вызова/);
  assert.match(document.body.textContent, /15:20 · Иванов/);
  handlers.inspections.cb();
  await pressButton("Понятно");
  assert.deepEqual(calls, ["profile", { action: "acknowledge", driverDbId: 5, inspectionId: 31 }]);
  assert.ok(reads[1].signal.aborted);
  await act(async () => reads[1].resolve([called]));
  await pressButton("28");
  await pressButton("29");
  assert.doesNotMatch(document.body.textContent, /Вас вызывают|Понятно|Получить подтверждение/);
  assert.match(document.body.textContent, /Адрес вызова/);
  await act(async () => {
    t.mock.timers.setTime(expiry);
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  assert.match(document.body.textContent, /Получить подтверждение.*Просрочен/);
  assert.doesNotMatch(document.body.textContent, /Адрес вызова|Вас вызывают/);
  await pressButton("Получить подтверждение");
  assert.deepEqual(calls.at(-1), { action: "create", driverDbId: 5 });
  assert.match(document.body.textContent, /Заявка действует 12 часов.*Ожидание: 0 мин/);
  assert.doesNotMatch(document.body.textContent, /Получить подтверждение/);
  assert.equal(document.body.textContent.match(/Тех\. контроль/g)?.length, 1, "No mechanic stage on the new medical request");
  await act(async () => { for (const r of reads.filter((r) => r.signal.aborted)) r.resolve([]); });
  assert.match(document.body.textContent, /Заявка действует 12 часов/);
});

test("Водитель: ошибка загрузки не считается пустой историей, просроченный вызов не появляется снова", async (t) => {
  let failed = true;
  t.mock.method(console, "error", () => {});
  const { handlers, mount } = driverPage(t, async () => {
    if (failed) throw new Error("Проверка повторной загрузки");
    return [{ ...called, requested_at: "2026-12-29T01:59:55Z" }];
  });
  await mount();
  assert.match($("[role=alert]").textContent, /Не удалось загрузить осмотры/);
  assert.doesNotMatch(document.body.textContent, /Получить подтверждение/);
  failed = false;
  await pressButton("Повторить");
  await act(async () => { handlers.inspections.cb(); });
  assert.match(document.body.textContent, /Получить подтверждение.*Просрочен/);
  assert.doesNotMatch(document.body.textContent, /Вас вызывают|Понятно|Адрес вызова/);
});

test("Водитель: документ действует до минской полуночи, после возврата во вкладку заявка недоступна", async (t) => {
  let loads = 0;
  const { handlers, mount } = driverPage(t, async () => { loads++; return []; }, { insurance_expiry: "2026-12-29" });
  const intervals = t.mock.method(window, "setInterval", () => 1234);
  const clear = t.mock.method(window, "clearInterval");
  t.mock.timers.setTime(Date.parse("2026-12-29T20:59:59Z"));
  await mount();
  assert.match(document.body.textContent, /Страховка — 29\.12\.2026 \(истекает сегодня\)/);
  assert.match(document.body.textContent, /Получить подтверждение/);
  assert.equal(intervals.mock.callCount(), 0);
  await act(async () => {
    handlers.connection("CHANNEL_ERROR");
    handlers.connection("TIMED_OUT");
  });
  assert.equal(intervals.mock.callCount(), 1);
  const [tick, ms] = intervals.mock.calls[0].arguments;
  assert.equal(ms, 30_000);
  Object.defineProperty(document, "hidden", { value: true, configurable: true });
  t.after(() => { delete document.hidden; });
  tick();
  assert.equal(loads, 2);
  delete document.hidden;
  await act(async () => {
    t.mock.timers.tick(1000);
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  assert.match(document.body.textContent, /Срок действия истёк.*Запрос недоступен/);
  assert.doesNotMatch(document.body.textContent, /Получить подтверждение/);
  assert.equal(loads, 3);
  await act(async () => handlers.connection("SUBSCRIBED"));
  assert.equal(clear.mock.calls.at(-1).arguments[0], 1234);
});

test("Пополнение: дробные копейки не отправляются, запятая поддерживается", async (t) => {
  const TopUp = load("@/app/dashboard/admin/components/ui/CustomerBalanceTopUpModal").default;
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ balance: 8.1 });
  });
  let balance;
  await render(t, h(TopUp, { customer: { id: 1, name: "Фирма", balance: 8 }, isOpen: true,
    onClose() {}, onSuccess(value) { balance = value; } }));
  for (const invalid of ["0,001", "0", "-1", "1.009", "1e2"]) {
    await fill("#credit-form input", invalid);
    await submit();
    assert.match($("[role=alert]").textContent, /копейки/);
    assert.equal($(".credit-after"), null);
  }
  assert.equal(sent.length, 0);
  await fill("#credit-form input", "0,10");
  assert.match($(".credit-after").textContent, /8\.10 BYN/);
  await submit();
  assert.equal(sent[0].amount, 0.1);
  assert.equal(balance, 8.1);
});

test("История: возврат показан с плюсом и не считается пополнением", async (t) => {
  const History = load("@/app/dashboard/admin/components/ui/CustomerBalanceHistoryModal").default;
  const items = [1.23, -1.23].map((amount, i) => ({ id: 2 - i, billed_component: "medical", amount,
    inspection_id: 11, created_at: "2026-12-31T21:00:00Z", reverses_transaction_id: i ? null : 1 }));
  t.mock.method(globalThis, "fetch", async (url) => Response.json(url.includes("inspection-charges") ? items : []));
  await render(t, h(History, { customer: { id: 1, name: "Фирма" }, isOpen: true, onClose() {} }));
  assert.match($(".counts").textContent, /Изменение баланса 0\.00 BYN/);
  assert.match($(".ledger").textContent, /Возврат за медосмотр.*01\.01\.2027, 00:00.*\+1\.23 BYN/);
  assert.match($(".ledger").textContent, /Операция №2.*Возврат списания №1/);
  assert.match($(".ledger + .ledger").textContent, /Списание за медосмотр.*−1\.23 BYN/);
  await click("#customer-history-deposits-tab");
  assert.match($(".counts").textContent, /Пополнений 0/);
});

const DriverEditModal = load("@/app/dashboard/admin/components/ui/DriverEditModal").default;
const fleets = [{ id: 1, name: "Фирма А", number: "101" }, { id: 2, name: "Фирма Б", number: "202" },
  { id: 3, name: "Фирма В", number: "303" }];
const driver = { id: 19, name: "Водитель", car_brand: "Авто", customer_id: 1, driver_id: "101.1",
  user: { login: "101.1" }, customer: fleets[0] };
const chooseFleet = async (query) => {
  await fill("#driver-field-1", query);
  await click(".customer-picker button");
};

test("Перевод через поиск: запоздавший ответ не меняет выбранную фирму и логин", async (t) => {
  const saved = [];
  const earlier = Promise.withResolvers();
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    return url.includes("customerId=2") ? earlier.promise : Response.json({ number: "303.2" });
  });
  await render(t, h(DriverEditModal, { driver, customers: fleets, isOpen: true, onClose() {}, onSave: async (data) => { saved.push(data); } }));
  await chooseFleet("202");
  assert.equal($("button[form=driver-form]").disabled, true);
  await chooseFleet("303");
  await act(async () => earlier.resolve(Response.json({ number: "202.5" })));
  assert.deepEqual(requests, ["/api/admin/drivers/next-number?customerId=2&driverId=19", "/api/admin/drivers/next-number?customerId=3&driverId=19"]);
  assert.equal($("#driver-field-1").value, "Фирма В");
  assert.ok($("#driver-field-4").required);
  await fill("#driver-field-4", "  ");
  await submit();
  assert.equal(saved.length, 0);
  assert.match($("[role=alert]").textContent, /марку автомобиля/);
  await fill("#driver-field-4", "  Авто  ");
  await submit();
  const { customer_id, driver_id, login, car_brand } = saved[0];
  assert.deepEqual([customer_id, driver_id, login, car_brand], ["3", "303.2", "303.2", "Авто"]);
  await chooseFleet("101");
  await submit();
  assert.equal(saved[1].login, "101.1");
  assert.equal(requests.length, 2);
});

test("При исправлении пустого табельного номера используется фирма из карточки", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ number: "202.1" }));
  let saved;
  await render(t, h(DriverEditModal, { driver: { ...driver, driver_id: null, customer_id: 2, customer: fleets[1] },
    customers: fleets, isOpen: true, onClose() {}, onSave: async (data) => { saved = data; } }));
  await submit();
  assert.deepEqual([saved.login, saved.driver_id], ["202.1", "202.1"]);
});

test("История водителя скрывает старую выборку до ввода корректного периода", async (t) => {
  const History = load("@/app/dashboard/admin/components/ui/DriverHistoryModal").default;
  const periods = [];
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2028-02-28T21:10:00Z") });
  t.mock.method(globalThis, "fetch", async (url) => {
    periods.push(new URL(url).searchParams.getAll("requested_at"));
    return Response.json([{ ...called, requested_at: "2028-02-28T21:05:00Z", overall_status: "Допущен" }]);
  });
  await render(t, h(History, { isOpen: true, driver, onClose() {} }));
  assert.match($(".log-line").textContent, /29\.02\.2028, 00:05.*Иванов/);
  await fill(".history-filter input", "30.02.2028");
  assert.match($("[role=alert]").textContent, /корректные даты/);
  assert.equal($(".log-line"), null);
  await fill(".history-filter label:nth-of-type(2) input", "01.03.2028");
  await fill(".history-filter input", "02.03");
  assert.equal($(".log-line"), null);
  assert.equal(periods.length, 1);
  await fill(".history-filter input", "29.02.2028");
  assert.deepEqual(periods.at(-1), ["gte.2028-02-28T21:00:00.000Z", "lt.2028-03-01T21:00:00.000Z"]);
  assert.ok($(".log-line"));
});

test("Документы: неполную дату и 29 февраля обычного года нельзя сохранить, пустое поле можно", async (t) => {
  const saved = [];
  await render(t, h(DriverEditModal, { driver: { ...driver, medical_expiry: "2027-12-31" }, customers: fleets,
    isOpen: true, onClose() {}, onSave: async (data) => { saved.push(data); } }));
  assert.equal($("#driver-medical_expiry").value, "31.12.2027");
  for (const field of ["medical_expiry", "license_expiry", "tech_inspection_expiry", "insurance_expiry"]) {
    for (const value of ["12.02", "29.02.2027", "31.04.2028"]) {
      await fill(`#driver-${field}`, value);
      await submit();
      assert.match($("[role=alert]").textContent, /Введите корректную дату/);
      assert.equal(saved.length, 0);
    }
    await fill(`#driver-${field}`, "");
  }
  await fill("#driver-insurance_expiry", "29022028");
  await submit();
  assert.equal(saved[0].insurance_expiry, "2028-02-29");
  assert.equal(saved[0].medical_expiry, null);
});

test("Журнал: уведомления объединяются, резервная загрузка останавливается при восстановлении соединения", async (t) => {
  const Page = load("@/app/dashboard/admin/components/ChecksTab").default;
  const { supabase } = load("@/lib/supabase");
  let change, status;
  const timeout = window.setTimeout.bind(window);
  const timers = [];
  t.mock.method(window, "setTimeout", (cb, ms) => [200, 250].includes(ms) ? timers.push(cb) : timeout(cb, ms));
  const setInterval = t.mock.method(window, "setInterval", () => 7431);
  const clear = t.mock.method(window, "clearInterval");
  t.mock.method(supabase, "channel", () => ({
    on(_, filter, cb) { assert.equal(filter.table, "inspections"); change = cb; return this; },
    subscribe(cb) { status = cb; return this; },
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ inspections: [], totalCount: 0, counts: {} }));
  await render(t, h(Page));
  assert.equal(request.mock.callCount(), 0);
  await act(async () => timers.shift()());
  assert.equal(request.mock.callCount(), 1);
  await act(async () => status("SUBSCRIBED"));
  change(); change(); change();
  assert.equal(timers.length, 1);
  await act(async () => timers.shift()());
  assert.equal(request.mock.callCount(), 3);
  await act(async () => { status("CHANNEL_ERROR"); status("TIMED_OUT"); });
  assert.equal(request.mock.callCount(), 4);
  assert.equal(setInterval.mock.callCount(), 1);
  const [tick, delay] = setInterval.mock.calls[0].arguments;
  assert.equal(delay, 30_000);
  Object.defineProperty(document, "hidden", { value: true, configurable: true });
  t.after(() => { delete document.hidden; });
  await act(async () => { tick(); change(); timers.shift()(); });
  assert.equal(request.mock.callCount(), 4);
  delete document.hidden;
  await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
  assert.equal(request.mock.callCount(), 5);
  await act(async () => status("SUBSCRIBED"));
  assert.equal(clear.mock.calls.at(-1).arguments[0], 7431);
  assert.equal(request.mock.callCount(), 6);
});

for (const [role, component] of [["admin", "admin/components/ChecksTab"], ["employee", "employee/components/EmployeeChecksTab"]]) {
  test(`Журнал ${role}: срок на другой странице обновляет счётчики и пустой фильтр, скрытая вкладка ждёт возврата`, async (t) => {
    const Page = load(`@/app/dashboard/${component}`).default;
    const { supabase } = load("@/lib/supabase");
    const { formatInspectionItem } = load("@/lib/inspection-format");
    const timers = [];
    const timeout = window.setTimeout.bind(window);
    const calls = [];
    t.mock.timers.enable({ apis: ["Date"], now: expiry - 1234 });
    t.mock.method(window, "setTimeout", (cb, ms) => [1234, 4500].includes(ms) ? timers.push(cb) : timeout(cb, ms));
    t.mock.method(supabase, "channel", () => ({ on() { return this; }, subscribe(cb) { cb("SUBSCRIBED"); return this; } }));
    t.mock.method(supabase, "removeChannel", async () => "ok");
    t.mock.method(globalThis, "fetch", async (url) => {
      const status = new URL(url, "https://example.invalid").searchParams.get("status");
      calls.push(status);
      const count = Date.now() < expiry ? 0 : Date.now() < expiry + 4500 ? 1 : 2;
      const rows = Array.from({ length: count }, (_, id) => formatInspectionItem({ id: id + 1, overall_status: "Просрочен" }));
      return Response.json({ inspections: rows, totalCount: status === "Все" ? 32 : count,
        counts: { Все: 32, Явиться: 2 - count, Просрочен: count }, refreshAfterMs: [1234, 4500, null][count] });
    });
    await render(t, h(Page, { role: "medic", pointId: 11 }));
    const expires = () => $('.metrics [data-value="Просрочен"]').closest("button");
    await act(async () => expires().click());
    assert.equal(expires().textContent.trim(), "Просрочены 0");
    assert.equal(timers.length, 2);
    await act(async () => { t.mock.timers.tick(1234); timers.splice(0).forEach((cb) => cb()); });
    assert.equal(expires().textContent.trim(), "Просрочены 1");
    assert.equal($(".entry .result").textContent, "Просрочен");
    assert.deepEqual(calls, ["Все", "Просрочен", "Просрочен"]);
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    t.after(() => { delete document.hidden; });
    await act(async () => { t.mock.timers.tick(4500); timers.pop()(); });
    assert.equal(calls.length, 3);
    delete document.hidden;
    await act(async () => {
      document.dispatchEvent(new window.Event("visibilitychange"));
      window.dispatchEvent(new window.Event("pageshow"));
    });
    assert.deepEqual(calls, ["Все", "Просрочен", "Просрочен", "Просрочен"]);
    assert.equal(expires().textContent.trim(), "Просрочены 2");
    assert.equal(document.querySelectorAll("button.entry").length, 2);
    assert.equal($('.metrics [data-value="Явиться"]').closest("button").textContent.trim(), "Явиться 0");
  });

  test(`Журнал ${role}: «Просрочены» показывает счётчик и выбирает первую страницу с этим статусом`, async (t) => {
    const Page = load(`@/app/dashboard/${component}`).default;
    const { supabase } = load("@/lib/supabase");
    const { formatInspectionItem } = load("@/lib/inspection-format");
    const calls = [];
    t.mock.method(window, "scrollTo", () => {});
    t.mock.method(supabase, "channel", () => ({ on() { return this; }, subscribe(cb) { cb("SUBSCRIBED"); return this; } }));
    t.mock.method(supabase, "removeChannel", async () => "ok");
    t.mock.method(globalThis, "fetch", async (url) => {
      const { pathname, searchParams } = new URL(url, "https://example.invalid");
      assert.equal(pathname, `/api/${role}/inspections`);
      const status = searchParams.get("status");
      calls.push([status, searchParams.get("page")]);
      const expired = status === "Просрочен";
      return Response.json({ inspections: [formatInspectionItem({ id: 15, overall_status: expired ? status : "Допущен" })],
        totalCount: expired ? 2 : 31, counts: { Все: 31, Просрочен: 2, Допущен: 29 } });
    });
    await render(t, h(Page, { role: "mechanic", pointId: 11 }));
    const expired = $('.metrics [data-value="Просрочен"]').closest("button");
    assert.equal(expired.textContent.trim(), "Просрочены 2");
    await click('[aria-label="Вперёд"]');
    await act(async () => expired.click());
    assert.equal(expired.getAttribute("aria-pressed"), "true");
    assert.equal($(".entry .result").textContent, "Просрочен");
    await click(".metrics button:first-child");
    assert.equal($(".entry .result").textContent, "Допущен");
    assert.deepEqual(calls, [["Все", "1"], ["Все", "2"], ["Просрочен", "1"], ["Все", "1"]]);
  });

  test(`Журнал ${role}: в полночь по Минску обновляются быстрые периоды и страница, ручные даты сохраняются`, async (t) => {
    const Page = load(`@/app/dashboard/${component}`).default;
    const { supabase } = load("@/lib/supabase");
    const { formatInspectionItem } = load("@/lib/inspection-format");
    const calls = [];
    const beforeMidnight = Date.parse("2026-12-31T20:59:59Z");
    t.mock.timers.enable({ apis: ["Date"], now: beforeMidnight });
    let midnight;
    const timeout = window.setTimeout.bind(window);
    t.mock.method(window, "setTimeout", (cb, ms) => {
      if (ms === 1000) { midnight = cb; return 0; }
      return timeout(cb, ms);
    });
    t.mock.method(window, "scrollTo", () => {});
    t.mock.method(supabase, "channel", () => ({ on() { return this; }, subscribe(cb) { cb("SUBSCRIBED"); return this; } }));
    t.mock.method(supabase, "removeChannel", async () => "ok");
    t.mock.method(globalThis, "fetch", async (url) => {
      const { pathname, searchParams } = new URL(url, "https://example.invalid");
      assert.equal(pathname, `/api/${role}/inspections`);
      calls.push([searchParams.get("start"), searchParams.get("end"), searchParams.get("page")]);
      return Response.json({ inspections: [formatInspectionItem({ id: 12, overall_status: "Допущен" })],
        totalCount: 31, counts: { Все: 31 } });
    });
    const quick = (label) => act(async () => Array.from(document.querySelectorAll(".period button"))
      .find((el) => el.textContent === label).click());
    const resume = (iso) => act(async () => {
      t.mock.timers.setTime(Date.parse(iso));
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    await render(t, h(Page, { role: "medic", pointId: 11 }));
    await quick("Сегодня");
    await click('[aria-label="Вперёд"]');
    assert.deepEqual(calls.at(-1), ["2026-12-31", "2026-12-31", "2"]);
    await act(async () => { t.mock.timers.tick(1000); midnight(); });
    assert.deepEqual(calls.at(-1), ["2027-01-01", "2027-01-01", "1"]);
    assert.equal(calls.length, 4);
    await quick("Неделя");
    assert.deepEqual(calls.at(-1), ["2026-12-28", "2027-01-03", "1"]);
    await resume("2027-01-03T21:00:00Z");
    assert.deepEqual(calls.at(-1), ["2027-01-04", "2027-01-10", "1"]);
    await quick("Месяц");
    assert.deepEqual(calls.at(-1), ["2027-01-01", "2027-01-31", "1"]);
    await resume("2028-01-31T21:00:00Z");
    assert.deepEqual(calls.at(-1), ["2028-02-01", "2028-02-29", "1"]);
    await click(".mobile-period");
    await fill(".date-range input", "2028-02-04");
    await submit();
    assert.deepEqual(calls.at(-1), ["2028-02-04", "2028-02-29", "1"]);
    const count = calls.length;
    await resume("2028-03-01T21:00:00Z");
    assert.equal(calls.length, count);
    assert.match($(".mobile-period").textContent, /04\.02\.2028.*29\.02\.2028/);
  });
}

test("Кабинет заказчика: месяцы, состав этапов, возвраты и обновления только по своей фирме", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T04:00:00Z") });
  const { AppRouterContext } = load("next/dist/shared/lib/app-router-context.shared-runtime");
  const Page = load("@/app/dashboard/customer/page").default;
  const { AuthService } = load("@/services/auth.service");
  const { CustomerDashboardService: service } = load("@/services/customer-dashboard.service");
  const { supabase } = load("@/lib/supabase");
  const { minskDay, minskPeriod } = load("@/lib/minsk-time");
  const today = minskDay();
  const month = today.slice(0, 7);
  const start = minskPeriod(today, null).startIso;
  const date = today.split("-").reverse().join(".");
  const earlier = Promise.withResolvers();
  const delayedBalance = Promise.withResolvers();
  let balanceReads = 0;
  const handlers = {};
  const requests = [];
  const timers = [];
  const realTimeout = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (cb, ms) => ms === 200 ? timers.push(cb) : realTimeout(cb, ms));
  const intervals = t.mock.method(window, "setInterval", () => 12345);
  const clear = t.mock.method(window, "clearInterval");
  t.mock.method(AuthService, "getServerSession", async () => ({ role: "customer", id: 1, login: "tester" }));
  t.mock.method(service, "getCustomer", async () => ({ id: 7, name: "Фирма", balance: 20 }));
  const roster = t.mock.method(service, "getDrivers", async () => [{ id: 33, name: "Тестовый водитель" }]);
  t.mock.method(supabase, "channel", () => ({
    on(_, options, cb) { handlers[options.table] = { ...options, cb }; return this; },
    subscribe(cb) { handlers.connection = cb; cb("SUBSCRIBED"); return this; },
  }));
  t.mock.method(supabase, "removeChannel", async () => "ok");
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    const { pathname, searchParams } = new URL(url, "https://example.invalid");
    if (pathname === "/rest/v1/customers") {
      assert.equal(searchParams.get("id"), "eq.7");
      assert.equal(searchParams.get("select"), "balance");
      if (++balanceReads === 2) return delayedBalance.promise;
      return Response.json([{ balance: balanceReads === 1 ? 20 : 25 }]);
    }
    const period = searchParams.get("month");
    requests.push({ pathname, period, signal });
    if (period !== month) return earlier.promise.then(() => Response.json([]));
    if (pathname === "/api/inspection-charges") return Response.json([2.35, -2.35].map((amount, i) => ({
      id: 99 - i, billed_component: "mechanic", amount, created_at: start, description: null,
      driver_name: "Тестовый водитель", reverses_transaction_id: i ? null : 98,
    })));
    const common = { driver_record_id: 33, driver_name: "Тестовый водитель", requested_at: start };
    return Response.json([
      { ...common, id: 1, inspection_scope: "medical", overall_status: "Допущен", medical_status: "Допущен", mechanic_status: "Не требуется" },
      { ...common, id: 2, inspection_scope: "mechanic", overall_status: "Явиться", medical_status: "Не требуется", mechanic_status: "Явиться" },
      { ...common, id: 3, inspection_scope: "both", overall_status: "Ожидание", medical_status: "Допущен", mechanic_status: "Явиться" },
    ]);
  });
  await render(t, h(AppRouterContext.Provider, { value: {} }, h(Page)));
  assert.deepEqual(requests.map((r) => r.period), [month, month]);
  assert.equal(intervals.mock.callCount(), 0);
  assert.equal(balanceReads, 1);
  assert.match($("main .metrics").textContent, /Баланс 20\.00 BYN/);
  assert.equal(handlers.customer_dashboard_updates.filter, "customer_id=eq.7");
  assert.equal(handlers.customers.filter, "id=eq.7");
  assert.equal(handlers.inspections, undefined);
  assert.match($(".daily").textContent, /Ожидание 2/);
  assert.match($(".roster").textContent, /00:00Медосмотр.*00:00Техосмотр/);
  assert.doesNotMatch($(".roster").textContent, /Мед\. \+ мех\./);
  await click(".roster-line");
  const lines = document.querySelectorAll("dialog .log-line");
  assert.ok(lines[0].textContent.includes(`${date}, 00:00`));
  assert.doesNotMatch(lines[0].textContent, /Механик|Не требуется/);
  assert.doesNotMatch(lines[1].textContent, /Медик|Не требуется/);
  assert.equal(lines[2].querySelectorAll(".log-stages strong").length, 2);
  await click(".modal-x");
  const ledger = $(".customer-operations").textContent;
  assert.match(ledger, /Итого за осмотры: 0\.00 BYN.*Возврат за техосмотр · \+2\.35 BYN.*Возврат списания №98.*Списание за техосмотр · −2\.35 BYN/);
  await click('[aria-label="Меню заказчика"]');
  await click(".account-menu .group");
  assert.equal($("dialog .customer-operations").textContent, ledger);
  await click(".modal-x");
  await click('[aria-label="Предыдущий месяц"]');
  assert.equal(requests.length, 4);
  assert.notEqual(requests[2].period, month);
  assert.equal(requests[3].period, requests[2].period);
  assert.doesNotMatch(document.body.textContent, /Тестовый водитель|2\.35 BYN/);
  assert.equal(document.querySelectorAll('main button[aria-pressed="true"]').length, 1);
  await click('[aria-label="Следующий месяц"]');
  assert.ok(requests[2].signal.aborted && requests[3].signal.aborted);
  await act(async () => earlier.resolve());
  assert.equal($(".customer-operations").textContent, ledger);
  assert.equal(roster.mock.callCount(), 1);
  const alert = (customer_id, inspection_month) => handlers.customer_dashboard_updates.cb({ new: { customer_id, inspection_month } });
  const flush = () => act(async () => { for (const cb of timers.splice(0)) cb(); });
  alert(8, month);
  alert(7, "1999-11");
  await flush();
  assert.equal(requests.length, 6);
  alert(7, month);
  alert(7, month);
  alert(7, month);
  await flush();
  assert.equal(requests.length, 7);
  assert.equal(requests.at(-1).pathname, "/api/customer/inspections");
  assert.equal(roster.mock.callCount(), 1);
  await act(async () => {
    handlers.customers.cb({ new: { id: 7, balance: 21 } });
    handlers.customers.cb({ new: { id: 7, balance: 22 } });
  });
  await flush();
  assert.equal(requests.length, 8);
  assert.equal(requests.at(-1).pathname, "/api/inspection-charges");
  assert.match($("main .metrics").textContent, /Баланс 22\.00 BYN/);
  alert(7, null);
  await flush();
  assert.equal(roster.mock.callCount(), 2);
  assert.equal(requests.length, 9);
  handlers.connection("CHANNEL_ERROR");
  handlers.connection("TIMED_OUT");
  assert.equal(intervals.mock.callCount(), 1);
  const [tick, ms] = intervals.mock.calls[0].arguments;
  assert.equal(ms, 60_000);
  Object.defineProperty(document, "hidden", { value: true, configurable: true });
  t.after(() => { delete document.hidden; });
  await tick();
  alert(7, month);
  await flush();
  assert.equal(balanceReads, 1);
  assert.equal(requests.length, 9);
  delete document.hidden;
  await act(async () => {
    document.dispatchEvent(new window.Event("visibilitychange"));
    handlers.customers.cb({ new: { id: 7, balance: 24 } });
    delayedBalance.resolve(Response.json([{ balance: 21 }]));
  });
  await flush();
  assert.match($("main .metrics").textContent, /Баланс 24\.00 BYN/);
  assert.equal(requests.length, 11);
  await act(async () => handlers.connection("SUBSCRIBED"));
  await flush();
  assert.equal(clear.mock.calls.at(-1).arguments[0], 12345);
  assert.equal(balanceReads, 3);
  assert.equal(requests.length, 13);
  assert.match($("main .metrics").textContent, /Баланс 25\.00 BYN/);
  // The sweep may be delayed. A customer should still see the same expiry as the driver.
  await act(async () => {
    t.mock.timers.setTime(Date.parse(start) + 12 * 60 * 60 * 1000);
    window.dispatchEvent(new window.Event("pageshow"));
  });
  assert.match($(".daily").textContent, /Ожидание 0/);
  assert.equal($(".roster").textContent.match(/Просрочен/g)?.length, 2);
  await click(".roster-line");
  const partial = document.querySelectorAll("dialog .log-line")[2];
  assert.match(partial.textContent, /Просрочен.*МедикДопущен.*МеханикПросрочен/);
  assert.equal(requests.length, 13);
});

const contract = {
  customer: { id: 7, name: "Заказчик", director_name: "Фамилия директора", contact_person: "Контактное лицо",
    contract_date: "2026-01-01", contract_number: "Д-123" },
  organization: { name: "Исполнитель", director: "Директор исполнителя", address: "Юридический адрес" },
  tariffs: [
    { id: 3, address: "Первая улица", name: "Восток", medical_exam_price: 1.23, mechanic_exam_price: 4.56 },
    { id: 4, address: "Вторая улица", name: "Запад", medical_exam_price: 2.34, mechanic_exam_price: 5.67 },
  ], options: [],
};
function renderContract(t) {
  const { PathParamsContext } = load("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const Page = load("@/app/dashboard/admin/customers/[id]/contract/page").default;
  return render(t, h(PathParamsContext.Provider, { value: { id: "7" } }, h(Page)));
}

test("Печать договора: директор, отдельные юридический и фактические адреса, цены двух пунктов", async (t) => {
  const fetcher = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "/api/admin/customers/7/contract");
    return Response.json(contract);
  });
  const print = t.mock.method(window, "print", () => {});
  await renderContract(t);
  assert.equal(fetcher.mock.callCount(), 1);
  const text = $(".contract-document").textContent;
  assert.equal(text.split("Фамилия директора").length, 3);
  assert.doesNotMatch(text, /Контактное лицо/);
  assert.match(text, /№ Д-123 от 01\.01\.2026/);
  assert.match(text, /1\.3\. Оказание услуг.*адресам: Первая улица; Вторая улица\./);
  assert.equal(text.split("Юридический адрес").length, 2);
  assert.match(text, /№ 3 — Восток.*1,23 руб\..*4,56 руб\..*№ 4 — Запад.*2,34 руб\..*5,67 руб\./);
  await click(".toolbar-print");
  assert.equal(print.mock.callCount(), 1);
});

test("Договор без снимка: печать доступна только после сверки и записи архивных цен", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    if (init.method !== "POST") return Response.json({ ...contract, tariffs: [] });
    const body = JSON.parse(init.body);
    sent.push(body);
    return Response.json({ ...contract, tariffs: body.points });
  });
  await renderContract(t);
  assert.equal($(".toolbar-print"), null);
  assert.match(document.body.textContent, /из подписанного приложения/);
  assert.equal($("input[name=medical_exam_price]").value, "");
  await fill("input[name=id]", "75");
  await fill("input[name=name]", "Архивный");
  await fill("input[name=address]", "Адрес пункта");
  await fill("input[name=medical_exam_price]", "2,255");
  await fill("input[name=mechanic_exam_price]", "3.19");
  await click("input[type=checkbox]");
  await click("button[type=submit]");
  assert.equal(sent.length, 0);
  assert.match($("[role=alert]").textContent, /копейки/);
  await fill("input[name=medical_exam_price]", "2,25");
  assert.ok($("button[type=submit]").disabled);
  await click("input[type=checkbox]");
  await click("button[type=submit]");
  assert.deepEqual(sent, [{ confirmed: true, number: "Д-123", date: "2026-01-01", points: [
    { id: 75, name: "Архивный", address: "Адрес пункта", medical_exam_price: 2.25, mechanic_exam_price: 3.19 },
  ] }]);
  assert.match($(".contract-document").textContent, /№ 75 — Архивный.*2,25 руб\..*3,19 руб\./);
});

test("Реквизиты исполнителя сохраняются без изменения пунктов и без обязательного пункта", async (t) => {
  const Page = load("@/app/dashboard/admin/components/AdminSettingsTab").default;
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { pathname } = new URL(url, "https://example.invalid");
    if (pathname === "/api/admin/inspection-points") return Response.json({ points: [], currentPointId: null });
    if (pathname === "/api/admin/employees") return Response.json({ employees: [] });
    if (pathname === "/api/auth/session") return Response.json({ session: { id: 3, role: "admin", login: "admin" } });
    if (pathname === "/rest/v1/inspection_points") return Response.json([]);
    if (pathname === "/rest/v1/system_settings") return Response.json([{
      organization_address: "Старый адрес", organization_name: "Исполнитель", director_name: "Фамилия",
      organization_bank_account: "Счёт", organization_email: "", organization_phone: "", organization_unp: "123",
    }]);
    assert.equal(url, "/api/admin/settings");
    sent.push(JSON.parse(init.body));
    return Response.json({ ok: true });
  });
  await render(t, h(Page));
  await click(".preferences nav button:nth-child(2)");
  assert.equal($("input[name=organization_address]").value, "Старый адрес");
  await fill("input[name=organization_address]", "  Юридический адрес  ");
  await click(".preferences footer button.solid");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].organization_address, "Юридический адрес");
  assert.equal(sent[0].organization_name, "Исполнитель");
  assert.equal(sent[0].pointId, undefined);
  assert.match($("[role=status]").textContent, /сохранены/);
});
