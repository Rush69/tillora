"use strict";
/* Regresi sisa audit Today sesudah v27: atribusi kasir dari sesi
   server, void khusus owner, nomor struk resmi per hari dari
   server, foto menu di tabel terpisah (bukan base64 di state),
   plaintext disapu saat sesi terkonfirmasi habis, dataset lokal
   perangkat baru digabung bukan ditimpa. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const { putSharedState, getSharedState, getProductImage } =
  require("../lib/turso");

test("role kasir: format Nama:PIN:owner terbaca, sesi membawa role", () => {
  const env = { TILLORA_CASHIERS: "Rico:135790:owner,Sari:246810" };
  assert.deepEqual(auth.cashiers(env).map(c => [c.name, c.role]),
    [["Rico", "owner"], ["Sari", "cashier"]]);
  assert.equal(auth.hasOwner(env), true);
  assert.equal(auth.hasOwner({ TILLORA_CASHIERS: "Sari:246810" }), false);
  assert.deepEqual(auth.checkCashierInfo("sari", "246810", env),
    { name: "Sari", role: "cashier" });
  assert.equal(auth.checkCashierInfo("Rico", "246810", env), null);
  const token = auth.createSession("Rico", env, Date.now(), "owner");
  const req = { headers: { cookie: "tillora_session=" +
    encodeURIComponent(token) } };
  const s = auth.verifySession(req, env);
  assert.equal(s.user, "Rico");
  assert.equal(s.role, "owner");
});

/* Fake Turso: state + tabel foto. */
function fakeTurso() {
  const db = { meta: null, products: [], customers: [],
    transactions: [], images: new Map() };
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if (r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt;
      const text = i => args[i].value;
      let cols = [], rows = [], affected = 0;
      if (sql.startsWith("SELECT version")) {
        cols = ["version", "seq", "tombstones", "updated_at"]
          .map(name => ({ name }));
        if (db.meta) rows = [[
          { type: "integer", value: String(db.meta.version) },
          { type: "integer", value: String(db.meta.seq) },
          { type: "text", value: db.meta.tombstones || "{}" },
          { type: "text", value: db.meta.updated_at }]];
      } else if (sql.startsWith("SELECT image FROM tillora_product_images")) {
        cols = [{ name: "image" }];
        const img = db.images.get(text(0));
        if (img) rows = [[{ type: "text", value: img }]];
      } else if (sql.startsWith("SELECT data FROM tillora_products")) {
        cols = [{ name: "data" }];
        rows = db.products.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("SELECT data FROM tillora_customers")) {
        cols = [{ name: "data" }];
        rows = db.customers.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("SELECT data FROM tillora_transactions")) {
        cols = [{ name: "data" }];
        rows = db.transactions.map(d => [{ type: "text", value: d }]);
      } else if (sql.startsWith("INSERT INTO tillora_state")) {
        db.meta = { version: +text(0), seq: +text(1),
          tombstones: text(2), updated_at: text(3) }; affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_products")) db.products = [];
      else if (sql.startsWith("DELETE FROM tillora_customers")) db.customers = [];
      else if (sql.startsWith("DELETE FROM tillora_transactions")) db.transactions = [];
      else if (sql.startsWith("INSERT INTO tillora_products")) {
        db.products.push(text(6)); affected = 1;
      } else if (sql.startsWith("INSERT INTO tillora_customers")) {
        db.customers.push(text(4)); affected = 1;
      } else if (sql.startsWith("INSERT INTO tillora_transactions")) {
        db.transactions.push(text(6)); affected = 1;
      } else if (sql.startsWith("INSERT INTO tillora_product_images")) {
        db.images.set(text(0), text(1)); affected = 1;
      } else if (sql.startsWith("UPDATE tillora_state")) {
        affected = db.meta && db.meta.version === +text(0) ? 1 : 0;
      }
      return { type: "ok", response: { type: "execute",
        result: { cols, rows, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { db, fetchImpl, env: {
    TURSO_DATABASE_URL: "libsql://tillora-v28.turso.io",
    TURSO_AUTH_TOKEN: "t" } };
}
const baseState = () => ({
  products: [{ id: "BRV-001", code: "BRV-001", name: "Kopi Susu",
    type: "Minuman", price: 18000, stock: 10 }],
  customers: [{ id: "CUST-1", name: "Maya", type: "Member",
    code: "0819-0000-0046" }],
  transactions: [], seq: 4113,
  tombstones: { products: [], customers: [], transactions: [] } });
const sale = (id, cashier) => ({ id, idempotencyKey: "key-" + id,
  date: "2026-12-22T03:00:00.000Z", customer: "Maya", method: "QRIS",
  items: [{ name: "Kopi Susu", code: "BRV-001", qty: 1, price: 18000 }],
  subtotal: 18000, discount: 0, total: 18000, status: "lunas",
  cashier, user: cashier });

test("struk baru: kasir dicap sesi server + nomor resmi per hari urut", async () => {
  const f = fakeTurso();
  await putSharedState({ baseVersion: 0, state: baseState() }, f);
  const s1 = baseState();
  s1.products[0].stock = 9;
  /* Client mengaku kasir lain: server menimpa dengan sesi login. */
  s1.transactions.push(sale("INV-4114-AAAA", "OrangLain"));
  const r1 = await putSharedState({ baseVersion: 1, state: s1 },
    { ...f, actor: { user: "Sari", role: "cashier" },
      requireOwnerVoid: true });
  const tx1 = r1.state.transactions[0];
  assert.equal(tx1.cashier, "Sari");
  assert.equal(tx1.receiptNo, "INV-20261222-0001");
  const s2 = structuredClone(r1.state);
  s2.products[0].stock = 8;
  s2.transactions.push(sale("INV-4115-BBBB", "Sari"));
  const r2 = await putSharedState({ baseVersion: 2, state: s2 },
    { ...f, actor: { user: "Sari", role: "cashier" },
      requireOwnerVoid: true });
  assert.equal(r2.state.transactions
    .find(t => t.id === "INV-4115-BBBB").receiptNo, "INV-20261222-0002");
  /* Nomor resmi lama tidak bisa diganti/dihapus client. */
  const s3 = structuredClone(r2.state);
  s3.transactions[0].receiptNo = "INV-99999999-9999";
  s3.transactions[0].cashier = "Palsu";
  const r3 = await putSharedState({ baseVersion: 3, state: s3 },
    { ...f, actor: { user: "Sari", role: "cashier" } });
  assert.equal(r3.state.transactions[0].receiptNo, "INV-20261222-0001");
  assert.equal(r3.state.transactions[0].cashier, "Sari");
});

test("void: kasir biasa ditolak server, owner boleh + voidBy sesi", async () => {
  const f = fakeTurso();
  await putSharedState({ baseVersion: 0, state: baseState() }, f);
  const s1 = baseState();
  s1.products[0].stock = 9;
  s1.transactions.push(sale("INV-4114-AAAA", "Sari"));
  const r1 = await putSharedState({ baseVersion: 1, state: s1 },
    { ...f, actor: { user: "Sari", role: "cashier" },
      requireOwnerVoid: true });
  const attempt = structuredClone(r1.state);
  attempt.transactions[0].status = "void";
  attempt.transactions[0].voidReason = "Salah input";
  attempt.transactions[0].voidBy = "Rico";
  attempt.transactions[0].stockRestored = true;
  attempt.products[0].stock = 10;
  const denied = await putSharedState({ baseVersion: 2, state: attempt },
    { ...f, actor: { user: "Sari", role: "cashier" },
      requireOwnerVoid: true });
  assert.equal(denied.state.transactions[0].status, "lunas");
  assert.equal(denied.state.products[0].stock, 9);
  assert.ok(denied.warnings.some(w => w.type === "void-denied"));
  const okVoid = structuredClone(denied.state);
  okVoid.transactions[0].status = "void";
  okVoid.transactions[0].voidReason = "Salah input";
  okVoid.transactions[0].voidBy = "SiapaSaja";
  okVoid.transactions[0].stockRestored = true;
  okVoid.products[0].stock = 10;
  const allowed = await putSharedState({ baseVersion: 3, state: okVoid },
    { ...f, actor: { user: "Rico", role: "owner" },
      requireOwnerVoid: true });
  assert.equal(allowed.state.transactions[0].status, "void");
  assert.equal(allowed.state.transactions[0].voidBy, "Rico");
});

test("foto menu: base64 pindah ke tabel foto, state hanya URL", async () => {
  const f = fakeTurso();
  const img = "data:image/jpeg;base64," + Buffer.from("foto-kopi")
    .toString("base64");
  const s = baseState();
  s.products[0].image = img;
  const r = await putSharedState({ baseVersion: 0, state: s }, f);
  assert.match(r.state.products[0].image,
    /^api\/product-image\?id=BRV-001&v=[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(f.db.products).includes("base64"));
  assert.equal(await getProductImage("BRV-001", f), img);
  /* PUT berikutnya cukup URL pendek, foto tetap utuh. */
  const s2 = structuredClone(r.state);
  s2.products[0].stock = 9;
  const r2 = await putSharedState({ baseVersion: 1, state: s2 }, f);
  assert.equal(r2.state.products[0].image, r.state.products[0].image);
  assert.equal(await getProductImage("BRV-001", f), img);
  const got = await getSharedState(f);
  assert.ok(!JSON.stringify(got.state).includes("base64"));
});

test("client v28: txNo, canVoid, wipe sesi habis, gabung lokal, SW v28", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("const txNo=tx=>tx.receiptNo||tx.id"));
  assert.ok(app.includes("authState.canVoid===true"));
  assert.ok(app.includes("Hanya pemilik yang boleh membatalkan struk"));
  assert.ok(app.includes("wipeSharedLocal(false)"));
  /* v35: tanpa sesi salinan utama selalu dihapus, pending selamat */
  assert.ok(app.includes("if(knownSharedServer||syncConfigured===true)wipeSharedLocal(false)"));
  assert.ok(app.includes("restorePending(d.user)"));
  assert.ok(app.includes('"local-merge"'));
  assert.ok(app.includes("api\\/product-image\\?"));
  assert.ok(app.includes("const{ cashier,user,voidBy,...rest}=t"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
  assert.ok(read("api/product-image.js").includes("guardLive(req)"));
});
