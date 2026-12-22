"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("v63 metode bayar di baris kedua, tidak menabrak nominal",()=>{
 const js=read("public/assets/admin.js");
 assert.equal((js.match(/class="tx-line"/g)||[]).length,2);
 /* Baris 1 hanya INV + waktu; QRIS/Tunai mulai baris 2. */
 assert.ok(js.includes('WIB</span>`'));
 assert.ok(js.includes('`<span class="tx-line">${escHtml(x.method)} · Kasir `'));
 assert.ok(!js.includes('WIB · ${escHtml(x.method)}'));
});
test("v63 CSS meta wrap + nominal kolom sendiri + SW v63",()=>{
 const css=read("public/assets/admin.css");
 assert.match(css,/\.tx-row\{grid-template-columns:minmax\(0,1fr\) auto;column-gap:14px\}/);
 assert.match(css,/\.tx-line\{white-space:normal;[^}]*overflow-wrap:anywhere\}/);
 assert.match(css,/\.tx-row \.fin-num\{[^}]*white-space:nowrap\}/);
 assert.match(read("public/assets/styles.css"),
  /\.tape-row small\{overflow-wrap:anywhere\}/);
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
 assert.equal(read("docs/assets/admin.js"),read("public/assets/admin.js"));
 assert.equal(read("docs/assets/admin.css"),read("public/assets/admin.css"));
 assert.equal(read("docs/sw.js"),read("public/sw.js"));
});
