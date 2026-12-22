"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = rel => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
const { localInsight } = require("../lib/parser");
const browser = require("../public/assets/local-parser");

const products = [
  { code: "A", name: "Kopi Susu", price: 18000, stock: 24 },
  { code: "B", name: "Croissant", price: 22000, stock: 5 },
  { code: "C", name: "Cinnamon Roll", price: 24000, stock: 2 },
  { code: "D", name: "Matcha Latte", price: 25000, stock: 3 },
  { code: "E", name: "cinnamon  roll", price: 24000, stock: 4 },
  { code: "F", name: "kopi  susu", price: 18000, stock: 30 },
  { code: "G", name: "Kentang Goreng", price: 18000, stock: 20 },
];
const tx = [{ status: "lunas", total: 100000, items: [{ name: "Kopi Susu", qty: 5 }] }];

test("ringkasan stok urut naik, kritis duluan, nama sama tidak dobel", () => {
  for (const fn of [localInsight, browser.localInsight]) {
    const d = fn({ products, transactions: tx });
    assert.deepEqual(d.lowStock, [
      { name: "Cinnamon Roll", stock: 2 },
      { name: "Matcha Latte", stock: 3 },
      { name: "Croissant", stock: 5 },
    ]);
    const stok = d.insights.find(i => i.title.includes("Stok"));
    assert.equal(stok.title, "Stok mulai habis");
    assert.ok(stok.body.indexOf("Cinnamon Roll sisa 2 (kritis)") <
              stok.body.indexOf("Matcha Latte sisa 3 (kritis)"));
    assert.ok(stok.body.indexOf("Matcha Latte sisa 3 (kritis)") <
              stok.body.indexOf("Croissant sisa 5 (menipis)"));
  }
  // tanpa stok kritis: judul tetap Stok mulai habis
  const d2 = localInsight({ products: [{ code: "X", name: "Roti", price: 1, stock: 4 }], transactions: [] });
  assert.equal(d2.insights.find(i => i.title.includes("Stok")).title, "Stok mulai habis");
});

test("promo tidak dobel: pendamping menu berbeda, bukan varian nama jangkar", () => {
  for (const fn of [localInsight, browser.localInsight]) {
    const promo = fn({ products, transactions: tx }).insights.find(i => i.title === "Ide promo");
    assert.ok(promo.body.includes("paket Kopi Susu + Kentang Goreng"), promo.body);
    assert.ok(!/paket Kopi Susu \+ kopi/i.test(promo.body));
  }
  // aturan yang sama masuk prompt Nebius live
  const svc = read("lib/ai-service.js");
  assert.ok(svc.includes("BERBEDA dari menu jangkarnya"));
  assert.ok(svc.includes("Nama sisa N (kritis) bila sisa <=3"));
});

test("nowrap pesanan dibayar: NBSP + inline-block, angka tidak pisah kata", () => {
  const app = read("public/assets/app.js"), css = read("public/assets/styles.css");
  assert.ok(app.includes("${lunas.length}&nbsp;pesanan&nbsp;dibayar"));
  assert.ok(app.includes("Total lunas (${lunas.length}&nbsp;pesanan)"));
  assert.ok(app.includes("${todays.length}\\u00a0pesanan"));
  assert.ok(css.includes(".summary-part,.report-total-count{display:inline-block;white-space:nowrap}"));
});

test("tap highlight transparan + sticky bar opaque", () => {
  const css = read("public/assets/styles.css");
  assert.ok(css.includes("html{color-scheme:light;touch-action:pan-x pan-y;-webkit-tap-highlight-color:transparent;overscroll-behavior-y:none}"));
  assert.ok(css.includes("button,a,input,select,textarea,label{-webkit-tap-highlight-color:transparent}"));
  const topbar = css.match(/\.topbar\{[^}]+\}/)[0];
  assert.ok(topbar.includes("position:sticky"));
  assert.ok(topbar.includes("background:var(--canvas)"));
  assert.ok(!topbar.includes("rgba(") && !topbar.includes("backdrop-filter") && !topbar.includes("transparent"));
  const sticky = css.match(/\.sticky-pay\{display:flex[^}]+\}/)[0];
  assert.ok(sticky.includes("background:var(--surface);opacity:1;"));
});

test("ikon/copy bantu konsisten: ✦ di tiga panel, pola dibantu lokal/AI Nebius", () => {
  const html = read("public/index.html"), ai = read("public/assets/ai.js");
  assert.ok(html.includes('id="ai-tx-title">✦ Tulis atau ucapkan pesanan, mengecek AI…'));
  assert.ok(html.includes('id="ai-master-title">✦ Tulis saja, mengecek AI…'));
  assert.ok(html.includes('id="ai-insight-title">Ringkasan otomatis'));
  assert.ok(html.includes('class="ai-insight-icon" aria-hidden="true">✦</span>'));
  assert.ok(ai.includes('"✦ Tulis atau ucapkan pesanan, dibantu AI "+provider'));
  assert.ok(ai.includes('"✦ Tulis saja, dibantu AI "+provider'));
  assert.ok(ai.includes('insight.textContent="Ringkasan otomatis"'));
  assert.ok(!html.includes("bantuan lokal bantu isi") && !ai.includes("bantuan lokal bantu isi"));
});

test("docs/ ikut membawa perubahan yang sama + cache SW v5", () => {
  for (const rel of ["assets/styles.css", "assets/app.js", "assets/ai.js",
                     "assets/local-parser.js", "index.html", "sw.js"]) {
    assert.equal(read("docs/" + rel), read("public/" + rel), rel);
  }
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
