import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { JSDOM } from "jsdom";

const { window } = new JSDOM("", { url: "https://example.invalid" });
globalThis.window = window;
after(() => { window.close(); delete globalThis.window; });
const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } });
const { AuthService, AUTH_CHANGE_EVENT } = load("@/services/auth.service");
const session = { id: 42, login: "tester", role: "driver" };

test("Вход и выход работают при заблокированном localStorage", async (t) => {
  t.mock.method(window.Storage.prototype, "setItem", () => { throw new Error("Storage blocked"); });
  t.mock.method(window.Storage.prototype, "removeItem", () => { throw new Error("Storage blocked"); });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json(url.endsWith("/login") ? { session } : { ok: true });
  });
  let changed = 0;
  const onChange = () => { changed++; };
  window.addEventListener(AUTH_CHANGE_EVENT, onChange);
  t.after(() => window.removeEventListener(AUTH_CHANGE_EVENT, onChange));
  assert.deepEqual(await AuthService.login(" tester ", " test-password "), session);
  await AuthService.logout();
  assert.equal(changed, 2);
  assert.deepEqual(calls.map(({ url, options }) => [url, options.method, options.credentials]), [
    ["/api/auth/login", "POST", "include"], ["/api/auth/logout", "POST", "include"],
  ]);
});

test("Клиент: только 401 означает отсутствие сессии, ошибка сети/сервера не превращается в logout", async (t) => {
  for (const [response, expected] of [
    [Response.json({ authenticated: false }, { status: 401 }), null],
    [Response.json({ session }), session],
    [Response.json({ authenticated: false }, { status: 500 }), "error"],
    [Response.json({ session: { ...session, role: "unknown" } }), "error"],
    [new Error("Network unavailable"), "error"],
  ]) {
    const fetch = t.mock.method(globalThis, "fetch", async (_, options) => {
      assert.equal(options.cache, "no-store");
      if (response instanceof Error) throw response;
      return response;
    });
    if (expected === "error") await assert.rejects(() => AuthService.getServerSession());
    else assert.deepEqual(await AuthService.getServerSession(), expected);
    fetch.mock.restore();
  }
});

test("Неуспешный logout не очищает локальное состояние и не объявляет выход состоявшимся", async (t) => {
  window.localStorage.setItem("ts_user_session", JSON.stringify(session));
  let changed = 0;
  const onChange = () => { changed++; };
  window.addEventListener(AUTH_CHANGE_EVENT, onChange);
  t.after(() => window.removeEventListener(AUTH_CHANGE_EVENT, onChange));
  for (const failed of [false, true]) {
    const fetch = t.mock.method(globalThis, "fetch", async () => {
      if (failed) throw new Error("Offline");
      return Response.json({ error: "Unavailable" }, { status: 503 });
    });
    await assert.rejects(() => AuthService.logout(), /Проверьте подключение/);
    assert.equal(window.localStorage.getItem("ts_user_session"), JSON.stringify(session));
    fetch.mock.restore();
  }
  assert.equal(changed, 0);
});

test("Зависший logout прерывается через 15 секунд и освобождает таймер", async (t) => {
  let abortTimeout;
  t.mock.method(window, "setTimeout", (callback, delay) => {
    assert.equal(delay, 15000);
    abortTimeout = callback;
    return 1234;
  });
  const clear = t.mock.method(window, "clearTimeout", () => undefined);
  t.mock.method(globalThis, "fetch", async (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
  }));
  const pending = AuthService.logout();
  abortTimeout();
  await assert.rejects(() => pending, /Проверьте подключение/);
  assert.equal(clear.mock.callCount(), 1);
  assert.deepEqual(clear.mock.calls[0].arguments, [1234]);
});
