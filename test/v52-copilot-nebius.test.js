"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { copilotTextIssue } = require("../lib/owner-copilot");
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

test("v52 issue validator bernama, bukan boolean buram", () => {
  assert.equal(copilotTextIssue("Terjual 12 porsi.", []), "ada-digit");
  assert.equal(copilotTextIssue("Restok Sekarang Juga.", []), "frasa-kapital");
  assert.equal(copilotTextIssue("", []), "kosong");
  assert.equal(copilotTextIssue("Stok menu terlaris sudah kritis.", []), null);
});

test("v52 copilot: kalimat melanggar, factIds valid = Nebius (v53)", async () => {
  const prompts = [], logs = [];
  let calls = 0;
  const fetchImpl = async (url, init) => {
    prompts.push(JSON.parse(init.body).messages);
    calls++;
    return reply(JSON.stringify(calls === 1
      ? { summary:"Kopi Susu Gula Aren terjual 2, stok sisa 2.",
          recommendation:"Restok Sekarang Juga.", factIds:["menu-kopi-susu-gula-aren"] }
      : { summary:"Penjualan ditopang menu terlaris sementara stoknya kritis.",
          recommendation:"Restok menu yang stoknya kritis sebelum promosi.",
          factIds:["omzet","stok-kopi-susu-gula-aren"] }));
  };
  const d = await aiOwnerCopilot(
    { question:"Menu apa yang paling laris dan stok apa yang kritis?",
      range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, fetchImpl, retryDelayMs:0,
      logImpl:(...a)=>logs.push(a) });
  assert.equal(calls, 1);
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.provider, "Nebius");
  assert.equal(d.sentenceSource, "lokal");
  assert.ok(!d.summary.includes("999"), "angka karangan AI tidak tampil; angka lokal dari server (v55)");
  assert.match(prompts[0][0].content, /tanpa angka/);
  assert.ok(!prompts[0][1].content.includes("Menu katalog"));
  assert.equal(logs.length, 1);
  assert.equal(logs[0][1].issue, "ringkasan-deterministik");
  assert.ok(!JSON.stringify(logs).includes("Kopi Susu"));
});

test("v52 copilot: kalimat melanggar tidak menggagalkan Nebius (v53)", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return reply(JSON.stringify({
    summary:"Omzet Rp999.999 mantap.", recommendation:"Naikkan harga.",
    factIds:["omzet"] })); };
  const d = await aiOwnerCopilot(
    { question:"Omzet berapa?", range:RANGE, state:STATE },
    { env:{ NEBIUS_API_KEY:"test-key" }, fetchImpl, retryDelayMs:0,
      logImpl:()=>{} });
  assert.equal(calls, 1);
  assert.equal(d.mode, "nebius-live");
  assert.equal(d.sentenceSource, "lokal");
  assert.ok(!JSON.stringify(d).includes("999"));
});

test("v52 SW v52", () => {
  const sw = fs.readFileSync(path.join(__dirname,"..","public","sw.js"),"utf8");
  assert.ok(sw.includes('const CACHE = "tillora-pwa-v65"'));
});
