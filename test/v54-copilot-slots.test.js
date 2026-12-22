"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildCopilotFacts, copilotSlots } = require("../lib/owner-copilot");
const { aiOwnerCopilot } = require("../lib/ai-service");
const RANGE = { from:"2026-12-01", to:"2026-12-22", spanDays:22 };
const products = [
  { name:"Kopi Susu Gula Aren", stock:2 }, { name:"Americano", stock:20 },
  { name:"Matcha Latte", stock:20 },
  ...["Croissant Mentega","Almond Croissant","Cinnamon Roll","Kentang Goreng",
     "Chicken Wings","Espresso","Red Velvet Latte"]
    .map(name=>({ name, stock:0 }))];
const STATE = { products, transactions:[{ date:"2026-12-22T03:00:00Z",
  method:"QRIS", cashier:"Anwar", status:"lunas", subtotal:600000,
  discount:0, total:600000, items:[
    { name:"Kopi Susu Gula Aren", qty:29, price:18000 },
    { name:"Americano", qty:5, price:18000 },
    { name:"Matcha Latte", qty:3, price:25000 }] }] };
const Q = "Menu apa yang paling laris dan stok apa yang harus direstok?";
const reply = c => ({ ok:true, status:200, json:async()=>({
  model:"nvidia/Nemotron-3_5-Lightning",
  choices:[{ message:{ content:c } }] }) });

test("v54 slot: top3 + kritis lengkap (v56) + silang, urut deterministik", () => {
  const b = buildCopilotFacts(STATE, RANGE);
  const slots = copilotSlots(Q, b);
  assert.deepEqual(slots.slice(0,3), ["menu-kopi-susu-gula-aren",
    "menu-americano","menu-matcha-latte"]);
  assert.equal(slots.filter(id=>id.startsWith("stok-") &&
    id!=="stok-kritis-lainnya").length, 8);
  assert.ok(!slots.includes("stok-kritis-lainnya"));
  assert.ok(slots.includes("silang-terlaris-kritis"));
  const lain = b.facts.find(f=>f.id==="stok-kritis-lainnya");
  assert.match(lain.text, /^\+3 menu kritis lain:/);
  assert.equal(copilotSlots("menu favorit apa?", b)[0],
    "menu-kopi-susu-gula-aren");
  assert.ok(copilotSlots("omzet berapa?", b).includes("hari-terbaik"));
});

test("v54 Nebius tidak bisa membuang slot / keluar slot", async () => {
  let body;
  const d = await aiOwnerCopilot({ question:Q, range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, retryDelayMs:0,
      logImpl:()=>{}, fetchImpl:async (u,init)=>{ body=JSON.parse(init.body);
        return reply(JSON.stringify({ factIds:["item-terjual","omzet"],
          sentence:"Menu terlaris perlu direstok." })); } });
  /* Pilihan AI semua di luar slot = tidak valid, lokal jujur,
     tapi slot tetap tampil utuh. */
  assert.equal(d.mode, "fallback-lokal");
  assert.ok(d.facts.some(f=>f.id==="menu-kopi-susu-gula-aren"));
  assert.ok(d.facts.some(f=>f.id==="silang-terlaris-kritis"));
  assert.equal(d.warning, true);
  const user = body.messages[1].content;
  assert.ok(!user.includes("item-terjual") && !user.includes("\nomzet"),
    "pool AI hanya slot");
});

test("v54 Nebius memilih dalam slot, slot tetap utuh + amber", async () => {
  const d = await aiOwnerCopilot({ question:Q, range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, retryDelayMs:0,
      logImpl:()=>{}, fetchImpl:async ()=>reply(JSON.stringify({
        factIds:["stok-almond-croissant"],
        sentence:"Menu terlaris stoknya kritis." })) });
  assert.equal(d.provider, "Nebius");
  assert.ok(d.facts.length >= 9);
  assert.equal(d.facts[0].label, "Terlaris #1 · Kopi Susu Gula Aren");
  assert.equal(d.facts[0].text, "29 terjual · Rp522.000");
  assert.ok(d.facts.filter(f=>f.tone==="warning").length >= 6);
  assert.match(d.recommendation, /Restok dulu .*sisa 0.*Kopi Susu Gula Aren \(sisa 2\)/);
});

test("v54 UI textarea 2 baris + amber + SW v54", () => {
  const read = f => fs.readFileSync(path.join(__dirname,"..",f),"utf8");
  assert.match(read("public/admin.html"), /<textarea id="copilot-q" rows="2"/);
  assert.match(read("public/assets/admin.css"), /copilot-fact\.warn.*#FFF4D6/s);
  assert.match(read("public/assets/admin.js"), /d\.warning\?" warn"/);
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
