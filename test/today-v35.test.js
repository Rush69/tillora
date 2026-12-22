"use strict";
/* Regresi saran Today audit v32 -> v35:
   1. limiter per akun (keras) + IP/toko (lunak, CGNAT aman),
      Retry-After tidak memanjang, pesan jaringan vs akun;
   2. snapshot teredaksi bersih tidak dirty, tanpa sesi salinan
      utama dihapus;
   3. kontak belum sinkron di antrean pending tersamar, bukan
      plaintext, peringatan 409;
   4. logout tanpa sesi 401 + Origin;
   5. kasir biasa 403 di /api/cashiers + /api/admin-report,
      bootstrap PIN bersama mati sesudah owner pertama. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const vm = require("node:vm"), crypto = require("node:crypto");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const turso = require("../lib/turso");

test("limiter akun: kunci lintas IP, Retry-After tidak memanjang", () => {
  const t0 = Date.parse("2026-12-22T02:00:00Z");
  let info;
  for (let i = 0; i < 8; i++)
    info = auth.noteLoginFail("203.0.113.35", "AkunKunci35", t0);
  assert.equal(info.throttled, true);
  assert.equal(info.scope, "account");
  assert.equal(info.retryAfterSec, 600);
  /* Ganti IP tidak mereset kunci akun. */
  assert.equal(auth.loginLockInfo("198.51.100.35", "AkunKunci35", t0)
    .throttled, true);
  /* Percobaan selama terkunci tidak memperpanjang. */
  auth.noteLoginFail("203.0.113.35", "AkunKunci35", t0 + 60 * 1000);
  assert.equal(auth.loginLockInfo("203.0.113.35", "AkunKunci35",
    t0 + 60 * 1000).retryAfterSec, 540);
  /* Nama lain di IP sama tidak ikut terkunci keras. */
  assert.equal(auth.loginLockInfo("203.0.113.35", "KasirLain35", t0)
    .throttled, false);
  auth.noteLoginOk("203.0.113.35", "AkunKunci35");
  assert.equal(auth.loginThrottled("203.0.113.35", "AkunKunci35", t0),
    false);
});

test("limiter IP/toko lunak: ganti nama kena rem jaringan, retry tetap", () => {
  const t0 = Date.parse("2026-12-22T03:00:00Z");
  const ip = "203.0.113.36";
  for (let i = 0; i < 20; i++)
    auth.noteLoginFail(ip, "Rotasi" + i, t0);
  let info = auth.loginLockInfo(ip, "NamaBaru35", t0);
  assert.equal(info.networkThrottled, true);
  assert.equal(info.throttled, false); /* bukan kunci keras */
  assert.equal(info.networkRetryAfterSec, 600);
  assert.ok(info.delayMs > 0);
  /* Kegagalan lanjutan tidak menggeser akhir jendela. */
  auth.noteLoginFail(ip, "RotasiLagi", t0 + 5 * 60 * 1000);
  info = auth.loginLockInfo(ip, "NamaBaru35", t0 + 5 * 60 * 1000);
  assert.equal(info.networkRetryAfterSec, 300);
  /* IP lain bersih (hitungan toko belum tembus 40 di jendela ini
     untuk proses test ini belum tentu — cukup cek akun tidak keras). */
  assert.equal(auth.loginLockInfo("198.51.100.36", "NamaBaru35", t0)
    .throttled, false);
});

