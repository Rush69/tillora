"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parseTransaction } = require("../lib/parser");
const localParser = require("../public/assets/local-parser");
const { aiParseTransaction, aiTranscribe, health } = require("../lib/ai-service");

const catalog = {
  products: [
    { id: "BRV-001", code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000, stock: 24 },
    { id: "BRV-014", code: "BRV-014", name: "Croissant Mentega", price: 22000, stock: 4 }],
  customers: [{ id: "CUST-0042", name: "Ibu Rina", type: "Member" }]
};
const SENTENCE = "Dua kopi susu, satu kroisan buat Bu Rina.";

test("v39 suara: kalimat persis Rico -> cart benar, tanpa unknown palsu", () => {
  for (const parse of [parseTransaction, localParser.parseTransaction]) {
    const d = parse(SENTENCE, catalog);
    assert.deepEqual(d.items.map(i => [i.code, i.qty]), [["BRV-001", 2], ["BRV-014", 1]]);
    assert.deepEqual(d.unknown, []);
    assert.equal(d.customer.name, "Ibu Rina");
    const subtotal = d.items.reduce((a, i) => a + i.qty * i.price, 0);
    assert.equal(subtotal, 58000);
    assert.equal(Math.round(subtotal * 0.95), 55100);
  }
  for (const alias of ["kroasan", "croisan", "kroissant"]) {
    const d = parseTransaction(`satu ${alias}`, catalog);
    assert.deepEqual(d.items.map(i => i.code), ["BRV-014"], alias);
    assert.deepEqual(d.unknown, [], alias);
  }
});

test("v39 AI unknown 'satu kroisan' didedupe terhadap keranjang", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({
    model: "nvidia/Nemotron-3_5-Lightning",
    choices: [{ message: { content: JSON.stringify({
      customerName: "Bu Rina",
      items: [{ code: "BRV-001", qty: 2 }, { code: "BRV-014", qty: 1 }],
      unknown: ["satu kroisan", "donat"] }) } }] }) });
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "test-key" }, fetchImpl });
  assert.equal(d.mode, "nebius-live");
  assert.deepEqual(d.items.map(i => [i.code, i.qty]), [["BRV-001", 2], ["BRV-014", 1]]);
  assert.deepEqual(d.unknown, ["donat"]); // kroisan dibuang, asing asli tetap
  assert.ok(!/kroisan/.test(d.note), d.note);
});

test("v39 transkrip: Gemini duluan, provider jujur, bukan Nebius", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (String(url).includes("generativelanguage"))
      return { ok: true, status: 200, json: async () => ({
        candidates: [{ content: { parts: [{ text: SENTENCE }] } }] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const d = await aiTranscribe(
    { audioBase64: Buffer.from("fake").toString("base64"), mimeType: "audio/webm" },
    { env: { NEBIUS_API_KEY: "test-key", GEMINI_API_KEY: "test-key" }, fetchImpl });
  assert.equal(d.ok, true);
  assert.equal(d.provider, "Gemini");
  assert.match(d.note, /Transkrip suara: Gemini/);
  assert.ok(!urls.some(u => String(u).includes("tokenfactory")), urls.join());
  const h = health({ NEBIUS_API_KEY: "x", GEMINI_API_KEY: "y" });
  assert.equal(h.aiMode, "nebius-live");
  assert.equal(h.voiceProvider, "Gemini");
});

test("v39 UI: transkrip/parse tidak membalik heading-badge health", () => {
  const ai = fs.readFileSync(path.join(__dirname, "../public/assets/ai.js"), "utf8");
  const core = fs.readFileSync(path.join(__dirname, "../public/assets/voice-core.js"), "utf8");
  assert.ok(core.includes("Transkrip suara: "));
  assert.ok(core.includes("Isi pesanan: AI "));
  assert.ok(ai.includes("unknownOutsideCart(d.unknown, newItems)"));
  // setAiHeadings hanya dari refreshAiMode (health), bukan parse/insight/voice
  const calls = ai.match(/setAiHeadings\(/g) || [];
  assert.equal(calls.length, 2); // definisi + refreshAiMode
  assert.ok(!ai.includes('setAiHeadings("Gemini")'));
  assert.ok(!ai.includes('setAiHeadings("Nebius")'));
  const sw = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  assert.ok(sw.includes("tillora-pwa-v65"));
});
