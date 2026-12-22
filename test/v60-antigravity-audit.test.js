"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { parseTransaction } = require("../lib/parser");
const { aiParseTransaction } = require("../lib/ai-service");
const { copilotTextIssue } = require("../lib/owner-copilot");
const { buildFinanceReport, financeCsv } = require("../lib/finance-report");
const nebius = require("../lib/nebius");
const { putSharedState, cleanState } = require("../lib/turso");

const catalog = { products: [
  { code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:10 },
  { code:"BRV-014", name:"Croissant Mentega", price:22000, stock:5 },
  { code:"BKR-004", name:"Almond Croissant", price:24000, stock:5 },
  { code:"BRV-009", name:"Air Mineral", price:8000, stock:10 },
  { code:"BRV-002", name:"Espresso", price:15000, stock:10 }],
  customers: [{ id:"c1", name:"Maya", type:"Member" }] };

test("v60 parser: item tengah asing dicatat, sisa tetap masuk; frasa pelanggan", () => {
  const d = parseTransaction("2 kopi susu 1 donat 1 espresso", catalog);
  assert.deepEqual(d.items.map(i=>i.code), ["BRV-001","BRV-002"]);
  assert.ok(d.unknown.some(u=>u.includes("donat")));
  const e = parseTransaction("buat Ibu Rina 2 kopi susu", catalog);
  assert.equal(e.customerName, "Ibu Rina");
  assert.equal(e.items[0].qty, 2);
  const f = parseTransaction("americano panas", { products:[
    { code:"A", name:"Americano", price:1, stock:5 }], customers:[] });
  assert.equal(f.items.length, 1);
});

test("v60 AI: item ekstra tanpa bukti dibuang, qty 0/null aman", async () => {
  const reply = obj => ({ ok:true, status:200, json:async()=>({
    model:"m", choices:[{ message:{ content:JSON.stringify(obj) } }] }) });
  const env = { NEBIUS_API_KEY:"x" };
  const d = await aiParseTransaction(
    { text:"satu kroisan", ...catalog },
    { env, fetchImpl:async()=>reply({ customerName:123, items:[
      null, { code:"BRV-014", qty:1 }, { code:"BKR-004", qty:1 },
      { code:"BRV-009", qty:0 }], unknown:[] }) });
  assert.deepEqual(d.items.map(i=>i.code), ["BRV-014"]);
  assert.equal(d.customerName, null);
});

test("v60 copilot: regex menu kurung tidak crash, angka kata ditolak", () => {
  assert.equal(copilotTextIssue("stok aman terkendali",
    ["Kopi (Besar","Matcha +","Roti [Baru"]), null);
  assert.equal(copilotTextIssue("omzet naik dua kali lipat", []),
    "ada-angka-kata");
  assert.equal(copilotTextIssue("omzet ٢ kali", []), "ada-digit");
});

test("v60 finance: total negatif di-clamp, CSV actor tanpa newline", () => {
  const r = buildFinanceReport([{ id:"1", date:"2026-12-22T01:00:00Z",
    customer:"A", method:"QRIS", total:-5000, status:"lunas", items:[] }],
    { from:"2026-12-22", to:"2026-12-22", spanDays:1 });
  assert.equal(r.summary.omzet, 0);
  const csv = financeCsv(r, "Rico\n=cmd");
  assert.ok(!csv.includes("\n=cmd"));
});

test("v60 nebius: extractJSON lewati [1], 429 tidak di-retry", async () => {
  assert.deepEqual(nebius.extractJSON('Catatan [1]: {"a":1}'), { a:1 });
  let calls = 0;
  const r = await nebius.chatJSON({ system:"s", user:"u",
    env:{ NEBIUS_API_KEY:"x" }, retryDelayMs:1,
    fetchImpl:async()=>{ calls++; return { ok:false, status:429,
      json:async()=>({}) }; } });
  assert.equal(r.reason, "http-429");
  assert.equal(calls, 1);
});

test("v60 cleanState: metode bayar allowlist", () => {
  assert.throws(() => cleanState({ products:[], customers:[],
    transactions:[{ id:"1", method:"Bitcoin", items:[] }] }),
    /metode bayar/);
});

