"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const nebius = require("../lib/nebius");
const { aiParseTransaction } = require("../lib/ai-service");

const catalog = {
  products: [
    { id: "BRV-001", code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000, stock: 24 },
    { id: "BRV-014", code: "BRV-014", name: "Croissant Mentega", price: 22000, stock: 4 }],
  customers: [{ id: "CUST-0042", name: "Ibu Rina", type: "Member" }]
};
const SENTENCE = "Dua kopi susu, satu kroisan buat Bu Rina.";
const GOOD = JSON.stringify({ customerName: "Bu Rina",
  items: [{ code: "BRV-001", qty: 2 }, { code: "BRV-014", qty: 1 }], unknown: [] });
const reply = content => ({ ok: true, status: 200, json: async () => ({
  model: "nvidia/Nemotron-3_5-Lightning",
  choices: [{ message: { content } }] }) });

test("v41 ekstrak JSON: fence, prosa, koma ekor, kurung di string", () => {
  assert.deepEqual(nebius.extractJSON("```json\n{\"a\":1}\n```"), { a: 1 });
  assert.deepEqual(nebius.extractJSON('Berikut hasilnya: {"a":2} semoga membantu'), { a: 2 });
  assert.deepEqual(nebius.extractJSON('{"items":[{"code":"BRV-001","qty":2,}],"unknown":[],}'),
    { items: [{ code: "BRV-001", qty: 2 }], unknown: [] });
  assert.deepEqual(nebius.extractJSON('prosa {"note":"kurung } di string","a":3} ekor'),
    { note: "kurung } di string", a: 3 });
  assert.equal(nebius.extractJSON("tidak ada json sama sekali"), null);
  assert.equal(nebius.extractJSON(""), null);
});

test("v41 Nebius bad-json lalu retry sukses: tetap Nebius, bukan Gemini", async () => {
  const urls = [], bodies = [], logs = [];
  let n = 0;
  const fetchImpl = async (url, opts) => {
    urls.push(String(url)); bodies.push(JSON.parse(opts.body)); n++;
    if (String(url).includes("generativelanguage"))
      return { ok: true, status: 200, json: async () => ({
        candidates: [{ content: { parts: [{ text: GOOD }] } }] }) };
    return reply(n === 1 ? "Maaf, saya tidak bisa menjawab dalam JSON." : GOOD);
  };
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "test-key", GEMINI_API_KEY: "test-key" },
      fetchImpl, retryDelayMs: 0, logImpl: (...a) => logs.push(a) });
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.provider, "Nebius");
  assert.deepEqual(d.items.map(i => [i.code, i.qty]), [["BRV-001", 2], ["BRV-014", 1]]);
  assert.equal(urls.filter(u => u.includes("tokenfactory")).length, 2);
  assert.ok(!urls.some(u => u.includes("generativelanguage")), urls.join());
  assert.equal(bodies[0].temperature, 0);
  assert.equal(bodies[0].max_tokens, 500);
  assert.match(bodies[1].messages[1].content, /HANYA JSON valid/);
  assert.deepEqual(logs, []); // retry sukses = tidak ada log gagal
});

test("v41 Nebius JSON berprosa langsung lolos tanpa retry", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return reply("Berikut pesananmu:\n" + GOOD + "\nCek lagi ya."); };
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "test-key" }, fetchImpl, retryDelayMs: 0 });
  assert.equal(d.mode, "nebius-live");
  assert.equal(calls, 1);
  assert.deepEqual(d.unknown, []);
});

test("v41 retry hanya sesaat: 503 di-retry, 401 tidak, alasan tercatat", async () => {
  let n = 0;
  const flaky = async () => (++n === 1
    ? { ok: false, status: 503, json: async () => ({}) } : reply(GOOD));
  const r = await nebius.chatJSON({ system: "s", user: "u",
    env: { NEBIUS_API_KEY: "k" }, fetchImpl: flaky, retryDelayMs: 0 });
  assert.equal(r.ok, true); assert.equal(r.attempts, 2); assert.equal(r.firstReason, "http-503");

  n = 0;
  const denied = async () => { n++; return { ok: false, status: 401, json: async () => ({}) }; };
  const r2 = await nebius.chatJSON({ system: "s", user: "u",
    env: { NEBIUS_API_KEY: "k" }, fetchImpl: denied, retryDelayMs: 0 });
  assert.equal(r2.ok, false); assert.equal(r2.reason, "http-401"); assert.equal(n, 1);

  /* v43: timeout lantai 8 detik walau env minta lebih kecil. */
  assert.equal(nebius.config({}).timeoutMs, 8000);
  assert.equal(nebius.config({ NEBIUS_TIMEOUT_MS: "3000" }).timeoutMs, 8000);
});

test("v41 Nebius gagal total: log alasan server saja, meta cadangan jujur", async () => {
  const logs = [];
  const fetchImpl = async (url) => String(url).includes("generativelanguage")
    ? { ok: true, status: 200, json: async () => ({
        candidates: [{ content: { parts: [{ text: GOOD }] } }] }) }
    : { ok: false, status: 500, json: async () => ({}) };
  const d = await aiParseTransaction(
    { text: SENTENCE, products: catalog.products, customers: catalog.customers },
    { env: { NEBIUS_API_KEY: "test-key", GEMINI_API_KEY: "test-key" },
      fetchImpl, retryDelayMs: 0, logImpl: (...a) => logs.push(a) });
  assert.equal(d.mode, "gemini-live");
  assert.equal(d.provider, "Gemini");
  assert.equal(logs.length, 1);
  assert.equal(logs[0][1].provider, "Nebius");
  assert.equal(logs[0][1].reason, "http-500");
  assert.equal(logs[0][1].attempts, 2);
  const logged = JSON.stringify(logs);
  assert.ok(!logged.includes("kroisan") && !logged.includes("Rina") &&
            !logged.includes("test-key"), logged);
});

test("v41 UI meta: Parse terakhir, bukan provider utama; badge health tetap", () => {
  const ai = fs.readFileSync(path.join(__dirname, "../public/assets/ai.js"), "utf8");
  assert.ok(ai.includes('"Parse terakhir: Nebius"'));
  assert.ok(ai.includes('"Parse terakhir: Gemini (cadangan)"'));
  assert.ok(ai.includes('"Parse terakhir: lokal'));
  assert.ok(!ai.includes('"AI Gemini tersambung"'));
  assert.ok(!ai.includes('"AI Nebius tersambung"')); // meta; badge pakai "✦ AI "+provider
  assert.ok(ai.includes('el.textContent = provider ? "✦ AI "+provider+" tersambung"'));
  assert.ok(ai.includes('" \\u00b7 Transkrip suara: "+lastVoiceProvider'));
  const sw = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  assert.ok(sw.includes("tillora-pwa-v65"));
});