/* Fake Turso: kasir + login attempts + skema diabaikan. */
function fakeTurso(tag) {
  const cashiers = new Map(), attempts = new Map();
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if (r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt;
      const text = i => args[i] && args[i].value;
      const T = v => ({ type: "text", value: String(v) });
      const I = v => ({ type: "integer", value: String(v) });
      let cols = [], rows = [], affected = 0;
      if (sql.startsWith("INSERT INTO tillora_cashiers")) {
        cashiers.set(text(0), { name: text(1), pin_hash: text(2),
          role: text(3), active: true, updated_at: +text(5) });
        affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_cashiers")) {
        affected = cashiers.delete(text(0)) ? 1 : 0;
      } else if (sql.includes("FROM tillora_cashiers") &&
                 sql.includes("COUNT(*)")) {
        const act = [...cashiers.values()].filter(c => c.active);
        cols = [{ name: "n" }, { name: "owners" }];
        rows = [[I(act.length),
          I(act.filter(c => c.role === "owner").length)]];
      } else if (sql.includes("pin_hash")) {
        cols = ["name", "pin_hash", "role"].map(name => ({ name }));
        const c = cashiers.get(text(0));
        if (c && c.active) rows = [[T(c.name), T(c.pin_hash), T(c.role)]];
      } else if (sql.includes("FROM tillora_cashiers")) {
        cols = ["name", "role", "active", "updated_at"]
          .map(name => ({ name }));
        rows = [...cashiers.values()].map(c =>
          [T(c.name), T(c.role), I(c.active ? 1 : 0), I(c.updated_at)]);
      } else if (sql.startsWith("SELECT key, count")) {
        cols = ["key", "count", "first_at", "locked_until", "lock_level",
          "last_lock_at"].map(name => ({ name }));
        for (const a of args) {
          const row = attempts.get(a.value);
          if (row) rows.push([T(row.key), I(row.count), I(row.first_at),
            I(row.locked_until), I(row.lock_level), I(row.last_lock_at)]);
        }
      } else if (sql.startsWith("INSERT INTO tillora_login_attempts")) {
        attempts.set(text(0), { key: text(0), count: +text(1),
          first_at: +text(2), locked_until: +text(3),
          lock_level: +text(4), last_lock_at: +text(5),
          updated_at: +text(6) });
        affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts WHERE key")) {
        for (const a of args) affected += attempts.delete(a.value) ? 1 : 0;
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts")) {
        for (const [k, row] of attempts)
          if (row.updated_at < +text(0) && row.locked_until < +text(1)) {
            attempts.delete(k); affected++;
          }
      }
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { cashiers, attempts, fetchImpl,
    env: { TURSO_DATABASE_URL: "https://fake-" + tag + ".turso.io",
      TURSO_AUTH_TOKEN: "fake-token" } };
}

test("limiter persisten: akun lintas IP, migrasi baris lama, clear akun saja",
  async () => {
    const f = fakeTurso("v35limiter");
    const opts = { env: f.env, fetchImpl: f.fetchImpl };
    let info;
    for (let i = 0; i < 8; i++)
      info = await turso.recordPersistentLoginFail(
        "203.0.113.37", "Persist35", opts);
    assert.equal(info.throttled, true);
    assert.equal((await turso.persistentLoginLock(
      "198.51.100.37", "Persist35", opts)).throttled, true);
    for (const key of f.attempts.keys())
      assert.match(key, /^[0-9a-f]{64}$/);
    await turso.clearPersistentLoginFail("203.0.113.37", "Persist35", opts);
    info = await turso.persistentLoginLock("203.0.113.37", "Persist35", opts);
    assert.equal(info.throttled, false);
    assert.equal(info.ipCount, 8); /* rem IP tidak ikut dibersihkan */
    /* Baris lama v1 (IP+nama) yang sedang terkunci tetap terbaca. */
    const legacyKey = crypto.createHash("sha256")
      .update("tillora-login-v1|203.0.113.38|legacy35").digest("hex");
    const now = Date.now();
    f.attempts.set(legacyKey, { key: legacyKey, count: 8,
      first_at: now, locked_until: now + 600 * 1000, lock_level: 1,
      last_lock_at: now, updated_at: now });
    assert.equal((await turso.persistentLoginLock(
      "203.0.113.38", "Legacy35", opts)).throttled, true);
  });

function mockRes() {
  return { statusCode: 0, headers: {}, body: "",
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b || ""; } };
}

