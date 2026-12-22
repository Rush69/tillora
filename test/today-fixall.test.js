"use strict";
/* Regresi audit Today v23 (21 Des 2026): semua sisa temuan. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const { cleanState, mergeStates, putSharedState } = require("../lib/turso");
const { publicHealth, aiParseTransaction } = require("../lib/ai-service");

test("PIN per kasir: nama wajib cocok PIN sendiri, PIN bersama tidak membuka nama lain", () => {
  const env = { TILLORA_PIN: "bersama", TILLORA_CASHIERS: "Rico:111111,Sari:222222" };
  assert.equal(auth.checkCashier("Rico", "111111", env), "Rico");
  assert.equal(auth.checkCashier("rico", "111111", env), "Rico");
  assert.equal(auth.checkCashier("Rico", "222222", env), null);
  assert.equal(auth.checkCashier("Bebas", "bersama", env), null);
  assert.equal(auth.checkCashier("Sari", "bersama", env), null);
  /* fallback lama tanpa daftar kasir tetap jalan */
  assert.equal(auth.checkCashier("kasir", "bersama", { TILLORA_PIN: "bersama" }), "kasir");
  assert.equal(auth.pinConfigured({ TILLORA_CASHIERS: "Rico:111111" }), true);
});

test("rate limit login: 8 gagal dikunci, sukses mereset", () => {
  const ip = "203.0.113.9", user = "UjiRate";
  for (let i = 0; i < 8; i++) auth.noteLoginFail(ip, user);
  assert.equal(auth.loginThrottled(ip, user), true);
  assert.equal(auth.loginThrottled(ip, "OrangLain"), false);
  auth.noteLoginOk(ip, user);
  assert.equal(auth.loginThrottled(ip, user), false);
});

test("merge: void selalu menang walau salinan lunas lebih baru; stok dari cap stok terbaru", () => {
  const server = { products: [{ id: "A", name: "Kopi", stock: 0,
      _updatedAt: "2026-12-21T10:00:00Z", _stockUpdatedAt: "2026-12-21T10:00:00Z" }],
    customers: [], transactions: [{ id: "INV-1", status: "void",
      _updatedAt: "2026-12-21T10:00:00Z" }], seq: 4113, tombstones: {} };
  const stale = { products: [{ id: "A", name: "Kopi Enak", stock: 9,
      _updatedAt: "2026-12-21T11:00:00Z", _stockUpdatedAt: "2026-12-21T09:00:00Z" }],
    customers: [], transactions: [{ id: "INV-1", status: "lunas",
      _updatedAt: "2026-12-21T11:00:00Z" }], seq: 4113, tombstones: {} };
  const m = mergeStates(server, stale);
  assert.equal(m.transactions[0].status, "void");
  assert.equal(m.products[0].name, "Kopi Enak"); /* edit nama baru menang */
  assert.equal(m.products[0].stock, 0); /* stok terjual tidak hidup lagi */
});

test("cleanState: foto data URI besar/asing dibuang, qty/total tidak valid ditolak", () => {
  const big = "data:image/jpeg;base64," + "A".repeat(130000);
  const s = cleanState({ products: [
      { id: "A", image: big }, { id: "B", image: "data:text/html;base64,PHNjcmlwdD4=" },
      { id: "C", image: "data:image/jpeg;base64,/9j/abc" }],
    customers: [], transactions: [], seq: 4113 });
  assert.equal(s.products[0].image, "");
  assert.equal(s.products[1].image, "");
  assert.ok(s.products[2].image.startsWith("data:image/jpeg"));
  assert.throws(() => cleanState({ products: [], customers: [],
    transactions: [{ id: "X", items: [{ code: "A", qty: 0 }] }] }), /qty/);
  assert.throws(() => cleanState({ products: [], customers: [],
    transactions: [{ id: "X", total: -5 }] }), /total/);
});

/* Fake Turso minimal untuk putSharedState. */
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
const baseState = () => ({ products: [{ id: "A", code: "A", name: "Kopi", stock: 1, price: 1000 }],
  customers: [], transactions: [], seq: 4113, tombstones: { products: [], customers: [], transactions: [] } });

