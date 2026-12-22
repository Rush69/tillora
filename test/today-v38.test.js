"use strict";
/* Regresi audit Today v36-v37 -> v38:
   1. kunci PIN: reproduksi klaim "satu jaringan terkunci semua"
      (tidak terbukti: kunci keras per akun, rem jaringan lunak,
      PIN benar tetap masuk) + buka kunci oleh pemilik;
   2. merge pemenang cap server, jam perangkat miring kalah;
   3. antrean pending AES-GCM kunci non-extractable IndexedDB,
      migrasi XOR lama, retensi 7 hari;
   4. otoritas menu/struk server + kasir 403 semua metode;
   5. hasPendingQueue + boot bersih tidak menulis antrean. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const vm = require("node:vm"), crypto = require("node:crypto");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const turso = require("../lib/turso");

test("1a reproduksi Today: nama lain TIDAK kena kunci akun", () => {
  const ip = "203.0.113.138", t0 = Date.now();
  for (let i = 0; i < 8; i++) auth.noteLoginFail(ip, "PalsuA38", t0);
  const a = auth.loginLockInfo(ip, "PalsuA38", t0);
  assert.equal(a.throttled, true);
  assert.equal(a.scope, "account");
  /* Dua nama yang belum pernah dipakai, alamat sama: tidak
     terkunci keras (klaim Today tidak reproduksi di kode). */
  for (const name of ["PalsuB38", "PalsuC38"]) {
    const info = auth.loginLockInfo(ip, name, t0);
    assert.equal(info.throttled, false, name);
    assert.equal(info.networkThrottled, false, name);
  }
  /* Sesudah 20 kegagalan total dari alamat itu: rem JARINGAN
     lunak (scope network), tetap bukan kunci akun. */
  for (let i = 0; i < 12; i++) auth.noteLoginFail(ip, "Rotasi38_" + i, t0);
  const b = auth.loginLockInfo(ip, "PalsuB38", t0);
  assert.equal(b.throttled, false);
  assert.equal(b.networkThrottled, true);
  assert.equal(b.scope, "network");
  auth.clearAllLoginAttempts();
  assert.equal(auth.loginLockInfo(ip, "PalsuA38", t0).throttled, false);
});

/* Fake Turso minimal: cashiers + attempts + audit. */
function fakeTurso(tag) {
  const cashiers = new Map(), attempts = new Map(), audit = [];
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
        const old = cashiers.get(text(0));
        cashiers.set(text(0), { name: text(1), pin_hash: text(2),
          role: text(3), active: true, updated_at: +text(5),
          token_version: old ? old.token_version + 1 : 1 });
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
        cols = ["name", "pin_hash", "role", "token_version"]
          .map(name => ({ name }));
        const c = cashiers.get(text(0));
        if (c && c.active)
          rows = [[T(c.name), T(c.pin_hash), T(c.role),
            I(c.token_version)]];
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
      } else if (sql === "DELETE FROM tillora_login_attempts") {
        affected = attempts.size; attempts.clear();
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts WHERE key")) {
        for (const a of args) affected += attempts.delete(a.value) ? 1 : 0;
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts")) {
        for (const [k, row] of attempts)
          if (row.updated_at < +text(0) && row.locked_until < +text(1)) {
            attempts.delete(k); affected++;
          }
      } else if (sql.startsWith("INSERT INTO tillora_audit_log")) {
        audit.push({ actor: text(1), action: text(2), target: text(3) });
        affected = 1;
      }
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { cashiers, attempts, audit, fetchImpl,
    env: { TURSO_DATABASE_URL: "https://fake-" + tag + ".turso.io",
      TURSO_AUTH_TOKEN: "fake-token" } };
}

