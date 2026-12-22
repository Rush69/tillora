"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { tursoConfig, dbHealth, cleanState, mergeStates,
  getSharedState, putSharedState } = require("../lib/turso");
const { health } = require("../lib/ai-service");

test("config: URL libsql dinormalisasi, missing jujur", () => {
  const c = tursoConfig({ TURSO_DATABASE_URL: "libsql://tillora-x.turso.io/",
    TURSO_AUTH_TOKEN: "rahasia" });
  assert.equal(c.url, "https://tillora-x.turso.io");
  assert.equal(c.configured, true);
  assert.deepEqual(tursoConfig({ TURSO_AUTH_TOKEN: "x" }).missing,
    ["TURSO_DATABASE_URL"]);
  assert.deepEqual(dbHealth({}), { dbConfigured: false,
    dbMissing: ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"], dbMode: "localStorage" });
});

test("health: status database jujur mengikuti env", () => {
  const old = { ...process.env };
  delete process.env.TURSO_DATABASE_URL; delete process.env.TURSO_AUTH_TOKEN;
  assert.equal(health().dbConfigured, false);
  assert.equal(health().dbMode, "localStorage");
  process.env.TURSO_DATABASE_URL = "libsql://tillora-x.turso.io";
  process.env.TURSO_AUTH_TOKEN = "rahasia";
  assert.equal(health().dbConfigured, true);
  assert.equal(health().dbMode, "turso");
  assert.ok(!JSON.stringify(health()).includes("rahasia"));
  process.env = old;
});

test("cleanState: dedupe id, seq dari invoice terbesar", () => {
  const s = cleanState({ products: [{ id: "A" }, { id: "A", name: "baru" }],
    customers: [], transactions: [{ id: "INV-4200" }], seq: 4113 });
  assert.equal(s.products.length, 1);
  assert.equal(s.products[0].name, "baru");
  assert.equal(s.seq, 4200);
  assert.throws(() => cleanState({ products: [] }), /harus array/);
});

test("mergeStates: union, void menang, stok tidak hidup lagi", () => {
  const server = { products: [{ id: "A", stock: 2 }], customers: [{ id: "C1" }],
    transactions: [{ id: "INV-1", status: "lunas" }], seq: 4113 };
  const incoming = { products: [{ id: "A", stock: 9 }, { id: "B", stock: 5 }],
    customers: [{ id: "C2" }],
    transactions: [{ id: "INV-1", status: "void" }, { id: "INV-2", status: "lunas" }],
    seq: 4114 };
  const m = mergeStates(server, incoming);
  assert.equal(m.products.length, 2);
  assert.equal(m.products.find(p => p.id === "A").stock, 2);
  assert.equal(m.customers.length, 2);
  assert.equal(m.transactions.length, 2);
  assert.equal(m.transactions.find(t => t.id === "INV-1").status, "void");
  assert.equal(m.seq, 4114);
});

/* Fake Turso Hrana: cukup untuk membuktikan roundtrip pipeline kita. */
function fakeTurso(){
  const db = { meta: null, products: [], customers: [], transactions: [] };
  const val = a => a.type === "null" ? null
    : a.type === "integer" ? { type: "integer", value: a.value }
    : { type: "text", value: a.value };
  const fetchImpl = async (url, init) => {
    assert.ok(url.endsWith("/v2/pipeline"));
    assert.ok(init.headers.authorization.startsWith("Bearer "));
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if(r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt;
      const text = i => args[i].value;
      let cols = [], rows = [], affected = 0;
      if(sql.startsWith("SELECT version")) {
        cols = [{ name: "version" }, { name: "seq" }, { name: "tombstones" }, { name: "updated_at" }];
        if(db.meta) rows = [[{ type: "integer", value: String(db.meta.version) },
          { type: "integer", value: String(db.meta.seq) },
          { type: "text", value: db.meta.tombstones || "{}" },
          { type: "text", value: db.meta.updated_at }]];
      } else if(sql.startsWith("SELECT data FROM tillora_products")) {
        cols = [{ name: "data" }]; rows = db.products.map(d => [{ type: "text", value: d }]);
      } else if(sql.startsWith("SELECT data FROM tillora_customers")) {
        cols = [{ name: "data" }]; rows = db.customers.map(d => [{ type: "text", value: d }]);
      } else if(sql.startsWith("SELECT data FROM tillora_transactions")) {
        cols = [{ name: "data" }]; rows = db.transactions.map(d => [{ type: "text", value: d }]);
      } else if(sql.startsWith("INSERT INTO tillora_state")) {
        db.meta = { version: +text(0), seq: +text(1), tombstones: text(2), updated_at: text(3) }; affected = 1;
      } else if(sql.startsWith("DELETE FROM tillora_products")) db.products = [];
      else if(sql.startsWith("DELETE FROM tillora_customers")) db.customers = [];
      else if(sql.startsWith("DELETE FROM tillora_transactions")) db.transactions = [];
      else if(sql.startsWith("INSERT INTO tillora_products")) { db.products.push(text(6)); affected = 1; }
      else if(sql.startsWith("INSERT INTO tillora_customers")) { db.customers.push(text(4)); affected = 1; }
      else if(sql.startsWith("INSERT INTO tillora_transactions")) { db.transactions.push(text(6)); affected = 1; }
      else if(sql.startsWith("UPDATE tillora_state"))
        affected = db.meta && db.meta.version === +text(0) ? 1 : 0;
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { db, fetchImpl,
    env: { TURSO_DATABASE_URL: "libsql://tillora-test.turso.io", TURSO_AUTH_TOKEN: "t" } };
}
const seedState = { products: [{ id: "BRV-001", code: "BRV-001", name: "Kopi",
    type: "Minuman", price: 18000, stock: 24 }],
  customers: [{ id: "CUST-1", name: "Ibu Rina", type: "Member" }],
  transactions: [{ id: "INV-4100", date: "2026-12-21T00:00:00Z",
    customer: "Ibu Rina", method: "QRIS", total: 17100, status: "lunas" }],
  seq: 4113 };

test("roundtrip: kosong -> migrasi seed -> baca lagi sama", async () => {
  const f = fakeTurso();
  const empty = await getSharedState(f);
  assert.equal(empty.empty, true);
  const put = await putSharedState({ baseVersion: 0, state: seedState }, f);
  assert.equal(put.version, 1);
  assert.equal(put.merged, false);
  const got = await getSharedState(f);
  assert.equal(got.version, 1);
  /* v38: record dicap server (_serverSeq/_serverUpdatedAt);
     isi aslinya sama persis sesudah cap dibuang. */
  const strip = rows => rows.map(r => Object.fromEntries(
    Object.entries(r).filter(([f]) => !f.startsWith("_server") &&
      f !== "_stockServerSeq")));
  assert.deepEqual(strip(got.state.products), seedState.products);
  assert.deepEqual(strip(got.state.transactions), seedState.transactions);
  assert.equal(got.state.products[0]._serverSeq, 1);
});

test("konflik versi basi: DITOLAK 409 + state server untuk gabung lokal", async () => {
  const f = fakeTurso();
  await putSharedState({ baseVersion: 0, state: seedState }, f);
  const other = structuredClone(seedState);
  other.transactions.push({ id: "INV-4114", date: "2026-12-21T01:00:00Z",
    customer: "Budi", method: "Tunai", total: 18000, status: "lunas" });
  other.seq = 4114;
  await putSharedState({ baseVersion: 1, state: other }, f);
  const stale = structuredClone(seedState);
  stale.customers.push({ id: "CUST-2", name: "Sari", type: "Umum" });
  const conflict = await putSharedState({ baseVersion: 1, state: stale }, f);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.version, 2);
  assert.equal(conflict.state.transactions.length, 2);
  /* client menggabung lokal lalu menulis dari versi terbaru: tidak ada yang hilang */
  const { mergeStates } = require("../lib/turso");
  const mergedState = mergeStates(conflict.state, stale);
  const saved = await putSharedState({ baseVersion: 2, state: mergedState }, f);
  assert.equal(saved.ok, true);
  assert.equal(saved.state.transactions.length, 2);
  assert.equal(saved.state.customers.length, 2);
});

test("belum terkonfigurasi: jujur, tidak pura-pura tersambung", async () => {
  const r = await getSharedState({ env: {} });
  assert.equal(r.configured, false);
  /* v37: nama env tidak lagi dikirim ke client. */
  assert.equal(r.missing, undefined);
  const p = await putSharedState({ baseVersion: 0, state: seedState }, { env: {} });
  assert.equal(p.configured, false);
});
