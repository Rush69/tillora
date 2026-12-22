"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CASES, runEval } = require("../eval/mini-eval");
const { parseTransaction } = require("../lib/parser");
const { buildCopilotFacts, copilotTextOk } =
  require("../lib/owner-copilot");
const { aiOwnerCopilot } = require("../lib/ai-service");
const { handleOwnerCopilot } = require("../lib/owner-copilot-handler");

const read = rel => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
const RANGE = { from:"2026-12-01", to:"2026-12-22", spanDays:22 };
const STATE = {
  products:[
    { code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:24 },
    { code:"BRV-014", name:"Croissant Mentega", price:22000, stock:2 }],
  transactions:[
    { date:"2026-12-22T03:00:00Z", customer:"Ibu Rina", method:"QRIS",
      cashier:"Anwar", status:"lunas", subtotal:58000, discount:2900,
      total:55100, items:[{ name:"Kopi Susu Gula Aren", qty:2, price:18000 },
        { name:"Croissant Mentega", qty:1, price:22000 }] },
    { date:"2026-12-22T04:00:00Z", customer:"Maya", method:"Tunai",
      cashier:"Rava", status:"void", subtotal:22000, discount:0,
      total:22000, items:[{ name:"Croissant Mentega", qty:1, price:22000 }] }]
};
const reply = content => ({ ok:true, status:200, json:async()=>({
  model:"nvidia/Nemotron-3_5-Lightning",
  choices:[{ message:{ content } }] }) });

test("v51 mini-eval: 36 kasus, lokal persis, harga 0 halusinasi", () => {
  assert.equal(CASES.length, 36);
  const { metrics } = runEval();
  assert.equal(metrics.exactCases, 36);
  assert.equal(metrics.skuPrecision, 1);
  assert.equal(metrics.skuRecall, 1);
  assert.equal(metrics.qtyAccuracy, 1);
  assert.equal(metrics.priceHallucinations, 0);
  assert.ok(metrics.latencyP95Ms < 50);
  const report = read("eval/EVAL-REPORT.md");
  assert.match(report, /36\/36/);
  assert.match(report, /Run live Nebius 22 Des 2026/);
  assert.match(report, /32\/36/);
});

test("v51 parser: kata benda asing bukan menu mirip sebagian", () => {
  const catalog = { products:[
    { code:"BRV-006", name:"Cokelat Panas", price:20000, stock:16 },
    { code:"SNK-001", name:"Kentang Goreng", price:18000, stock:22 },
    { code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:24 }],
    customers:[] };
  const d = parseTransaction("1 donat cokelat, 1 nasi goreng", catalog);
  assert.deepEqual(d.items, []);
  assert.ok(d.unknown.length >= 1);
  const q = parseTransaction("kopi susu dua gelas", catalog);
  assert.deepEqual(q.items.map(i=>[i.code,i.qty]), [["BRV-001",2]]);
});

test("v51 copilot fakta: angka dari data lokal, void di luar omzet", () => {
  const built = buildCopilotFacts(STATE, RANGE);
  const byId = new Map(built.facts.map(f=>[f.id,f.text]));
  assert.match(byId.get("omzet"), /Rp55\.100 · 1 pesanan/);
  assert.match(byId.get("batal"), /1 struk · Rp22\.000/);
  assert.match(byId.get("stok-croissant-mentega"), /Sisa 2 · kritis/);
  assert.equal(copilotTextOk("Omzet naik Rp999.999", built.menuNames), false);
  assert.equal(copilotTextOk("Coba paket Nasi Goreng Spesial", built.menuNames), false);
  assert.equal(copilotTextOk("Restok Croissant Mentega dulu.", built.menuNames), true);
});

