"use strict";
/* Regresi sisa audit Today sesudah v25: anti-wipe, transaksi
   immutable, stok kumulatif, cap masa depan, throttle per-IP,
   revoke sesi, cek Origin, CSV formula injection. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const { cleanState, putSharedState } = require("../lib/turso");

function fakeTurso() {
  const db = { meta: null, products: [], customers: [], transactions: [] };
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if (r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt, text = i => args[i].value;
      let cols = [], rows = [], affected = 0;
      if (sql.startsWith("SELECT version")) {
        cols = ["version", "seq", "tombstones", "updated_at"].map(name => ({ name }));
        if (db.meta) rows = [[{ type: "integer", value: String(db.meta.version) },
          { type: "integer", value: String(db.meta.seq) },
          { type: "text", value: db.meta.tombstones || "{}" },
          { type: "text", value: db.meta.updated_at }]];
      } else if (sql.startsWith("SELECT data FROM tillora_products")) {
        cols = [{ name: "data" }]; rows = db.products.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("SELECT data FROM tillora_customers")) {
        cols = [{ name: "data" }]; rows = db.customers.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("SELECT data FROM tillora_transactions")) {
        cols = [{ name: "data" }]; rows = db.transactions.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("INSERT INTO tillora_state")) {
        db.meta = { version: +text(0), seq: +text(1), tombstones: text(2), updated_at: text(3) }; affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_products")) db.products = [];
      else if (sql.startsWith("DELETE FROM tillora_customers")) db.customers = [];
      else if (sql.startsWith("DELETE FROM tillora_transactions")) db.transactions = [];
      else if (sql.startsWith("INSERT INTO tillora_products")) { db.products.push(text(6)); affected = 1; }
      else if (sql.startsWith("INSERT INTO tillora_customers")) { db.customers.push(text(4)); affected = 1; }
      else if (sql.startsWith("INSERT INTO tillora_transactions")) { db.transactions.push(text(6)); affected = 1; }
      else if (sql.startsWith("UPDATE tillora_state"))
        affected = db.meta && db.meta.version === +text(0) ? 1 : 0;
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { fetchImpl, env: { TURSO_DATABASE_URL: "libsql://t.turso.io", TURSO_AUTH_TOKEN: "t" } };
}
const tx = (id, qty) => ({ id, idempotencyKey: "k-" + id,
  date: "2026-12-21T01:00:00Z", customer: "Umum", method: "Tunai",
  items: [{ code: "A", name: "Kopi", qty, price: 1000 }],
  total: qty * 1000, status: "lunas" });
const base = () => ({ products: [{ id: "A", code: "A", name: "Kopi", stock: 5, price: 1000 }],
  customers: [{ id: "C1", name: "Maya", type: "Member" }],
  transactions: [tx("INV-1", 1)], seq: 4113,
  tombstones: { products: [], customers: [], transactions: [] } });

test("anti-wipe: PUT kosong tidak menghapus master/transaksi lama", async () => {
  const f = fakeTurso();
  const p1 = await putSharedState({ baseVersion: 0, state: base() }, f);
  const wipe = { products: [], customers: [], transactions: [], seq: 4113,
    tombstones: { products: [], customers: [], transactions: ["INV-1"] } };
  const p2 = await putSharedState({ baseVersion: p1.version, state: wipe }, f);
  assert.equal(p2.state.products.length, 1);
  assert.equal(p2.state.customers.length, 1);
  assert.equal(p2.state.transactions.length, 1);
  assert.ok(p2.warnings.some(w => w.type === "transaction-preserved"));
});

test("transaksi immutable: total diubah/un-void ditolak, void sah boleh", async () => {
  const f = fakeTurso();
  const p1 = await putSharedState({ baseVersion: 0, state: base() }, f);
  const tamper = structuredClone(p1.state);
  tamper.transactions[0].total = 1;
  const p2 = await putSharedState({ baseVersion: p1.version, state: tamper }, f);
  assert.equal(p2.state.transactions[0].total, 1000);
  assert.ok(p2.warnings.some(w => w.type === "transaction-immutable"));
  const voiding = structuredClone(p2.state);
  voiding.transactions[0].status = "void";
  voiding.transactions[0].voidReason = "Salah input";
  const p3 = await putSharedState({ baseVersion: p2.version, state: voiding }, f);
  assert.equal(p3.state.transactions[0].status, "void");
  const unvoid = structuredClone(p3.state);
  unvoid.transactions[0].status = "lunas";
  const p4 = await putSharedState({ baseVersion: p3.version, state: unvoid }, f);
  assert.equal(p4.state.transactions[0].status, "void");
});

test("stok kumulatif: dua struk baru tidak lolos stok yang sama", async () => {
  const f = fakeTurso();
  const s = base(); s.transactions = [];
  const p1 = await putSharedState({ baseVersion: 0, state: s }, f);
  const sell = structuredClone(p1.state);
  sell.transactions.push(tx("INV-2", 4), tx("INV-3", 4)); /* stok 5 */
  const p2 = await putSharedState({ baseVersion: p1.version, state: sell }, f);
  const byId = Object.fromEntries(p2.state.transactions.map(t => [t.id, t]));
  assert.ok(!byId["INV-2"].stockConflict);
  assert.equal(byId["INV-3"].stockConflict, true);
});

