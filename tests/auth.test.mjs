import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { createJiti } from "jiti";
import { NextRequest } from "next/server.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "offline-test";
const load = createJiti(import.meta.url, {
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  jsx: { runtime: "automatic" },
});
const headers = createRequire(import.meta.url)("next/headers");
let incomingToken;
const readCookies = async () => ({ get: () => incomingToken ? { value: incomingToken } : undefined });
const session = { id: 42, login: "tester", role: "driver", expires_at: new Date(Date.now() + 86400000).toISOString() };
const request = (path, token = "test-session-token") => new NextRequest(`https://example.invalid${path}`, {
  headers: token ? { cookie: `ts_auth_session=${token}` } : {},
});

test("Вход: HttpOnly cookie и серверная сессия сохраняются на одинаковые 30 дней", async (t) => {
  const passwordHash = await bcrypt.hash("test-password", 4);
  let created;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/users")) return Response.json({ ...session, password_hash: passwordHash });
    assert.match(path, /\/create_auth_session$/);
    created = JSON.parse(options.body);
    return Response.json(null);
  });
  const before = Date.now();
  const response = await load("@/app/api/auth/login/route").POST(new Request("https://example.invalid/api/auth/login", {
    method: "POST", body: JSON.stringify({ login: "tester", password: "test-password" }),
  }));
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /Max-Age=2592000/i);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  assert.match(cookie, /Path=\//i);
  assert.equal(created.p_user_id, 42);
  const expires = new Date(created.p_expires_at).getTime();
  assert.ok(expires >= before + 30 * 86400000 && expires <= Date.now() + 30 * 86400000);
  assert.equal(created.p_token_hash.length, 64);
  assert.ok(!cookie.includes(created.p_token_hash));
});

test("Проверка сессии: сбой базы — 500, а отсутствие/истечение сессии — 401; cookie не удаляется", async (t) => {
  const GET = load("@/app/api/auth/session/route").GET;
  t.mock.method(console, "error", () => undefined);
  for (const [data, status, expected] of [
    [{ message: "database unavailable" }, 503, 500],
    [[], 200, 401],
    [[{ ...session, expires_at: "2000-01-01T00:00:00Z" }], 200, 401],
    [[session], 200, 200],
  ]) {
    const mocked = t.mock.method(globalThis, "fetch", async () => Response.json(data, { status }));
    const response = await GET(request("/api/auth/session"));
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.match(response.headers.get("cache-control"), /no-store/);
    mocked.mock.restore();
  }
});

test("Выход: сессия отзывается на сервере, HttpOnly cookie удаляется", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: new URL(url), options });
    return new Response(null, { status: 204 });
  });
  const response = await load("@/app/api/auth/logout/route").POST(request("/api/auth/logout"));
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, "PATCH");
  assert.equal(calls[0].url.pathname, "/rest/v1/auth_sessions");
  assert.match(calls[0].url.searchParams.get("token_hash"), /^eq\.[a-f0-9]{64}$/);
  assert.ok(JSON.parse(calls[0].options.body).revoked_at);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/i);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/i);
});

test("Production: cookie входа и удаления передаётся только по HTTPS", async (t) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  const passwordHash = await bcrypt.hash("test-password", 4);
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(url).pathname.endsWith("/users")) return Response.json({ ...session, password_hash: passwordHash });
    return new Response(null, { status: 204 });
  });
  const login = await load("@/app/api/auth/login/route").POST(new Request("https://example.invalid/api/auth/login", {
    method: "POST", body: JSON.stringify({ login: "tester", password: "test-password" }),
  }));
  const logout = await load("@/app/api/auth/logout/route").POST(request("/api/auth/logout"));
  for (const response of [login, logout]) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie"), /; Secure(?:;|$)/i);
    assert.match(response.headers.get("set-cookie"), /HttpOnly/i);
  }
});

test("Выход: отсутствие cookie и сбой отзыва не мешают удалить cookie в текущем браузере", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ message: "Unavailable" }, { status: 503 }));
  const POST = load("@/app/api/auth/logout/route").POST;
  for (const token of [null, "test-session-token"]) {
    const response = await POST(request("/api/auth/logout", token));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie"), /Max-Age=0/i);
  }
  assert.equal(fetch.mock.callCount(), 1);
});

test("Старт и форма входа: действующая серверная сессия сразу направляет в кабинет своей роли", async (t) => {
  incomingToken = "opaque-token-without-signature";
  t.mock.method(headers, "cookies", readCookies);
  const Home = load("@/app/page").default;
  const Login = load("@/app/(public)/login/layout").default;
  for (const [role, path] of [
    ["admin", "/dashboard/admin"], ["customer", "/dashboard/customer"], ["driver", "/dashboard/driver"],
    ["medic", "/dashboard/employee"], ["mechanic", "/dashboard/employee"],
  ]) {
    const mocked = t.mock.method(globalThis, "fetch", async () => Response.json([{ ...session, role }]));
    for (const page of [Home, Login]) {
      await assert.rejects(() => page({ children: "form" }), (error) => error.digest?.includes(`;${path};`));
    }
    mocked.mock.restore();
  }
});

test("Без cookie/после отзыва сессии старт открывает вход, а форма остаётся доступной", async (t) => {
  t.mock.method(headers, "cookies", readCookies);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([]));
  const Home = load("@/app/page").default;
  const Login = load("@/app/(public)/login/layout").default;
  for (const value of [undefined, "revoked-token"]) {
    incomingToken = value;
    await assert.rejects(() => Home(), (error) => error.digest?.includes(";/login;"));
    assert.ok(await Login({ children: "form" }));
  }
  assert.equal(fetch.mock.callCount(), 2);
});