test("v51 copilot Nebius: pilih fakta, angka dirender server", async () => {
  const fetchImpl = async () => reply(JSON.stringify({
    summary:"Penjualan ditopang menu kopi dan pembayaran digital.",
    recommendation:"Restok Croissant Mentega sebelum promosi.",
    factIds:["stok-croissant-mentega","fact-ngarang"] }));
  const d = await aiOwnerCopilot(
    { question:"Bagaimana omzet dan stok?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, fetchImpl, retryDelayMs:0,
      logImpl:()=>{} });
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.provider, "Nebius");
  assert.equal(d.readOnly, true);
  assert.deepEqual(d.facts.map(f=>f.id), ["stok-croissant-mentega","silang-terlaris-kritis"]);
  assert.match(d.facts[0].text, /Sisa 2/);
  assert.ok(!d.summary.includes("999"), "angka karangan AI tidak tampil; angka lokal dari server (v55)");
});

test("v51 copilot: AI menulis angka = kalimat diganti lokal, Nebius tetap (v53)", async () => {
  const fetchImpl = async () => reply(JSON.stringify({
    summary:"Omzet kamu Rp999.999.999, mantap!",
    recommendation:"Naikkan harga semua menu.",
    factIds:["omzet"] }));
  const d = await aiOwnerCopilot(
    { question:"Omzet berapa?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, fetchImpl, retryDelayMs:0,
      logImpl:()=>{} });
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.sentenceSource, "lokal");
  assert.ok(!JSON.stringify(d).includes("999"));
  assert.match(d.facts.map(f=>f.text).join(" "), /Rp55\.100/);
});

test("v51 endpoint copilot: kasir 403 tanpa angka, owner 200", async () => {
  const run = async role => {
    let out = null;
    await handleOwnerCopilot(
      { method:"POST", url:"/api/ai/owner-copilot", headers:{} }, {},
      (res, code, obj) => { out = { code, obj }; },
      { checkOrigin:()=>true,
        guardLive:async()=>({ denied:null,
          session:{ user:role==="owner"?"Rico":"Anwar", role } }),
        readBody:async()=>({ question:"Stok apa yang kritis?",
          from:RANGE.from, to:RANGE.to }),
        getSharedState:async()=>({ configured:true, state:STATE }),
        env:{}, fetchImpl:async()=>{ throw new Error("offline"); } });
    return out;
  };
  const cashier = await run("cashier");
  assert.equal(cashier.code, 403);
  assert.equal(cashier.obj.reason, "khusus-pemilik");
  assert.ok(!JSON.stringify(cashier.obj).includes("55"));
  const owner = await run("owner");
  assert.equal(owner.code, 200);
  assert.equal(owner.obj.ok, true);
  assert.match(owner.obj.facts.map(f=>f.text).join(" "), /Sisa 2/);
});

test("v51 UI copilot di Super Admin + SW v51", () => {
  const html = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(html, /OWNER COPILOT/);
  assert.match(html, /id="copilot-q"/);
  assert.match(js, /\/api\/ai\/owner-copilot/);
  assert.match(js, /sessionRole !== "owner"/);
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
  assert.match(read("server.js"), /owner-copilot/);
});

test("v51 fungsi Vercel <=12: AI satu dynamic route, URL sama", async () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes:true })
    .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name))
      : [path.join(dir, e.name)]);
  const fns = walk(path.join(__dirname, "..", "api"))
    .filter(f => f.endsWith(".js"));
  assert.ok(fns.length <= 12, fns.join(","));
  assert.ok(fns.some(f => f.endsWith(path.join("ai", "[action].js"))));
  const aiAction = require("../api/ai/[action]");
  assert.deepEqual(Object.keys(aiAction.ROUTES).sort(),
    ["insight", "owner-copilot", "parse-master",
     "parse-transaction", "transcribe"]);
  const run = async req => {
    const res = { statusCode:0, body:"",
      setHeader(){}, end(b){ this.body = b || ""; } };
    await aiAction(req, res);
    return { code:res.statusCode, obj:JSON.parse(res.body) };
  };
  /* query.action ala runtime Vercel + path URL dua-duanya jalan */
  const byQuery = await run({ method:"GET", headers:{},
    query:{ action:"owner-copilot" } });
  assert.equal(byQuery.code, 405);
  const unknown = await run({ method:"POST", headers:{},
    url:"/api/ai/tidak-ada" });
  assert.equal(unknown.code, 404);
});
