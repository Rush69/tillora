"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const gemini = require("../lib/gemini");
const { aiParseTransaction, aiTranscribe, health } = require("../lib/ai-service");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const geminiReply = obj => ({ ok:true, status:200, json:async()=>({
  modelVersion:"gemini-2.5-flash",
  candidates:[{ content:{ parts:[{ text: typeof obj==="string" ? obj : JSON.stringify(obj) }] } }],
  usageMetadata:{ totalTokenCount:42 } }) });

test("Gemini adapter: tanpa key tidak memanggil jaringan", async () => {
  let called = false;
  const r = await gemini.chatJSON({ system:"s", user:"u", env:{},
    fetchImpl:async()=>{ called=true; } });
  assert.equal(r.ok,false); assert.equal(r.reason,"no-key"); assert.equal(called,false);
});

test("Gemini adapter: generateContent + header key + JSON mode", async () => {
  let url, opts;
  const r = await gemini.chatJSON({ system:"sistem", user:"halo",
    env:{ GEMINI_API_KEY:"test-key", GEMINI_MODEL:"gemini-2.5-flash" },
    fetchImpl:async(u,o)=>{ url=u; opts=o; return geminiReply({ ok:1 }); } });
  assert.equal(r.ok,true); assert.deepEqual(r.data,{ ok:1 });
  assert.match(url,/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash:generateContent$/);
  assert.equal(opts.headers["x-goog-api-key"],"test-key");
  assert.ok(!url.includes("test-key"));
  const body = JSON.parse(opts.body);
  assert.equal(body.systemInstruction.parts[0].text,"sistem");
  assert.equal(body.generationConfig.responseMimeType,"application/json");
});

test("prioritas: Nebius kosong -> Gemini live untuk parse transaksi", async () => {
  const body = { text:"2 kopi susu untuk Ibu Rina",
    products:[{ code:"BRV-001", name:"Kopi Susu Gula Aren", price:18000, stock:10 }],
    customers:[{ id:"c1", name:"Ibu Rina", type:"Member" }] };
  const d = await aiParseTransaction(body,
    { env:{ GEMINI_API_KEY:"k" },
      fetchImpl:async()=>geminiReply({ customerName:"Ibu Rina",
        items:[{ code:"BRV-001", qty:2 }], unknown:[] }) });
  assert.equal(d.mode,"gemini-live");
  assert.equal(d.items[0].qty,2); assert.equal(d.customer.name,"Ibu Rina");
  assert.match(d.note,/AI Gemini/);
});

test("prioritas: Nebius gagal -> Gemini dicoba, bukan langsung lokal", async () => {
  const seen = [];
  const body = { text:"1 kopi", products:[{ code:"BRV-001", name:"Kopi", price:18000, stock:5 }], customers:[] };
  const d = await aiParseTransaction(body,
    { env:{ NEBIUS_API_KEY:"n", GEMINI_API_KEY:"g" }, retryDelayMs:0, logImpl:()=>{},
      fetchImpl:async(url)=>{ seen.push(url);
        if(url.includes("nebius")) return { ok:false, status:500, json:async()=>({}) };
        return geminiReply({ customerName:null, items:[{ code:"BRV-001", qty:1 }], unknown:[] }); } });
  assert.equal(seen.length,3); assert.match(seen[0],/nebius/); assert.match(seen[1],/nebius/); // v41 satu retry Nebius dulu
  assert.equal(d.mode,"gemini-live");
});

test("health: aiMode gemini-live, voiceConfigured ikut Gemini, key tidak bocor", () => {
  const h = health({ GEMINI_API_KEY:"rahasia-test" });
  assert.equal(h.aiMode,"gemini-live"); assert.equal(h.aiProvider,"Gemini");
  assert.equal(h.model,"gemini-2.5-flash"); assert.equal(h.voiceConfigured,true);
  assert.equal(h.voiceProvider,"Gemini"); assert.equal(h.geminiConfigured,true);
  assert.ok(!JSON.stringify(h).includes("rahasia-test"));
  const both = health({ NEBIUS_API_KEY:"n", GEMINI_API_KEY:"g" });
  assert.equal(both.aiMode,"nebius-live");
  const none = health({});
  assert.equal(none.aiMode,"fallback-lokal"); assert.equal(none.voiceConfigured,false);
});

test("voice Gemini: audio inline base64 -> transkrip", async () => {
  let opts;
  const d = await aiTranscribe(
    { audioBase64:Buffer.from("fake-audio").toString("base64"), mimeType:"audio/mp4" },
    { env:{ GEMINI_API_KEY:"k" },
      fetchImpl:async(u,o)=>{ opts=o; return geminiReply("dua kopi susu satu roti"); } });
  assert.equal(d.ok,true); assert.equal(d.mode,"gemini-live");
  assert.equal(d.text,"dua kopi susu satu roti");
  const parts = JSON.parse(opts.body).contents[0].parts;
  assert.equal(parts[1].inlineData.mimeType,"audio/mp4");
  assert.ok(parts[1].inlineData.data.length>0);
});

test("label jujur UI + env contoh + cache PWA naik", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes('"Parse terakhir: Gemini (cadangan)"')); // v41 meta bukan provider utama
  assert.ok(ai.includes('h.aiMode === "gemini-live" ? "Gemini"'));
  assert.ok(ai.includes("key AI (Nebius/Gemini) belum terpasang"));
  assert.ok(!ai.includes("key Nebius belum terpasang"));
  const env = read(".env.example");
  assert.ok(env.includes("GEMINI_API_KEY=")); assert.ok(env.includes("GEMINI_MODEL=gemini-2.5-flash"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
  assert.ok(read("render.yaml").includes("GEMINI_API_KEY"));
});
