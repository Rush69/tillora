"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { aiParseMaster } = require("../lib/ai-service");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const geminiReply = obj => ({ ok:true, status:200, json:async()=>({
  candidates:[{ content:{ parts:[{ text: JSON.stringify(obj) }] } }],
  usageMetadata:{ totalTokenCount:10 } }) });

test("draft AI mengganti isi pesanan, bukan menambah (tidak dobel 2x)", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("const newItems = [];"));
  assert.ok(ai.includes("TL.S.draft.items = newItems;"));
  // pola lama yang menumpuk qty draft lama sudah hilang dari handler AI
  assert.ok(!ai.includes("const ex = TL.S.draft.items.find(i=>i.code===it.code"));
});

test("handler Isi pesanan + Bantu isi sekali jalan (guard + tombol nonaktif)", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("let aiTxBusy = false;"));
  assert.ok(ai.includes("if(aiTxBusy) return;"));
  assert.ok(ai.includes("aiTxBusy = false; if(submitBtn) submitBtn.disabled = false;"));
  assert.ok(ai.includes("clearInterval(parseTick);")); // v43 timer/cancel dibersihkan di finally
  assert.ok(ai.includes("let aiMasterBusy = false;"));
  assert.ok(ai.includes("if(aiMasterBusy) return;"));
});

test("pelanggan dipertahankan: AI tanpa pelanggan dikenal tidak menghapus pilihan kasir", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("const prevCustomer = TL.S.draft.customer || null;"));
  assert.ok(ai.includes("} else if(prevCustomer){"));
  assert.ok(!ai.includes("TL.S.draft.customer = null; $ai(\"#cust-input\").value = d.customerName;"));
});

test("master: AI balas type member huruf kecil tetap Member, bukan Umum", async () => {
  const d = await aiParseMaster({ text:"Ratna 087755566689 member" },
    { env:{ GEMINI_API_KEY:"k" },
      fetchImpl:async()=>geminiReply({ kind:"customer", name:"Ratna",
        code:"087755566689", type:"member", price:0 }) });
  assert.equal(d.mode,"gemini-live");
  assert.equal(d.type,"Member");
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes('catOpts.find(o=>o.toLowerCase()===String(d.type||"").trim().toLowerCase())'));
});

test("cache service worker naik supaya shell baru terambil", () => {
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
