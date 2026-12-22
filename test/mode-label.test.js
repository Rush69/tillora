"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("health PIN+DB true: label Data tersinkron di semua perangkat, tidak jatuh ke lokal", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("const serverShared=()=>healthState.pinConfigured===true&&healthState.dbConfigured===true;"));
  /* setDbMode menolak downgrade ke Data lokal/Mode lokal saat server siap */
  assert.ok(app.includes('if((serverShared()||knownSharedServer)&&/^(Data lokal|Mode lokal)/.test(text))'));
  /* label jujur: gagal sinkron = Belum tersinkron, bukan klaim tersinkron */
  assert.ok(app.includes('text="Belum tersinkron · lagi menyambung ulang, data aman di perangkat ini";'));
  assert.ok(!app.includes('Data tersinkron di semua perangkat · lagi menyambung ulang'));
  assert.ok(app.includes('setDbMode("Data bersama di server · masuk pakai PIN kasir")'));
});

test("session/health di-retry no-store sebelum vonis mode lokal", () => {
  const app = read("public/assets/app.js");
  const ai = read("public/assets/ai.js");
  assert.ok(app.includes("async function fetchJsonRetry(url,options={},tries=3)"));
  assert.ok(app.includes('cache:"no-store",credentials:"same-origin"'));
  assert.ok(app.includes('fetchJsonRetry("api/session",{headers:{accept:"application/json"}},3)'));
  assert.ok(app.includes('fetchJsonRetry("api/health",{headers:{accept:"application/json"}},tries)'));
  /* cek sesi gagal tapi health siap: tetap tersambung + cek ulang berkala */
  assert.ok(app.includes("sesi lagi dicek ulang…"));
  assert.ok(app.includes("setTimeout(()=>{if(!authState.authenticated&&$(\"#app\").hidden)checkSession();},5000);"));
  /* login gagal jaringan tapi health siap: error coba lagi, bukan masuk lokal */
  assert.ok(app.includes("Data bersama ada di server, tapi login lagi belum terjangkau. Coba Masuk lagi ya."));
  /* AI: health gagal = lagi dicek ulang + retry, bukan Mode lokal */
  assert.ok(ai.includes("async function refreshAiMode(attempt=0)"));
  assert.ok(ai.includes('"✦ Status AI lagi dicek ulang…"'));
  assert.ok(ai.includes('"✦ AI "+currentAiProvider+" tersambung · status lagi dicek ulang…"'));
  assert.ok(ai.includes("if(attempt < 3) setTimeout(() => refreshAiMode(attempt + 1)"));
  assert.ok(ai.includes('"✦ Bantuan lokal · data bersama di server"'));
  assert.ok(!ai.includes('catch{ el.textContent = "✦ Mode lokal'));
});

test("tombol Ganti shift di kanan bar kasir dan jelas", () => {
  const css = read("public/assets/styles.css");
  const html = read("public/index.html");
  assert.ok(html.includes('id="dash-shift-btn">Ganti shift</button>'));
  assert.ok(css.includes(".cashier-shift{margin-left:auto;"));
  assert.ok(css.includes("border:1px solid #E5B4B4;background:#FFF5F5;"));
  assert.ok(css.includes("border-radius:999px;color:#B91C1C;"));
  assert.ok(css.includes("min-height:40px;flex:0 0 auto}"));
});

test("service worker cache v2 membuang shell basi", () => {
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});

test("docs/ ikut membawa perbaikan label mode", () => {
  assert.equal(read("docs/assets/app.js"), read("public/assets/app.js"));
  assert.equal(read("docs/assets/ai.js"), read("public/assets/ai.js"));
  assert.equal(read("docs/assets/styles.css"), read("public/assets/styles.css"));
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
