"use strict";
/* Gemini admin v33: label sesi bootstrap bukan Kasir, tab
   Data/Laporan satu panel, toast tidak menutup tombol, pemilik
   terakhir tidak ditawari Hapus, Ganti PIN + konfirmasi PIN. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("admin: label bootstrap Pemilik pengaturan awal", () => {
  const js = read("public/assets/admin.js");
  assert.match(js, /Pemilik · pengaturan awal/);
  assert.match(js, /Kasir · bukan pemilik/);
});

test("admin: tab satu panel + judul tidak ketutup header", () => {
  const html = read("public/admin.html");
  const js = read("public/assets/admin.js");
  const css = read("public/assets/admin.css");
  assert.match(html, /data-admin-tab="data"/);
  assert.match(html, /data-admin-tab="laporan"/);
  assert.match(js, /applyAdminTab/);
  assert.match(js, /adminTab !== "laporan"/);
  assert.match(css, /scroll-margin-top:92px/);
  assert.match(css, /\.admin-nav a\.on/);
});

test("admin: konfirmasi PIN + lihat PIN + Ganti PIN per pegawai", () => {
  const html = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(html, /id="cashier-pin2"/);
  assert.match(html, /data-pin-toggle="admin-pass"/);
  assert.match(html, /data-pin-toggle="cashier-pin"/);
  assert.match(js, /PIN baru dan ulangannya belum sama/);
  assert.match(js, /data-cashier-edit/);
  assert.match(js, /Ganti PIN/);
});

test("admin: pemilik terakhir/akun sendiri tanpa tombol Hapus", () => {
  const js = read("public/assets/admin.js");
  assert.match(js, /Pemilik terakhir/);
  assert.match(js, /Akun Anda/);
  assert.match(js, /soleOwner/);
});

test("admin: toast ringkas tidak menutup tombol, SW v33, mirror docs", () => {
  const css = read("public/assets/admin.css");
  assert.match(css, /\.toast\{[^}]*border-radius:16px/);
  assert.match(css, /\.toast\{[^}]*pointer-events:none/);
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
  assert.equal(read("docs/admin.html"), read("public/admin.html"));
  assert.equal(read("docs/assets/admin.js"), read("public/assets/admin.js"));
  assert.equal(read("docs/assets/admin.css"), css);
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});
