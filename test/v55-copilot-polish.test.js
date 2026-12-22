"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildCopilotFacts, copilotSlots, polishSentence, localCopilotAnswer } =
  require("../lib/owner-copilot");
const { aiOwnerCopilot } = require("../lib/ai-service");
const RANGE = { from:"2026-12-01", to:"2026-12-22", spanDays:22 };
const products = [
  { name:"Kopi Susu Gula Aren", stock:2 }, { name:"Americano", stock:20 },
  ...["Croissant Mentega","Almond Croissant","Cinnamon Roll","Kentang Goreng",
     "Chicken Wings","Espresso"].map(name=>({ name, stock:0 }))];
const STATE = { products, transactions:[{ date:"2026-12-22T03:00:00Z",
  method:"QRIS", cashier:"Anwar", status:"lunas", subtotal:600000,
  discount:0, total:600000, items:[
    { name:"Kopi Susu Gula Aren", qty:29, price:18000 },
    { name:"Americano", qty:5, price:18000 }] }] };
const reply = c => ({ ok:true, status:200, json:async()=>({
  model:"nvidia/Nemotron-3_5-Lightning",
  choices:[{ message:{ content:c } }] }) });

test("v55 polishSentence kapital + titik akhir", () => {
  assert.equal(polishSentence("menu terlaris perlu direstok"),
    "Menu terlaris perlu direstok.");
  assert.equal(polishSentence("  stok   aman! "), "Stok aman!");
  assert.equal(polishSentence(""), "");
});

test("v55 kalimat AI dipoles sebelum tampil", async () => {
  const d = await aiOwnerCopilot(
    { question:"omzet berapa?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, retryDelayMs:0, logImpl:()=>{},
      fetchImpl:async ()=>reply(JSON.stringify({ factIds:["omzet"],
        sentence:"omzet periode ini sehat" })) });
  assert.match(d.summary, /^Hari puncak 22 Des 2026/);
  assert.equal(d.warning, false, "omzet bukan konteks stok: tanpa alarm");
  assert.match(d.recommendation, /Restok dulu/);
});

test("v55 insight lokal konkret + warning hanya konteks stok/menu", () => {
  const b = buildCopilotFacts(STATE, RANGE);
  const stok = localCopilotAnswer("menu laris dan stok restok?", b);
  assert.match(stok.summary, /Kopi Susu Gula Aren terlaris \(29 terjual/);
  assert.match(stok.summary, /6 menu stoknya habis/);
  assert.equal(stok.warning, true);
  const omzet = localCopilotAnswer("omzet berapa?", b);
  assert.match(omzet.summary, /^Hari puncak 22 Des 2026 .*omzet Rp600\.000 dari 1 pesanan/);
  assert.equal(omzet.warning, false);
  assert.match(omzet.recommendation, /Restok dulu/);
  const kasir = localCopilotAnswer("per kasir bagaimana?", b);
  assert.match(kasir.summary, /Anwar/);
  assert.equal(kasir.warning, false);
});

test("v55 stok kritis lengkap: nol dulu (v56)", () => {
  const b = buildCopilotFacts(STATE, RANGE);
  const slots = copilotSlots("stok apa yang direstok?", b)
    .filter(id=>id.startsWith("stok-") && id!=="stok-kritis-lainnya" &&
      id!=="silang-terlaris-kritis");
  assert.equal(slots.length, 7);
  const byId = new Map(b.facts.map(f=>[f.id,f]));
  for(const id of slots.slice(0,6)) assert.match(byId.get(id).text, /^Sisa 0 /);
  assert.equal(slots[6], "stok-kopi-susu-gula-aren",
    "sisa 2 terakhir, sesudah yang habis");
});

test("v55 metadata transaksi 2 baris + SW v55", () => {
  const read = f => fs.readFileSync(path.join(__dirname,"..",f),"utf8");
  const js = read("public/assets/admin.js");
  assert.equal((js.match(/class="tx-line"/g)||[]).length, 2);
  assert.match(read("public/assets/admin.css"),
    /\.tx-line\{[^}]*white-space:nowrap/);
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
