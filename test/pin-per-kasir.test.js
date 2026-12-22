"use strict";
/* PIN per kasir dari app: hash scrypt di Turso, bootstrap owner
   pertama dari sesi PIN bersama, sesudah itu PIN bersama mati,
   hanya owner mengatur kasir, owner terakhir tidak bisa dihapus. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const turso = require("../lib/turso");

test("hash PIN: scrypt bersalt, PIN benar lolos, salah ditolak", () => {
  const h1 = auth.hashCashierPin("135790");
  const h2 = auth.hashCashierPin("135790");
  assert.match(h1, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(h1, h2); /* salt beda tiap hash */
  assert.equal(auth.verifyCashierPinHash("135790", h1), true);
  assert.equal(auth.verifyCashierPinHash("135791", h1), false);
  assert.equal(auth.verifyCashierPinHash("135790", "rusak"), false);
  assert.ok(!h1.includes("135790"));
});

test("validasi kasir: PIN 6-12 angka, bukan urutan/kembar", () => {
  assert.ok(auth.validateCashierInput("Rico", "1234", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "123456", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "111111", "owner").error);
  assert.ok(auth.validateCashierInput("Ri,co", "135790", "owner").error);
  assert.deepEqual(auth.validateCashierInput(" Rico ", "135790", "pemilik"),
    { name: "Rico", pin: "135790", role: "owner" });
});

/* Fake Turso khusus tabel kasir + login attempts. */
function fakeTurso() {
  const cashiers = new Map();
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if (r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt;
      const text = i => args[i] && args[i].value;
      let cols = [], rows = [], affected = 0;
      const T = v => ({ type: "text", value: String(v) });
      const I = v => ({ type: "integer", value: String(v) });
      if (sql.startsWith("INSERT INTO tillora_cashiers")) {
        cashiers.set(text(0), { name: text(1), pin_hash: text(2),
          role: text(3), active: true, updated_at: +text(5) });
        affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_cashiers")) {
        affected = cashiers.delete(text(0)) ? 1 : 0;
      } else if (sql.includes("FROM tillora_cashiers") && sql.includes("COUNT(*)")) {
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
      }
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, json: async () => ({ results }) };
  };
  return { cashiers, fetchImpl,
    env: { TURSO_DATABASE_URL: "https://fake.turso.io",
      TURSO_AUTH_TOKEN: "fake-token" } };
}

test("kasir DB: tambah, cek PIN sendiri, PIN orang lain ditolak", async () => {
  const fake = fakeTurso();
  const opts = { env: fake.env, fetchImpl: fake.fetchImpl };
  let st = await turso.dbCashierStatus(opts);
  assert.equal(st.count, 0);
  await turso.upsertDbCashier(
    { name: "Rico", pin: "135790", role: "owner" }, opts);
  await turso.upsertDbCashier(
    { name: "Sari", pin: "246810", role: "cashier" }, opts);
  st = await turso.dbCashierStatus(opts);
  assert.equal(st.count, 2);
  assert.equal(st.hasOwner, true);
  assert.ok(!JSON.stringify(st).includes("135790"));
  assert.deepEqual((await turso.checkDbCashier("sari", "246810", opts)).info,
    { name: "Sari", role: "cashier", src: "db", tokenVersion: 1 });
  assert.equal((await turso.checkDbCashier("Sari", "135790", opts)).info, null);
  assert.equal((await turso.checkDbCashier("Hantu", "246810", opts)).info, null);
  const del = await turso.deleteDbCashier("Sari", opts);
  assert.equal(del.deleted, true);
  assert.equal(del.status.count, 1);
});

test("API kasir: bootstrap owner, lalu hanya owner, owner terakhir aman",
  async () => {
    const fake = fakeTurso();
    const oldFetch = global.fetch;
    const oldEnv = { ...process.env };
    global.fetch = fake.fetchImpl;
    process.env.TURSO_DATABASE_URL = fake.env.TURSO_DATABASE_URL;
    process.env.TURSO_AUTH_TOKEN = fake.env.TURSO_AUTH_TOKEN;
    process.env.TILLORA_PIN = "999888";
    delete process.env.TILLORA_CASHIERS;
    try {
      const { handleCashiers } = require("../api/cashiers");
      const call = async (handler, method, body, cookie) => {
        let code = 0, out = null; const headers = {};
        const req = { method, headers: cookie ? { cookie } : {} };
        const res = { setHeader: (k, v) => { headers[k] = v; } };
        await handler(req, res,
          (r, c, o) => { code = c; out = o; },
          async () => body || {});
        return { code, out, headers };
      };
      const sharedToken = auth.createSession("Rico", process.env);
      const sharedCookie = "tillora_session=" +
        encodeURIComponent(sharedToken);
      /* Bootstrap: kasir pertama wajib owner. */
      let r = await call(handleCashiers, "POST",
        { name: "Sari", pin: "246810", role: "cashier" }, sharedCookie);
      assert.equal(r.code, 400);
      r = await call(handleCashiers, "POST",
        { name: "Rico", pin: "135790", role: "owner" }, sharedCookie);
      assert.equal(r.code, 200);
      assert.equal(r.out.sharedPinActive, false);
      /* Sesi PIN bersama (role cashier) tidak lagi boleh mengatur. */
      r = await call(handleCashiers, "POST",
        { name: "Sari", pin: "246810", role: "cashier" }, sharedCookie);
      assert.equal(r.code, 403);
      /* Owner boleh tambah kasir; owner terakhir tidak bisa dihapus. */
      const ownerToken = auth.createSession("Rico", process.env,
        Date.now(), "owner");
      const ownerCookie = "tillora_session=" +
        encodeURIComponent(ownerToken);
      r = await call(handleCashiers, "POST",
        { name: "Sari", pin: "246810", role: "cashier" }, ownerCookie);
      assert.equal(r.code, 200);
      assert.equal(r.out.count, 2);
      r = await call(handleCashiers, "DELETE",
        { name: "Rico" }, ownerCookie);
      assert.equal(r.code, 409); /* v37: owner terakhir = konflik */
      r = await call(handleCashiers, "GET", null, ownerCookie);
      assert.equal(r.code, 200);
      assert.ok(!JSON.stringify(r.out).includes("135790"));
      assert.ok(!JSON.stringify(r.out).includes("scrypt"));
    } finally {
      global.fetch = oldFetch;
      for (const k of Object.keys(process.env))
        if (!(k in oldEnv)) delete process.env[k];
      Object.assign(process.env, oldEnv);
    }
  });

test("login: PIN bersama mati begitu kasir app ada (fragment)", () => {
  const src = read("lib/login-handler.js");
  assert.match(src, /checkDbCashier/);
  assert.match(src, /db\.count === 0/);
  assert.doesNotMatch(read("public/index.html"), /PIN per kasir/);
  assert.doesNotMatch(read("public/assets/app.js"), /api\/cashiers/);
  assert.match(read("public/admin.html"), /PIN per kasir/);
  assert.match(read("public/assets/admin.js"), /\/api\/cashiers/);
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
});
