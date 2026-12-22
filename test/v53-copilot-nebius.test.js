"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { aiOwnerCopilot } = require("../lib/ai-service");
const RANGE = { from:"2026-12-01", to:"2026-12-22", spanDays:22 };
const STATE = {
  products:[{ code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:2 }],
  transactions:[{ date:"2026-12-22T03:00:00Z", method:"QRIS", cashier:"Anwar",
    status:"lunas", subtotal:36000, discount:0, total:36000,
    items:[{ name:"Kopi Susu Gula Aren", qty:2, price:18000 }] }] };
const reply = content => ({ ok:true, status:200, json:async()=>({
  model:"nvidia/Nemotron-3_5-Lightning",
  choices:[{ message:{ content } }] }) });
const ask = (fetchImpl, logs) => aiOwnerCopilot(
  { question:"Menu apa yang paling laris dan stok apa yang kritis?",
    range:RANGE, state:STATE },
  { env:{ NEBIUS_API_KEY:"test-key" }, fetchImpl, retryDelayMs:0,
    logImpl:(...a)=>logs && logs.push(a) });

test("v53 request mini: id saja, token kecil, thinking mati, temp 0", async () => {
  let body;
  const d = await ask(async (url, init) => { body = JSON.parse(init.body);
    return reply(JSON.stringify({ factIds:["menu-kopi-susu-gula-aren",
      "stok-kopi-susu-gula-aren"],
      sentence:"Penjualan ditopang menu terlaris sementara stoknya kritis." })); });
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.provider, "Nebius");
  assert.equal(d.sentenceSource, "lokal", "v57 pembuka menu deterministik");
  assert.equal(body.temperature, 0);
  assert.equal(body.max_tokens, 160);
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  const user = body.messages[1].content;
  assert.ok(!user.includes("menu-kopi-susu-gula-aren")) /* v60 ID opak */;
  assert.ok(!/Rp|terjual \d|sisa \d/.test(user), "isi fakta berangka tidak dikirim");
  assert.ok(body.messages[0].content.length < 500, "system prompt pendek");
});

test("v53 factIds valid + kalimat melanggar = Nebius, kalimat lokal", async () => {
  let calls = 0; const logs = [];
  const d = await ask(async () => { calls++; return reply(JSON.stringify({
    factIds:["omzet","stok-kopi-susu-gula-aren"],
    sentence:"Kopi Susu Gula Aren terjual 29 dan stok sisa 2." })); }, logs);
  assert.equal(calls, 1, "tidak ada retry validator");
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.provider, "Nebius");
  assert.equal(d.sentenceSource, "lokal");
  assert.match(d.summary, /terlaris \(\d+ terjual/, "insight lokal konkret dari fakta server (v55)");
  assert.deepEqual(d.facts.map(f=>f.id),
    ["menu-kopi-susu-gula-aren","stok-kopi-susu-gula-aren",
     "silang-terlaris-kritis"]);
  assert.equal(logs[0][1].issue, "ringkasan-deterministik");
  assert.ok(!JSON.stringify(logs).includes("Kopi Susu"));
});

test("v53 tanpa kalimat pun Nebius diterima", async () => {
  const d = await ask(async () =>
    reply(JSON.stringify({ factIds:["menu-kopi-susu-gula-aren"] })));
  assert.equal(d.provider, "Nebius");
  assert.equal(d.sentenceSource, "lokal");
});

test("v53 factIds karangan semua = lokal jujur", async () => {
  const d = await ask(async () => reply(JSON.stringify({
    factIds:["ngarang-1"], sentence:"Semua aman terkendali." })));
  assert.equal(d.mode, "fallback-lokal");
  assert.equal(d.reason, "factIds-tidak-valid");
  assert.equal(d.provider, null);
});

test("v53 SW v53 + label kalimat lokal di UI", () => {
  const sw = fs.readFileSync(path.join(__dirname,"..","public","sw.js"),"utf8");
  assert.ok(sw.includes('const CACHE = "tillora-pwa-v65"'));
  const admin = fs.readFileSync(
    path.join(__dirname,"..","public","assets","admin.js"),"utf8");
  assert.ok(admin.includes("kalimat lokal"));
});