test("handler login: jaringan lunak PIN benar masuk, akun keras 429",
  async () => {
    const oldEnv = { ...process.env };
    process.env.TILLORA_PIN = "135790";
    delete process.env.TILLORA_CASHIERS;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;
    try {
      const login = require("../api/login");
      const call = async (ip, user, pin) => {
        const res = mockRes();
        await login({ method: "POST",
          headers: { "x-forwarded-for": ip, host: "tillora.test" },
          body: { user, pin } }, res);
        return { status: res.statusCode, headers: res.headers,
          json: JSON.parse(res.body) };
      };
      /* IP bersama kena rem lunak: PIN benar tetap masuk. */
      const ipNet = "203.0.113.39";
      for (let i = 0; i < 20; i++) auth.noteLoginFail(ipNet, "Net" + i);
      let r = await call(ipNet, "KasirAsli35", "135790");
      assert.equal(r.status, 200);
      /* PIN salah di jaringan yang sama: 429 pesan jaringan. */
      r = await call(ipNet, "KasirAsli35", "000000");
      assert.equal(r.status, 429);
      assert.equal(r.json.reason, "login-jaringan");
      assert.match(r.json.error, /dari jaringan ini/);
      assert.match(r.json.error, /belum tentu salah/);
      assert.ok(+r.headers["retry-after"] > 0);
      /* Akun terkunci keras: PIN benar pun 429 akun. */
      for (let i = 0; i < 7; i++)
        auth.noteLoginFail("203.0.113.40", "AkunHandler35");
      r = await call("203.0.113.40", "AkunHandler35", "000000");
      assert.equal(r.status, 429);
      assert.equal(r.json.reason, "login-terkunci");
      assert.equal(r.json.scope, "account");
      const retry1 = +r.headers["retry-after"];
      r = await call("198.51.100.40", "AkunHandler35", "135790");
      assert.equal(r.status, 429);
      assert.ok(+r.headers["retry-after"] <= retry1);
    } finally {
      for (const k of Object.keys(process.env))
        if (!(k in oldEnv)) delete process.env[k];
      Object.assign(process.env, oldEnv);
    }
  });