test("1b+4 buka kunci pemilik saja, kasir 403 semua metode admin",
  async () => {
    const fake = fakeTurso("v38unlock");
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
      let r = await call(handleCashiers, "POST",
        { name: "Rico", pin: "135790", role: "owner" },
        cookieOf("Rico", "cashier"));
      assert.equal(r.code, 200);
      r = await call(handleCashiers, "POST",
        { name: "Anwar", pin: "246810", role: "cashier" },
        cookieOf("Rico", "owner"));
      assert.equal(r.code, 200);
      /* Kunci akun Anwar persisten + rem jaringan. */
      const opts = { env: fake.env, fetchImpl: fake.fetchImpl };
      for (let i = 0; i < 8; i++)
        await turso.recordPersistentLoginFail("203.0.113.139", "Anwar", opts);
      assert.equal((await turso.persistentLoginLock(
        "203.0.113.139", "Anwar", opts)).throttled, true);
      /* Nama lain alamat sama tidak terkunci akun. */
      assert.equal((await turso.persistentLoginLock(
        "203.0.113.139", "Rava", opts)).throttled, false);
      const kasir = cookieOf("Anwar", "cashier");
      /* Kasir: 403 di SEMUA metode cashiers + report + unlock. */
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        r = await call(handleCashiers, method,
          { name: "Baru", pin: "112233", role: "cashier" }, kasir);
        assert.equal(r.code, 403, "cashiers " + method);
      }
      r = await call(handleCashiers, "POST",
        { action: "unlock-login" }, kasir);
      assert.equal(r.code, 403);
      r = await call(handleAdminReport, "GET", null, kasir,
        "/api/admin-report");
      assert.equal(r.code, 403);
      assert.ok(!JSON.stringify(r.out).includes("omzet"));
      /* Pemilik membuka kunci: persisten bersih + audit tercatat. */
      r = await call(handleCashiers, "POST",
        { action: "unlock-login" }, cookieOf("Rico", "owner"));
      assert.equal(r.code, 200);
      assert.ok(r.out.cleared >= 3);
      assert.equal((await turso.persistentLoginLock(
        "203.0.113.139", "Anwar", opts)).throttled, false);
      assert.ok(fake.audit.some(a => a.action === "login-unlock-all" &&
        a.actor === "Rico"));
      /* UI admin punya tombolnya. */
      assert.ok(read("public/admin.html").includes('id="unlock-login"'));
      assert.ok(read("public/assets/admin.js")
        .includes('"unlock-login"'));
    } finally {
      global.fetch = oldFetch;
      for (const k of Object.keys(process.env))
        if (!(k in oldEnv)) delete process.env[k];
      Object.assign(process.env, oldEnv);
    }
  });

test("2 merge: cap server menang atas jam perangkat miring", () => {
  const future = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
  const server = { products: [{ id: "A", name: "Server", stock: 2,
      _updatedAt: "2026-12-22T00:00:00Z", _serverSeq: 10,
      _serverUpdatedAt: "2026-12-22T00:00:00Z", _stockServerSeq: 10,
      _stockUpdatedAt: "2026-12-22T00:00:00Z" }],
    customers: [{ id: "C1", name: "Server", _serverSeq: 10,
      _serverUpdatedAt: "2026-12-22T00:00:00Z" }],
    transactions: [], seq: 4113,
    tombstones: { products: [], customers: [], transactions: [] } };
  /* Edit basi dari basis seq 9, jam HP setahun ke depan: kalah. */
  const skewed = structuredClone(server);
  skewed.products[0] = { id: "A", name: "Miring", stock: 99,
    _updatedAt: future, _stockUpdatedAt: future,
    _baseServerSeq: 9, _baseStockServerSeq: 9 };
  skewed.customers[0] = { id: "C1", name: "Miring",
    _updatedAt: future, _baseServerSeq: 9 };
  let m = turso.mergeStates(server, skewed);
  assert.equal(m.products[0].name, "Server");
  assert.equal(m.products[0].stock, 2);
  assert.equal(m.customers[0].name, "Server");
  /* Edit dari basis seq 10 (terbaru): menang walau jam HP mundur. */
  const fresh = structuredClone(skewed);
  fresh.products[0]._baseServerSeq = 10;
  fresh.products[0]._baseStockServerSeq = 10;
  fresh.products[0]._updatedAt = "2020-01-01T00:00:00Z";
  fresh.customers[0]._baseServerSeq = 10;
  fresh.customers[0]._updatedAt = "2020-01-01T00:00:00Z";
  m = turso.mergeStates(server, fresh);
  assert.equal(m.products[0].name, "Miring");
  assert.equal(m.products[0].stock, 99);
  assert.equal(m.customers[0].name, "Miring");
  /* Seri tanpa cap: server menang, stok terkecil. */
  const legacyS = { products: [{ id: "A", stock: 3,
      _updatedAt: "2026-12-22T00:00:00Z",
      _stockUpdatedAt: "2026-12-22T00:00:00Z" }],
    customers: [], transactions: [], seq: 4113 };
  const legacyI = structuredClone(legacyS);
  legacyI.products[0].stock = 8;
  assert.equal(turso.mergeStates(legacyS, legacyI).products[0].stock, 3);
});

