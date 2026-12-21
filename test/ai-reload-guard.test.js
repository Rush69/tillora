"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("bug reload: tidak ada deklarasi dobel antar script (escHtml)", () => {
  const src = ["public/assets/items-data.js","public/assets/app.js",
    "public/assets/local-parser.js","public/assets/ai.js","public/assets/pwa.js"]
    .map(read).join("\n");
  // Kompilasi saja: const+function nama sama = SyntaxError, ai.js mati total,
  // handler Isi pesanan tidak terdaftar, form submit native = reload+login flash.
  assert.doesNotThrow(() => new vm.Script(src));
  assert.ok(read("public/assets/ai.js").includes("function escAiHtml(x)"));
});

test("form AI anti reload native walau ai.js gagal load", () => {
  const html = read("public/index.html");
  assert.ok(html.includes('<form id="ai-tx-form" class="panel ai-panel" onsubmit="return false">'));
  assert.ok(html.includes('<form id="ai-master-form" class="panel ai-panel" onsubmit="return false">'));
});

test("AI/auth gagal: fallback parser lokal, cookie sesi dikirim, tanpa logout", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes('credentials:"same-origin"'));
  assert.ok(ai.includes("return staticFallback(path, body)"));
  assert.ok(!ai.includes("sessionExpired"));
  assert.ok(ai.includes("Bantuan lokal dipakai · AI server lagi belum terjangkau"));
});

test("heading Gemini tidak turun ke lokal karena health/fallback sesaat", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(!ai.includes("setAiHeadings(null)"));
  assert.ok(ai.includes("else refreshAiMode();"));
});

test("kolom AI mulai kosong, teks lama tidak di-restore", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes('localStorage.removeItem("tillora-ai-tx-text")'));
  assert.ok(ai.includes('if(aiTxInput) aiTxInput.value="";'));
  assert.ok(!ai.includes("saveAiTxText"));
  assert.ok(!ai.includes("AI_TX_KEY"));
  assert.ok(read("public/index.html").includes('placeholder="Contoh: 2 kopi susu, 1 croissant buat Bu Rina"'));
  const custAt = ai.indexOf("TL.S.draft.customer = cust");
  const emptyAt = ai.indexOf("AI belum menemukan menu itu");
  assert.ok(custAt > 0 && emptyAt > custAt);
});

test("401 sinkron dikonfirmasi sesi dulu, bukan flash logout", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("async function confirmSessionExpired()"));
  assert.ok(app.includes("if(res.status===401){confirmSessionExpired();return;}"));
  assert.ok(app.includes("if(res.status===401){syncReady=true;confirmSessionExpired();return;}"));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v15"'));
});