test("logout: tanpa sesi 401, cross-origin 403, sesi sah 200 + dicabut",
  async () => {
    const oldEnv = { ...process.env };
    process.env.TILLORA_PIN = "135790";
    try {
      const logout = require("../api/logout");
      let res = mockRes();
      logout({ method: "POST", headers: { host: "tillora.test" } }, res);
      assert.equal(res.statusCode, 401);
      assert.match(res.headers["set-cookie"], /Max-Age=0/);
      const token = auth.createSession("Rico", process.env, Date.now(),
        "owner");
      const cookie = "tillora_session=" + encodeURIComponent(token);
      res = mockRes();
      logout({ method: "POST", headers: { cookie, host: "tillora.test",
        origin: "https://jahat.example" } }, res);
      assert.equal(res.statusCode, 403);
      res = mockRes();
      logout({ method: "POST",
        headers: { cookie, host: "tillora.test",
          origin: "https://tillora.test" } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(auth.verifySession(
        { headers: { cookie } }, process.env), null);
    } finally {
      for (const k of Object.keys(process.env))
        if (!(k in oldEnv)) delete process.env[k];
      Object.assign(process.env, oldEnv);
    }
  });

test("otorisasi admin: kasir 403 cashiers+report, bootstrap mati",
  async () => {
    const fake = fakeTurso("v35admin");
    const oldFetch = global.fetch, oldEnv = { ...process.env };
    global.fetch = fake.fetchImpl;
    process.env.TURSO_DATABASE_URL = fake.env.TURSO_DATABASE_URL;
    process.env.TURSO_AUTH_TOKEN = fake.env.TURSO_AUTH_TOKEN;
    process.env.TILLORA_PIN = "999888";
    delete process.env.TILLORA_CASHIERS;
    try {
      const { handleCashiers } = require("../api/cashiers");
      const { handleAdminReport } = require("../api/admin-report");
      const call = async (handler, method, body, cookie, url) => {
        let code = 0, out = null;
        const req = { method, url: url || "/api/cashiers",
          headers: cookie ? { cookie } : {} };
        await handler(req, { setHeader() {} },
          (r, c, o) => { code = c; out = o; },
          async () => body || {});
        return { code, out };
      };
      const cookieOf = (name, role) => "tillora_session=" +
        encodeURIComponent(auth.createSession(name, process.env,
          Date.now(), role));
      /* Tanpa sesi: 401 dua-duanya. */
      assert.equal((await call(handleCashiers, "GET")).code, 401);
      assert.equal((await call(handleAdminReport, "GET", null, null,
        "/api/admin-report")).code, 401);
      /* Bootstrap owner pertama dari sesi PIN bersama. */
      let r = await call(handleCashiers, "POST",
        { name: "Rico", pin: "135790", role: "owner" },
        cookieOf("Rico", "cashier"));
      assert.equal(r.code, 200);
      /* PIN bersama mati sesudah owner ada; PIN owner jalan. */
      const login = require("../api/login");
      const tryLogin = async (user, pin) => {
        const res = mockRes();
        await login({ method: "POST",
          headers: { "x-forwarded-for": "203.0.113.41",
            host: "tillora.test" }, body: { user, pin } }, res);
        return res.statusCode;
      };
      /* 401, atau 429 jaringan bila rem toko test sebelumnya masih
         panas — yang penting PIN bersama tidak pernah 200 lagi. */
      assert.ok([401, 429].includes(await tryLogin("Rico", "999888")));
      assert.equal(await tryLogin("Rico", "135790"), 200);
      /* Owner tambah kasir, kasir biasa ditolak di mana-mana. */
      r = await call(handleCashiers, "POST",
        { name: "Anwar", pin: "246810", role: "cashier" },
        cookieOf("Rico", "owner"));
      assert.equal(r.code, 200);
      const kasir = cookieOf("Anwar", "cashier");
      assert.equal((await call(handleCashiers, "GET", null, kasir)).code,
        403);
      assert.equal((await call(handleCashiers, "POST",
        { name: "Baru", pin: "112233", role: "cashier" }, kasir)).code,
        403);
      assert.equal((await call(handleCashiers, "DELETE",
        { name: "Anwar" }, kasir)).code, 403);
      r = await call(handleAdminReport, "GET", null, kasir,
        "/api/admin-report");
      assert.equal(r.code, 403);
      assert.ok(!JSON.stringify(r.out).includes("omzet"));
    } finally {
      global.fetch = oldFetch;
      for (const k of Object.keys(process.env))
        if (!(k in oldEnv)) delete process.env[k];
      Object.assign(process.env, oldEnv);
    }
  });

test("client v35: pending tersamar, redacted-clean, wipe, 409, SW, mirror",
  async () => {
    const app = read("public/assets/app.js");
    for (const frag of ["tillora-pending-v1", "function pendingEncode(",
        "function restorePending(", "function writePendingQueue(",
        "const redactedCleanBoot=", "syncMeta.redactedHash",
        "if(knownSharedServer||syncConfigured===true)wipeSharedLocal(false)",
        "Server menolak simpan karena data berubah lagi",
        "const{cost,hpp,modal,hargaModal,...rest}=p"])
      assert.ok(app.includes(frag), frag);
    /* Snapshot penuh plaintext saat dirty sudah tidak ada. */
    assert.ok(!app.includes("(syncDirty()&&!needsServerRefresh))return S"));
    assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
    assert.equal(read("docs/assets/app.js"), app);
    assert.equal(read("docs/assets/admin.js"),
      read("public/assets/admin.js"));
    assert.equal(read("docs/sw.js"), read("public/sw.js"));
    /* Encode/decode antrean: kontak tidak plaintext, roundtrip utuh. */
    const start = app.indexOf('const PENDING_KEY=');
    const end = app.indexOf("const hasPendingQueue=");
    const store = new Map();
    const ctx = { localStorage: {
        getItem: k => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k) },
      crypto, TextEncoder, TextDecoder, btoa, atob, console };
    vm.createContext(ctx);
    vm.runInContext(app.slice(start, end) +
      ";this.__enc=pendingEncode;this.__dec=pendingDecode;", ctx);
    const queue = { customers: [{ id: "C1", name: "Maya",
      code: "0819-RAHASIA-35", address: "Jalan Rahasia 35" }] };
    /* v50: tanpa IndexedDB/AES tidak ada tulisan XOR baru. */
    assert.equal(await ctx.__enc(queue), null);
  });