test("3+5 pending AES-GCM, migrasi XOR, retensi, boot bersih", async () => {
  const app = read("public/assets/app.js");
  for (const frag of ["AES-GCM", "non-extractable", "indexedDB.open",
      "PENDING_MAX_AGE_MS=7*24*3600*1000", "pendingDecodeLegacy",
      "const hasPendingQueue=",
      "boot bersih: belum ada bukti perubahan belum sinkron",
      "hasPendingQueue()&&/tersinkron di semua perangkat/"])
    assert.ok(app.includes(frag), frag);
  /* Ekstrak blok pending, jalankan dengan IndexedDB palsu
     in-memory + WebCrypto asli Node. */
  const start = app.indexOf('const PENDING_KEY=');
  const end = app.indexOf("/* Edit lokal: simpan basis cap server");
  const store = new Map(), idbStore = new Map();
  const fakeIdb = { open() {
    const req = {};
    queueMicrotask(() => {
      req.result = {
        createObjectStore() {},
        transaction() { return { objectStore() { return {
          get(k) { const r = {}; queueMicrotask(() => {
            r.result = idbStore.get(k); r.onsuccess(); }); return r; },
          put(v, k) { const r = {}; queueMicrotask(() => {
            idbStore.set(k, v); r.onsuccess(); }); return r; },
        }; } }; },
      };
      if (req.onupgradeneeded) req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  } };
  const ctx = { localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k) },
    crypto, indexedDB: fakeIdb, TextEncoder, TextDecoder,
    btoa, atob, console, Date, JSON, Promise, Uint8Array };
  vm.createContext(ctx);
  vm.runInContext(app.slice(start, end) +
    ";this.__enc=pendingEncode;this.__dec=pendingDecode;" +
    "this.__legacy=pendingEncodeLegacy;this.__has=hasPendingQueue;", ctx);
  const queue = { customers: [{ id: "C1", name: "Maya",
    code: "0819-RAHASIA-38" }] };
  const encoded = await ctx.__enc(queue);
  const box = JSON.parse(encoded);
  assert.equal(box.v, 2);
  assert.ok(!encoded.includes("0819"));
  assert.ok(!encoded.includes("RAHASIA"));
  /* Kunci di IndexedDB, non-extractable, bukan di localStorage. */
  const key = idbStore.get("pending-aes");
  assert.ok(key && key.extractable === false);
  assert.ok(![...store.values()].join("").includes("pending-aes"));
  assert.deepEqual(JSON.parse(JSON.stringify(
    await ctx.__dec(encoded))), queue);
  /* Migrasi: antrean XOR lama tetap terbaca. */
  const legacy = ctx.__legacy({ savedAt: Date.now(), data: queue });
  assert.deepEqual(JSON.parse(JSON.stringify(
    await ctx.__dec(legacy))), queue);
  /* Retensi: payload >7 hari dibuang. */
  const old = await ctx.__enc(queue);
  const oldBox = JSON.parse(old);
  /* Tulis ulang payload tua lewat legacy wrapper bertanggal lama. */
  const stale = ctx.__legacy({ savedAt: Date.now() - 8 * 24 * 3600 * 1000,
    data: queue });
  store.set("tillora-pending-v1", stale);
  assert.equal(await ctx.__dec(stale), null);
  assert.equal(ctx.__has(), false); /* ikut terhapus */
  assert.ok(oldBox.ct.length > 0);
});

test("v38: SW, mirror docs, pesan scope login jelas", () => {
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
  assert.equal(read("docs/assets/app.js"), read("public/assets/app.js"));
  assert.equal(read("docs/assets/admin.js"),
    read("public/assets/admin.js"));
  assert.equal(read("docs/admin.html"), read("public/admin.html"));
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
  const handler = read("lib/login-handler.js");
  assert.ok(handler.includes("Akun ini terkunci sementara"));
  assert.ok(handler.includes("Rem jaringan aktif"));
  assert.ok(handler.includes("PIN kamu belum tentu salah"));
});
