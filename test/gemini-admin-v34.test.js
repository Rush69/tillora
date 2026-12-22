"use strict";
/* Gemini admin v34 (video HP Rico 360px): KPI tidak pecah, grafik
   per hari label ribuan + scroll, menu terlaris grid, periode 2x2,
   panel tanggal custom sembunyi, meta transaksi dua baris,
   Utama (PIN lama), dropdown peran pendek, tombol pegawai
   Ganti PIN + Hapus satu baris kanan. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("admin v34: KPI satu baris tabular clamp", () => {
  const css = read("public/assets/admin.css");
  assert.match(css, /\.kpi strong\{white-space:nowrap/);
  assert.match(css, /\.kpi strong\{[^}]*tabular-nums/);
  assert.match(css, /\.kpi strong\{[^}]*clamp\(15px,4\.4vw,24px\)/);
});

test("admin v34: grafik ribu rupiah, label tanpa Rp, scroll kanan", () => {
  const js = read("public/assets/admin.js");
  const css = read("public/assets/admin.css");
  assert.match(js, /Penjualan per hari/);
  assert.match(js, /\(ribu rupiah\)/);
  assert.match(js, /fmtDayVal/);
  assert.doesNotMatch(js, /day-val">\$\{x\.total \? rp/);
  assert.match(js, /day-scroll/);
  assert.match(js, /scrollLeft = dayScroll\.scrollWidth/);
  assert.match(css, /\.day-scroll\{overflow-x:auto/);
  assert.match(css, /grid-auto-columns:minmax\(28px,1fr\)/);
});

test("admin v34: menu terlaris grid + sublabel diskon, minus tidak dobel", () => {
  const js = read("public/assets/admin.js");
  const css = read("public/assets/admin.css");
  assert.match(js, /top-row/);
  assert.match(js, /sebelum diskon member/);
  assert.match(css, /\.top-qty\{white-space:nowrap/);
  assert.match(css, /\.fin-row\{display:grid/);
  assert.doesNotMatch(js, /diskon member ` \+\s*`−/);
  assert.match(js, /diskon member ` \+/);
});

test("admin v34: periode 2x2, panel custom sembunyi, Tampilkan tidak overflow", () => {
  const html = read("public/admin.html");
  const css = read("public/assets/admin.css");
  assert.match(css, /\[hidden\]\{display:none!important\}/);
  assert.match(css, /\.chips\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.report-custom \.btn\{grid-column:1\/-1;width:100%/);
  assert.match(html, /id="report-custom" class="report-custom" hidden/);
});

test("admin v34: meta transaksi dua baris + catatan kasir + Utama PIN lama", () => {
  const js = read("public/assets/admin.js");
  assert.match(js, /tx-line/);
  assert.doesNotMatch(js, /· kasir \$\{escHtml\(x\.cashier\)\}/);
  assert.match(js, /Lihat struk atau batalkan transaksi/);
  assert.match(js, /Utama \(PIN lama\)/);
});

test("admin v34: peran pendek + hint, placeholder Dewi, PIN anti-autofill", () => {
  const html = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(html, /<option value="owner">Pemilik \/ Super Admin<\/option>/);
  assert.doesNotMatch(html, /Pemilik \/ Super Admin \(boleh batalkan/);
  assert.match(html, /role-hint/);
  assert.match(html, /id="cashier-name" placeholder="Contoh: Dewi"/);
  assert.match(html, /id="cashier-pin" type="password" value="" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true"/);
  assert.match(js, /clearPinFields/);
});

test("admin v34: Ganti PIN + Hapus satu baris, merah hanya Hapus, SW v34, mirror", () => {
  const js = read("public/assets/admin.js");
  const css = read("public/assets/admin.css");
  assert.match(js, /cashier-actions/);
  assert.match(css, /\.cashier-actions\{display:flex;[^}]*flex-wrap:nowrap/);
  assert.match(css, /\.cashier-row\{flex-wrap:nowrap\}/);
  assert.match(css, /\.cashier-row \.btn:not\(\.danger\)\{color:var\(--green\)/);
  assert.match(css, /\.cashier-row \.btn\.danger\{color:var\(--danger\)/);
  assert.match(css, /\.admin-nav a\.on\{background:var\(--green\)/);
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
  assert.equal(read("docs/admin.html"), read("public/admin.html"));
  assert.equal(read("docs/assets/admin.js"), js);
  assert.equal(read("docs/assets/admin.css"), css);
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