test("server: tulis basi 409, idempotency dedupe, konflik stok ditandai + serverSeq", async () => {
  const f = fakeTurso();
  const put1 = await putSharedState({ baseVersion: 0, state: baseState() }, f);
  assert.equal(put1.version, 1);
  /* basi ditolak, bukan digabung diam-diam */
  const stale = await putSharedState({ baseVersion: 0, state: baseState() }, f);
  assert.equal(stale.conflict, true); assert.equal(stale.version, 1);
  /* jual 3 padahal stok server 1: tercatat tapi ditandai + warning */
  const sell = baseState();
  sell.products[0].stock = 0;
  sell.transactions.push({ id: "INV-4114-AAAA", idempotencyKey: "key-1",
    date: "2026-12-21T01:00:00Z", customer: "Umum", method: "Tunai",
    items: [{ code: "A", name: "Kopi", qty: 3, price: 1000 }],
    total: 3000, status: "lunas" });
  const put2 = await putSharedState({ baseVersion: 1, state: sell }, f);
  assert.equal(put2.ok, true);
  assert.equal(put2.state.transactions[0].stockConflict, true);
  assert.ok(put2.state.transactions[0].serverSeq > 4113);
  assert.equal(put2.warnings[0].type, "stock-conflict");
  /* kirim ulang kunci sama, id beda: tidak menggandakan struk */
  const dupe = structuredClone(put2.state);
  dupe.transactions.push({ id: "INV-4115-BBBB", idempotencyKey: "key-1",
    date: "2026-12-21T01:01:00Z", customer: "Umum", method: "Tunai",
    items: [{ code: "A", name: "Kopi", qty: 3, price: 1000 }],
    total: 3000, status: "lunas" });
  const put3 = await putSharedState({ baseVersion: 2, state: dupe }, f);
  assert.equal(put3.state.transactions.length, 1);
  assert.equal(put3.warnings[0].type, "duplicate-receipt");
});

test("health publik tanpa aiMode; CORS dibatasi; HTML no-cache", () => {
  assert.deepEqual(Object.keys(publicHealth({}, false)).sort(),
    ["app", "dbConfigured", "ok", "pinConfigured"]);
  const vj = read("vercel.json");
  assert.ok(vj.includes('"Access-Control-Allow-Origin"'));
  assert.ok(!vj.includes('"value": "*"'));
  assert.ok(vj.includes("no-cache, must-revalidate"));
  assert.ok(vj.includes("Cross-Origin-Resource-Policy"));
  const sw = read("public/sw.js");
  assert.ok(sw.includes('cache: "no-cache"'));
  assert.ok(sw.includes("content-security-policy"));
});

test("privasi AI: nama/HP pelanggan + foto tidak diteruskan ke provider", async () => {
  let sent = "";
  const fetchImpl = async (url, init) => {
    sent = init.body;
    return { ok: true, status: 200, json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(
        { customerName: null, items: [{ code: "BRV-001", qty: 1 }], unknown: [] }) }] } }],
      modelVersion: "gemini-2.5-flash" }) };
  };
  const d = await aiParseTransaction({
    text: "1 kopi susu buat Maya",
    products: [{ code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000,
      stock: 10, image: "data:image/jpeg;base64,RAHASIAFOTO" }],
    customers: [{ id: "CUST-1", name: "Maya", type: "Member",
      code: "0819-RAHASIA", address: "Jalan Rahasia" }]
  }, { env: { GEMINI_API_KEY: "test-key" }, fetchImpl });
  assert.ok(!sent.includes("0819-RAHASIA"), "HP tidak ke provider");
  assert.ok(!sent.includes("Jalan Rahasia"), "alamat tidak ke provider");
  assert.ok(!sent.includes("RAHASIAFOTO"), "foto tidak ke provider");
  assert.ok(!sent.includes("CUST-1|Maya"), "daftar pelanggan tidak ke provider");
  assert.equal(d.customer.name, "Maya"); /* cocok via parser lokal */
});

test("client: hapus master+urungkan, wipe logout, idle lock, blokir lokal, refresh laporan, pay guard", () => {
  const app = read("public/assets/app.js"), html = read("public/index.html");
  for (const frag of ["data-delete=", "master-delete-btn",
      "removeTombstone(listKey,id)",
      "function wipeSharedLocal(keepDraft)", "15*60*1000",
      "knownSharedServer", "Mode lokal dimatikan di perangkat ini",
      "mergeShared(d.state,sharedState())", "res.status===409",
      "let payBusy=false", "idempotencyKey:S.draft.paymentKey",
      "Belum sinkron", "Konflik stok server", "touchStock",
      "Math.min(320,side)"])
    assert.ok(app.includes(frag), frag);
  assert.ok(html.includes('id="report-refresh"'));
  assert.ok(!app.includes("if(S.user)enter();"), "tidak auto-masuk dari user tersimpan");
  assert.equal(read("docs/assets/app.js"), app);
});