test("cleanState: cap waktu masa depan di-clamp, angka absurd ditolak", () => {
  const s = cleanState({ products: [{ id: "A", price: 1000, stock: 1,
      _updatedAt: "2999-01-01T00:00:00Z" }], customers: [],
    transactions: [], seq: 4113 });
  assert.ok(Date.parse(s.products[0]._updatedAt) < Date.now() + 60000);
  assert.throws(() => cleanState({ products: [{ id: "A", price: -1 }],
    customers: [], transactions: [] }), /harga/);
  assert.throws(() => cleanState({ products: [], customers: [],
    transactions: [{ id: "X", items: [{ code: "A", qty: 5000 }] }] }), /qty/);
});

test("throttle per-IP: ganti nama tidak mengakali rem PIN", () => {
  /* v35 (audit Today v32): rem IP jadi lunak — ganti nama tetap
     kena rem jaringan, tapi akun baru tidak terkunci keras
     (kasir asli di IP bersama/CGNAT tidak ikut terkunci). */
  const ip = "198.51.100.7";
  for (let i = 0; i < 20; i++) auth.noteLoginFail(ip, "Nama" + i);
  const info = auth.loginLockInfo(ip, "NamaBaru");
  assert.equal(info.networkThrottled, true);
  assert.equal(info.throttled, false);
  assert.equal(auth.loginLockInfo("198.51.100.8", "NamaBaru")
    .networkThrottled, false);
});

test("logout mencabut sesi; cookie rusak tidak melempar; Origin dicek", () => {
  const env = { TILLORA_PIN: "123456" };
  const token = auth.createSession("Rico", env);
  const req = { headers: { cookie: "tillora_session=" + encodeURIComponent(token) } };
  assert.equal(auth.verifySession(req, env).user, "Rico");
  assert.equal(auth.revokeSession(req, env), true);
  assert.equal(auth.verifySession(req, env), null);
  assert.deepEqual(auth.parseCookies(
    { headers: { cookie: "x=%E0%A4%A; y=1" } }), { y: "1" });
  assert.equal(auth.checkOrigin({ headers: {
    origin: "https://jahat.example", host: "tillora-seven.vercel.app" } }), false);
  assert.equal(auth.checkOrigin({ headers: {
    origin: "https://tillora-seven.vercel.app",
    host: "tillora-seven.vercel.app" } }), true);
  assert.equal(auth.checkOrigin({ headers: {} }), true);
});

test("client: CSV formula injection dinetralkan, SW v27, mirror sama", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("const csvCell="));
  assert.ok(app.includes("csvCell(x.customer)"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
  assert.equal(read("docs/assets/app.js"), app);
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
