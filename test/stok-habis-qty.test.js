"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { parseTransaction } = require("../lib/parser.js");
const browserParser = require("../public/assets/local-parser.js");
const { aiParseTransaction } = require("../lib/ai-service.js");

const catalog = {
  products: [
    { code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000, stock: 12, type: "Minuman" },
    { code: "BKR-002", name: "Cinnamon Roll", price: 24000, stock: 0, type: "Bakery" }
  ],
  customers: [{ id: "CUST-0046", name: "Maya", type: "Member" }]
};

test("qty di belakang nama: kopi susu 2 tetap 2, cinnamon habis terflag", () => {
  for (const parse of [parseTransaction, browserParser.parseTransaction]) {
    const d = parse("Cinnamon roll 3, kopi susu 2 maya", catalog);
    assert.deepEqual(d.items.map(i => [i.code, i.qty]), [["BRV-001", 2]]);
    assert.ok(d.outOfStock.some(m => m.includes("Stok Cinnamon Roll habis")), d.outOfStock);
    assert.equal(d.customer.name, "Maya");
  }
});

test("Gemini salah qty 1 dikoreksi qty eksplisit kalimat", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify({
      customerName: "Maya", items: [{ code: "BRV-001", qty: 1 }], unknown: [] }) }] } }],
    usageMetadata: {} }) });
  const d = await aiParseTransaction(
    { text: "Cinnamon roll 3, kopi susu 2 maya", ...catalog },
    { env: { GEMINI_API_KEY: "test" }, fetchImpl });
  assert.equal(d.mode, "gemini-live");
  assert.deepEqual(d.items.map(i => [i.code, i.qty]), [["BRV-001", 2]]);
  assert.ok(d.outOfStock.some(m => m.includes("Cinnamon Roll habis")));
});

test("toast amber habis tidak tertimpa sukses, label Gemini tidak jadi lokal", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("(d.outOfStock && d.outOfStock.length)"));
  assert.ok(ai.includes('TL.toast(warnMsgs.join("; ") + "." + (masuk ? " "+masuk+"." : ""),null,"toast-warn")'));
  assert.ok(ai.includes('"AI "+currentAiProvider+" tersambung · dicek lokal"'));
  assert.ok(ai.includes('setAiHeadings(d.mode==="gemini-live"?"Gemini":d.mode==="nebius-live"?"Nebius":currentAiProvider)'));
});

test("harga raw duplikat hilang, unit @Rp tetap bisa diedit, SW v18", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes('class="unit-price price-edit num"'));
  assert.ok(app.includes('value="@${rp(i.price)}"'));
  assert.ok(!app.includes('type="number" min="0" step="500" value="${i.price}"'));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v18"'));
});