/* Fake Turso minimal untuk void-denied. */
function fakeTurso(){
  const db = { meta:null, products:[], customers:[], transactions:[] };
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if(r.type === "close") return { type:"ok", response:{ type:"close" } };
      const { sql, args } = r.stmt, text = i => args[i].value;
      let cols = [], rows = [], affected = 0;
      if(sql.startsWith("SELECT version")){
        cols = ["version","seq","tombstones","updated_at"].map(name=>({name}));
        if(db.meta) rows = [[{type:"integer",value:String(db.meta.version)},
          {type:"integer",value:String(db.meta.seq)},
          {type:"text",value:"{}"},{type:"text",value:""}]];
      } else if(sql.startsWith("SELECT data FROM tillora_products")){
        cols=[{name:"data"}]; rows=db.products.map(d=>[{type:"text",value:d}]);
      } else if(sql.startsWith("SELECT data FROM tillora_customers")){
        cols=[{name:"data"}]; rows=db.customers.map(d=>[{type:"text",value:d}]);
      } else if(sql.startsWith("SELECT data FROM tillora_transactions")){
        cols=[{name:"data"}]; rows=db.transactions.map(d=>[{type:"text",value:d}]);
      } else if(sql.startsWith("INSERT INTO tillora_state")){
        db.meta={version:+text(0),seq:+text(1)}; affected=1;
      } else if(sql.startsWith("DELETE FROM tillora_products")) db.products=[];
      else if(sql.startsWith("DELETE FROM tillora_customers")) db.customers=[];
      else if(sql.startsWith("DELETE FROM tillora_transactions")) db.transactions=[];
      else if(sql.startsWith("INSERT INTO tillora_products")){db.products.push(text(6));affected=1;}
      else if(sql.startsWith("INSERT INTO tillora_customers")){db.customers.push(text(4));affected=1;}
      else if(sql.startsWith("INSERT INTO tillora_transactions")){db.transactions.push(text(6));affected=1;}
      else if(sql.startsWith("UPDATE tillora_state"))
        affected = db.meta && db.meta.version === +text(0) ? 1 : 0;
      return { type:"ok", response:{ type:"execute",
        result:{ cols, rows, affected_row_count:affected } } };
    });
    return { ok:true, status:200, json:async()=>({ results }) };
  };
  return { fetchImpl, env:{ TURSO_DATABASE_URL:"libsql://x.turso.io",
    TURSO_AUTH_TOKEN:"t" } };
}

test("v60 void-denied: field sisa dibuang, stok kenaikan ditarik", async () => {
  const f = fakeTurso();
  const seed = { products:[{ id:"BRV-014", code:"BRV-014",
      name:"Croissant Mentega", price:22000, stock:4 }],
    customers:[], seq:4113,
    transactions:[{ id:"INV-1", date:"2026-12-22T01:00:00Z",
      customer:"A", method:"QRIS", total:22000, subtotal:22000,
      discount:0, status:"lunas",
      items:[{ code:"BRV-014", name:"Croissant Mentega", qty:1, price:22000 }] }] };
  await putSharedState({ baseVersion:0, state:seed }, f);
  const attack = structuredClone(seed);
  attack.products[0].stock = 5; /* naik tanpa stockRestored */
  Object.assign(attack.transactions[0], { status:"void",
    stockRestored:true, voidReason:"x", voidBy:"Kasir" });
  const r = await putSharedState({ baseVersion:1, state:attack },
    { ...f, actor:{ user:"Anwar", role:"cashier" }, requireOwnerVoid:true });
  assert.equal(r.state.transactions[0].status, "lunas");
  assert.equal(r.state.transactions[0].stockRestored, undefined);
  assert.equal(r.state.transactions[0].voidReason, undefined);
  assert.equal(r.state.products[0].stock, 4);
  assert.ok(r.warnings.some(w=>w.type==="void-denied"));
});

test("v60 fail-closed + step-up + logout antrean + SW", () => {
  assert.ok(read("api/state.js").includes("ownerExists = true"));
  assert.ok(read("lib/login-handler.js").includes("db-auth-unavailable"));
  assert.ok(read("api/cashiers.js").includes("konfirmasi-pin"));
  assert.ok(read("public/admin.html").includes("cashier-current-pin"));
  assert.ok(read("public/assets/app.js").includes("pendingKept"));
  assert.ok(read("public/assets/app.js").includes("authState.canVoid=false"));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
