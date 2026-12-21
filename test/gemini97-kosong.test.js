"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { parseTransaction } = require("../lib/parser");
const { aiParseTransaction } = require("../lib/ai-service");
const ai = read("public/assets/ai.js"), css = read("public/assets/styles.css");
const catalog = {
  products: [
    { code:"BKY-005", name:"Almond Croissant", price:28000, stock:0, type:"Bakery" },
    { code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:16, type:"Minuman" }
  ],
  customers: [{ id:"c3", name:"Maya", type:"Member" }]
};

test("Gemini 9.7: stok habis vs menu tak dikenal dibedakan, cart kosong jangan Bayar", () => {
  const d = parseTransaction("Almond Croissant 2, es teh Manis 3 maya", catalog);
  assert.equal(d.items.length, 0);
  assert.ok(d.outOfStock[0].includes("Stok Almond Croissant habis, tidak masuk pesanan"));
  assert.ok(!d.capped.join(" ").includes("maks 0"));
  assert.ok(d.note.includes("Menu ini belum ada di Data:"));
  assert.ok(d.note.includes("Pesanan masih kosong, pilih menu lain yang stoknya ada ya."));
  assert.ok(!d.note.includes("tekan Bayar"));
  const local = require("../public/assets/local-parser").parseTransaction(
    "Almond Croissant 2, es teh Manis 3 maya", catalog);
  assert.equal(local.note, d.note);
});

test("Gemini 9.7: hasil AI live kosong tetap label AI live, bukan fallback lokal", async () => {
  const fetchImpl = async () => ({ ok:true, json: async () => ({
    candidates:[{ content:{ parts:[{ text: JSON.stringify({
      customerName:"Maya", items:[{ code:"BKY-005", qty:2 }],
      unknown:["es teh Manis 3"] }) }] } }],
    usageMetadata:{ totalTokenCount:10 } }) });
  const d = await aiParseTransaction(
    { text:"Almond Croissant 2, es teh Manis 3 maya", ...catalog },
    { env:{ GEMINI_API_KEY:"test" }, fetchImpl });
  assert.equal(d.mode, "gemini-live");
  assert.equal(d.items.length, 0);
  assert.ok(d.outOfStock[0].includes("habis"));
  assert.ok(d.note.includes("Menu ini belum ada di Data:"));
  assert.ok(!d.note.includes("tekan Bayar"));
});

test("Gemini 9.7: label lokal satu wording, heading ikut provider hasil", () => {
  assert.ok(ai.includes(': "Bantuan lokal dipakai · AI server belum berhasil";'));
  assert.ok(!ai.includes("lagi belum terjangkau"));
  assert.ok(ai.includes('setAiHeadings(d.mode==="gemini-live"?"Gemini":d.mode==="nebius-live"?"Nebius":null)'));
  assert.ok(ai.includes('TL.toast(d.outOfStock.join("; ")+". Pilih menu lain ya.",null,"toast-warn")'));
  assert.ok(ai.includes("else if(newItems.length) $ai(\"#pay-btn\").focus();"));
});

test("Gemini 9.7: toast lebar 1-2 baris di bawah heading, SW v16", () => {
  assert.ok(css.includes("top:calc(164px + env(safe-area-inset-top));bottom:auto;width:min(560px,92vw)"));
  assert.ok(css.includes("@media(max-width:1023px){.toast{top:calc(150px + env(safe-area-inset-top))}}"));
  assert.ok(css.includes(".toast span{min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2"));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v16"'));
  assert.equal(read("docs/assets/ai.js"), ai);
});
