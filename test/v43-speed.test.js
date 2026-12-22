"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const nebius = require("../lib/nebius");
const gemini = require("../lib/gemini");
const { aiParseTransaction, aiInsight } = require("../lib/ai-service");
const { parseTransaction } = require("../lib/parser");

const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const catalog = {
  products: [
    { id: "BRV-001", code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000, stock: 24 },
    { id: "BRV-014", code: "BRV-014", name: "Croissant Mentega", price: 22000, stock: 1 }],
  customers: [{ id: "CUST-0042", name: "Ibu Rina", type: "Member" }]
};
const SENTENCE = "Dua kopi susu, satu croissants buat Bu Rina.";
const reply = content => ({ ok: true, status: 200, json: async () => ({
  model: "nvidia/Nemotron-3_5-Lightning",
  choices: [{ message: { content } }] }) });

test("v43 thinking OFF + max_tokens parse 500 di setiap panggilan Nebius (termasuk retry)", async () => {
  const bodies = [];
  let n = 0;
  const fetchImpl = async (url, opts) => {
    bodies.push(JSON.parse(opts.body)); n++;
    return reply(n === 1 ? "bukan json" : JSON.stringify({
      customerName: "Bu Rina",
      items: [{ code: "BRV-001", qty: 2 }, { code: "BRV-014", qty: 1 }], unknown: [] }));
  };
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "k" }, fetchImpl, retryDelayMs: 0 });
  assert.equal(d.mode, "nebius-live");
  assert.equal(bodies.length, 2);
  for (const b of bodies)
    assert.deepEqual(b.chat_template_kwargs, { enable_thinking: false });
  assert.equal(bodies[0].max_tokens, 500);
  assert.ok(bodies[1].max_tokens <= 700);
});

test("v43 insight max_tokens 700, thinking tetap OFF", async () => {
  const bodies = [];
  const fetchImpl = async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return reply(JSON.stringify({ insights: [
      { title: "Menu paling laris", body: "Kopi Susu Gula Aren (2 terjual). Jaga stoknya." },
      { title: "Stok mulai habis", body: "Croissant Mentega sisa 1 (kritis)." },
      { title: "Ide promo", body: "Tahan dulu promo paket, isi stok dulu." }] }));
  };
  await aiInsight({ transactions: [], products: catalog.products },
    { env: { NEBIUS_API_KEY: "k" }, fetchImpl, retryDelayMs: 0 });
  assert.equal(bodies[0].max_tokens, 700);
  assert.deepEqual(bodies[0].chat_template_kwargs, { enable_thinking: false });
});

test("v43 timeout 8 dtk lantai, anggaran total 12 dtk, Gemini cadangan 8 dtk", () => {
  assert.equal(nebius.config({}).timeoutMs, 8000);
  assert.equal(nebius.config({ NEBIUS_TIMEOUT_MS: "3000" }).timeoutMs, 8000);
  assert.equal(nebius.config({ NEBIUS_TIMEOUT_MS: "60000" }).timeoutMs, 12000);
  assert.equal(nebius.TOTAL_BUDGET_MS, 12000);
  assert.equal(gemini.config({}).timeoutMs, 8000);
});

test("v43 timeout TIDAK di-retry: langsung cadangan, kasir tidak menunggu 2x", async () => {
  let calls = 0;
  const hang = (url, opts) => new Promise((_, reject) => {
    calls++;
    opts.signal.addEventListener("abort", () => {
      const e = new Error("aborted"); e.name = "AbortError"; reject(e);
    });
  });
  /* env timeout lantai 8 dtk terlalu lama untuk tes: pakai fetch yang
     langsung abort seolah timeout, pastikan satu panggilan saja. */
  const instantTimeout = async () => {
    calls++;
    const e = new Error("aborted"); e.name = "AbortError"; throw e;
  };
  const r = await nebius.chatJSON({ system: "s", user: "u",
    env: { NEBIUS_API_KEY: "k" }, fetchImpl: instantTimeout, retryDelayMs: 0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "timeout");
  assert.equal(r.attempts, 1);
  assert.equal(calls, 1);
  void hang;
});

test("v43 qty: minta 1 stok 1 tidak ada peringatan, walau AI mengarang qty 2 / dobel", async () => {
  /* AI qty 2 padahal kalimat eksplisit satu + stok 1. */
  const fetchImpl = async () => reply(JSON.stringify({
    customerName: "Bu Rina",
    items: [{ code: "BRV-001", qty: 2 }, { code: "BRV-014", qty: 2 },
            { code: "BRV-014", qty: 1 }], unknown: [] }));
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "k" }, fetchImpl, retryDelayMs: 0 });
  assert.deepEqual(d.items.map(i => [i.code, i.qty]),
    [["BRV-001", 2], ["BRV-014", 1]]);
  assert.deepEqual(d.capped, []);
  assert.ok(!/disesuaikan stok/.test(d.note), d.note);
  /* Parser lokal plural croissants dikenali, qty 1 = stok 1, tanpa capped. */
  const local = parseTransaction(SENTENCE, catalog);
  assert.deepEqual(local.items.map(i => [i.code, i.qty]),
    [["BRV-001", 2], ["BRV-014", 1]]);
  assert.deepEqual(local.capped, []);
  assert.deepEqual(local.unknown, []);
});

test("v43 qty: minta melebihi stok tetap diperingatkan", async () => {
  const fetchImpl = async () => reply(JSON.stringify({
    customerName: null, items: [{ code: "BRV-014", qty: 5 }], unknown: [] }));
  const d = await aiParseTransaction(
    { text: "lima croissant", products: catalog.products, customers: [] },
    { env: { NEBIUS_API_KEY: "k" }, fetchImpl, retryDelayMs: 0 });
  assert.equal(d.items[0].qty, 1);
  assert.ok(d.capped.some(m => /disesuaikan stok, dibatasi stok maks 1/.test(m)),
    JSON.stringify(d.capped));
});

test("v43 UI: timer detik + tombol Batalkan + dedupe entri dobel, SW v43", () => {
  const ai = read("public/assets/ai.js");
  const html = read("public/index.html");
  assert.ok(ai.includes('"Lagi membaca pesanan… "'));
  assert.ok(ai.includes('" dtk"'));
  assert.ok(ai.includes("setInterval(tickParse, 250)"));
  assert.ok(ai.includes("parseCtrl.abort()"));
  assert.ok(ai.includes('"Parse dibatalkan. Pesanan belum berubah'));
  assert.ok(ai.includes('if(e && e.name === "AbortError") throw e;'));
  assert.ok(ai.includes("dedupedItems"));
  assert.ok(ai.includes("dup.qty = Math.max(dup.qty, it.qty)"));
  assert.ok(html.includes('id="ai-tx-cancel"'));
  assert.ok(html.includes(">Batalkan</button>"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
});
