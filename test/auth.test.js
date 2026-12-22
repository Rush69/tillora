"use strict";
const test = require("node:test");
const assert = require("node:assert");
const auth = require("../lib/auth");
const { health } = require("../lib/ai-service");

const ENV = { TILLORA_PIN: "pin-rahasia-test" };
function mockRes(){
  return { statusCode: 0, headers: {}, body: "",
    setHeader(k, v){ this.headers[k.toLowerCase()] = v; },
    end(b){ this.body = b || ""; } };
}
const json = res => JSON.parse(res.body);

test("pinConfigured/health jujur, PIN tidak bocor", () => {
  assert.equal(auth.pinConfigured({}), false);
  assert.equal(auth.pinConfigured({ TILLORA_PIN: "  " }), false);
  assert.equal(auth.pinConfigured(ENV), true);
  assert.deepEqual(auth.authHealth({}),
    { pinConfigured: false, authMode: "pin-belum-diatur" });
  const old = process.env.TILLORA_PIN;
  process.env.TILLORA_PIN = ENV.TILLORA_PIN;
  const h = health();
  assert.equal(h.pinConfigured, true);
  assert.equal(h.authMode, "pin-server");
  assert.ok(!JSON.stringify(h).includes(ENV.TILLORA_PIN));
  if(old === undefined) delete process.env.TILLORA_PIN;
  else process.env.TILLORA_PIN = old;
});

test("checkPin + sesi: benar lolos, salah/kedaluwarsa/PIN ganti ditolak", () => {
  assert.equal(auth.checkPin("pin-rahasia-test", ENV), true);
  assert.equal(auth.checkPin("salah", ENV), false);
  assert.equal(auth.checkPin("", ENV), false);
  assert.equal(auth.checkPin("pin-rahasia-test", {}), false);
  const token = auth.createSession("Rico", ENV);
  const req = { headers: { cookie: "tillora_session=" +
    encodeURIComponent(token) } };
  assert.equal(auth.verifySession(req, ENV).user, "Rico");
  assert.equal(auth.verifySession(req, { TILLORA_PIN: "pin-baru" }), null);
  assert.equal(auth.verifySession({ headers: {} }, ENV), null);
  const old = auth.createSession("Rico", ENV, Date.now() - 13 * 3600e3);
  assert.equal(auth.verifySession(
    { headers: { cookie: "tillora_session=" + old } }, ENV), null);
  const tampered = token.slice(0, -2) + "xx";
  assert.equal(auth.verifySession(
    { headers: { cookie: "tillora_session=" + tampered } }, ENV), null);
});

test("cookie sesi HttpOnly + SameSite, Secure di HTTPS/Vercel", () => {
  const c = auth.sessionCookie("tok", { headers:
    { "x-forwarded-proto": "https" } });
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/);
  assert.match(c, /Secure/); assert.match(c, /Max-Age=43200/);
  assert.match(auth.clearCookie({ headers: {} }), /Max-Age=0/);
});

test("guard: PIN belum diatur terkunci 503, tanpa sesi 401", () => {
  const locked = auth.guard({ headers: {} }, {});
  assert.equal(locked.status, 503);
  assert.equal(locked.body.reason, "pin-belum-diatur");
  assert.equal(locked.body.pinConfigured, false);
  const denied = auth.guard({ headers: {} }, ENV);
  assert.equal(denied.status, 401);
  const token = auth.createSession("kasir", ENV);
  assert.equal(auth.guard({ headers:
    { cookie: "tillora_session=" + token } }, ENV), null);
});

test("handler login/session/state: alur kasir end-to-end (mock)", async () => {
  const old = process.env.TILLORA_PIN;
  process.env.TILLORA_PIN = ENV.TILLORA_PIN;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  try{
    const login = require("../api/login");
    const session = require("../api/session");
    const state = require("../api/state");
    /* state tanpa login ditolak sebelum menyentuh database */
    let res = mockRes();
    await state({ method: "GET", headers: {} }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(json(res).reason, "login-dulu");
    /* PIN salah */
    res = mockRes();
    await login({ method: "POST", headers: {},
      body: { user: "kasir", pin: "salah" } }, res);
    assert.equal(res.statusCode, 401);
    assert.ok(!res.headers["set-cookie"]);
    /* PIN benar -> cookie HttpOnly, session kenal, state lolos guard
       (503 berikutnya murni karena Turso belum diatur di test) */
    res = mockRes();
    await login({ method: "POST", headers:
      { "x-forwarded-proto": "https" },
      body: { user: "kasir", pin: ENV.TILLORA_PIN } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(json(res).authenticated, true);
    const cookie = res.headers["set-cookie"];
    assert.match(cookie, /HttpOnly/); assert.match(cookie, /Secure/);
    const req = { method: "GET",
      headers: { cookie: cookie.split(";")[0] } };
    res = mockRes(); await session(req, res);
    assert.equal(json(res).authenticated, true);
    assert.equal(json(res).pinConfigured, true);
    res = mockRes(); await state(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(json(res).configured, false); /* Turso, bukan auth */
    /* logout mengosongkan cookie */
    const logout = require("../api/logout");
    res = mockRes(); logout({ method: "POST", headers: {} }, res);
    assert.match(res.headers["set-cookie"], /Max-Age=0/);
  }finally{
    if(old === undefined) delete process.env.TILLORA_PIN;
    else process.env.TILLORA_PIN = old;
  }
});

test("login saat PIN belum diatur: 503 jujur, bukan masuk bebas", async () => {
  const old = process.env.TILLORA_PIN;
  delete process.env.TILLORA_PIN;
  try{
    const login = require("../api/login");
    const res = mockRes();
    await login({ method: "POST", headers: {},
      body: { user: "kasir", pin: "apa-aja" } }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(json(res).pinConfigured, false);
    assert.ok(!res.headers["set-cookie"]);
    const state = require("../api/state");
    const res2 = mockRes();
    await state({ method: "PUT", headers: {}, body: {} }, res2);
    assert.equal(res2.statusCode, 503);
    assert.equal(json(res2).reason, "pin-belum-diatur");
  }finally{
    if(old !== undefined) process.env.TILLORA_PIN = old;
  }
});
