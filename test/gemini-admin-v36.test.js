"use strict";
/* Gemini admin v36 (skor 9,9): teks bantuan Data pegawai menyebut
   tombol Ganti PIN (bukan cara lama isi nama sama), dan form pegawai
   tidak tampil sebelum daftar kasir ter-render supaya badge Pemilik
   tidak muncul terlambat/kosong sesaat. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("admin v36: hint ganti PIN lewat tombol, tanpa teks lama", () => {
  const js = read("public/assets/admin.js");
  const html = read("public/admin.html");
  assert.match(js, /Tambah kasir, ganti PIN lewat tombol Ganti PIN, atau hapus kasir di sini\./);
  assert.doesNotMatch(js + html, /isi nama sama/);
  assert.match(html, /Ganti PIN: tekan tombol Ganti PIN pada nama pegawai/);
});

test("admin v36: form pegawai tampil sesudah render, badge sebaris", () => {
  const js = read("public/assets/admin.js");
  /* applyAdminTab menahan form sampai data kasir ada */
  assert.match(js, /\$\("#cashier-form"\)\.hidden = adminTab !== "data" \|\| !cashierState;/);
  /* render dulu, baru form dibuka */
  assert.match(js, /denied\.hidden = true; renderCashiers\(\); form\.hidden = false; applyAdminTab\(\);/);
  /* badge dirender sinkron di string baris yang sama */
  assert.match(js, /cashier-meta"><strong>\$\{escHtml\(c\.name\)\}<\/strong><span class="role-badge/);
});

test("admin v36: SW v36 + mirror docs", () => {
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
  assert.equal(read("docs/assets/admin.js"), read("public/assets/admin.js"));
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
