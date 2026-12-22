"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path");
const { buildCopilotFacts, copilotSlots, polishSentence, localCopilotAnswer } =
  require("../lib/owner-copilot");
const { aiOwnerCopilot } = require("../lib/ai-service");
const RANGE = { from:"2026-12-01", to:"2026-12-22", spanDays:22 };
const products = [
  { name:"Kopi Susu Gula Aren", stock:2 },
  ...["Croissant Mentega","Almond Croissant","Cinnamon Roll","Kentang Goreng",
     "Chicken Wings","Espresso"].map(name=>({ name, stock:0 }))];
const STATE = { products, transactions:[
  { date:"2026-12-21T03:00:00Z", method:"qris", cashier:"Anwar", status:"lunas",
    subtotal:110000, discount:10000, total:100000, items:[
      { name:"kopi susu gula aren", qty:5, price:18000 }] },
  { date:"2026-12-22T03:00:00Z", method:"Tunai", cashier:"Rava", status:"lunas",
    subtotal:50000, discount:0, total:50000, items:[
      { name:"Espresso", qty:2, price:15000 }] },
  { date:"2026-12-22T04:00:00Z", method:"qris", cashier:"Anwar", status:"lunas",
    subtotal:50000, discount:0, total:50000, items:[
      { name:"Kentang Goreng", qty:2, price:18000 }] }] };
const reply = c => ({ ok:true, status:200, json:async()=>({
  model:"nvidia/Nemotron-3_5-Lightning",
  choices:[{ message:{ content:c } }] }) });

test("v56 kapitalisasi QRIS + nama menu kanonis", async () => {
  assert.equal(polishSentence("qris dan kopi susu gula aren naik",
    ["Kopi Susu Gula Aren"]), "QRIS dan Kopi Susu Gula Aren naik.");
  const b = buildCopilotFacts(STATE, RANGE);
  assert.ok(b.facts.some(f=>f.label==="Cara bayar QRIS"));
  assert.ok(b.facts.some(f=>/Terlaris #1 · Kopi Susu Gula Aren/.test(f.label)));
  const d = await aiOwnerCopilot(
    { question:"pembayaran qris atau tunai?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, retryDelayMs:0, logImpl:()=>{},
      fetchImpl:async ()=>reply(JSON.stringify({
        factIds:["bayar-qris","omzet"],
        sentence:"qris memimpin untuk kopi susu gula aren" })) });
  assert.equal(d.summary, "QRIS memimpin untuk Kopi Susu Gula Aren.");
  assert.ok(d.facts.every(f=>f.id.startsWith("bayar-")));
});

test("v56 per kasir: tanpa kartu storewide, ada AOV + porsi", async () => {
  const b = buildCopilotFacts(STATE, RANGE);
  assert.deepEqual(copilotSlots("kasir mana paling banyak menjual?", b)
    .every(id=>id.startsWith("kasir-")), true);
  const anwar = b.facts.find(f=>f.id==="kasir-anwar");
  assert.match(anwar.text, /rata-rata Rp75\.000\/pesanan/);
  assert.match(anwar.text, /75,0% omzet/);
  const d = await aiOwnerCopilot(
    { question:"per kasir bagaimana?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, retryDelayMs:0, logImpl:()=>{},
      fetchImpl:async ()=>reply(JSON.stringify({
        factIds:["omzet","item-terjual","kasir-anwar"], sentence:"" })) });
  assert.ok(d.facts.length>0);
  assert.ok(d.facts.every(f=>f.id.startsWith("kasir-")),
    "kartu storewide tidak tampil di jawaban per kasir");
});

test("v56 warning lengkap: stok 0 dulu, semua disebut", () => {
  const b = buildCopilotFacts(STATE, RANGE);
  const slots = copilotSlots("menu laris dan stok restok?", b)
    .filter(id=>id.startsWith("stok-"));
  assert.equal(slots.length, 7, "6 habis + 1 kritis, tanpa potongan");
  const byId = new Map(b.facts.map(f=>[f.id,f]));
  for(const id of slots.slice(0,6)) assert.match(byId.get(id).text, /^Sisa 0 /);
  assert.match(byId.get(slots[6]).text, /^Sisa 2 /);
  const a = localCopilotAnswer("menu laris dan stok restok?", b);
  for(const n of ["Croissant Mentega","Almond Croissant","Cinnamon Roll",
                  "Kentang Goreng","Chicken Wings","Espresso"])
    assert.ok(a.summary.includes(n), n+" disebut di ringkasan");
  assert.ok(a.recommendation.includes("Kopi Susu Gula Aren (sisa 2)"));
  const cross = b.facts.find(f=>f.id==="silang-terlaris-kritis");
  assert.match(cross.text, /Kentang Goreng #2 terlaris, sisa 0/);
  assert.ok(cross.text.indexOf("sisa 0") < cross.text.indexOf("sisa 2"));
});

test("v56 metrik turunan: QRIS %, puncak, diskon %, AOV", () => {
  const b = buildCopilotFacts(STATE, RANGE);
  assert.match(b.facts.find(f=>f.id==="bayar-qris").text, /75,0% omzet/);
  assert.match(b.facts.find(f=>f.id==="bayar-qris").text, /66,7% pesanan/);
  assert.match(b.facts.find(f=>f.id==="diskon").text, /4,8% dari kotor/);
  const peak = b.facts.find(f=>f.id==="hari-terbaik");
  assert.equal(peak.label, "Hari puncak");
  assert.match(peak.text, /22 Des 2026 .*50,0% omzet periode/);
  const a = localCopilotAnswer("omzet periode ini?", b);
  assert.match(a.summary, /diskon Rp10\.000 \(4,8% dari kotor\)/);
  assert.match(a.summary, /^Hari puncak 22 Des 2026 menyumbang Rp100\.000 \(50,0% omzet\)/);
  assert.ok(a.factIds.includes("hari-terbaik"));
});

test("v56 SW v56", () => {
  const read = f => fs.readFileSync(path.join(__dirname,"..",f),"utf8");
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
