"use strict";
/* v48: sesudah login pemilik, kartu "Akun ini bukan pemilik"
   sempat berkedip sebelum daftar pegawai termuat. Sekarang state
   awal adalah loading; vonis bukan-pemilik hanya sesudah respons
   definitif server (403 khusus-pemilik / canManage false). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const read = p => fs.readFileSync(p, "utf8");

function harness(){
  const deniedP = { textContent: "" };
  const els = {
    "#admin-loading": { hidden: true },
    "#admin-denied": { hidden: false, querySelector: () => deniedP },
    "#admin-denied-title": { textContent: "Akun ini bukan pemilik" },
    "#cashier-form": { hidden: false },
    "#report-card": { hidden: false },
  };
  const ctx = {
    $: s => els[s],
    document: { querySelectorAll: () => [] },
  };
  vm.createContext(ctx);
  const js = read("public/assets/admin.js");
  const start = js.indexOf("let cashierState");
  const end = js.indexOf('\ndocument.querySelectorAll("[data-admin-tab]")', start);
  vm.runInContext(js.slice(start, end), ctx);
  return { ctx, els, deniedP, js };
}

test("v48 loading: kartu bukan-pemilik tidak tampil sebelum server menjawab", () => {
  const { ctx, els } = harness();
  ctx.setCashiersLoading(true);
  assert.equal(els["#admin-loading"].hidden, false);
  assert.equal(els["#admin-denied"].hidden, true);
  assert.equal(els["#cashier-form"].hidden, true);
  ctx.setCashiersLoading(false);
  assert.equal(els["#admin-loading"].hidden, true);
});

test("v48 vonis bukan-pemilik hanya untuk penolakan definitif", () => {
  const { ctx, els, deniedP } = harness();
  ctx.showAdminDenied(false, "Server belum terjangkau.");
  assert.equal(els["#admin-loading"].hidden, true);
  assert.equal(els["#admin-denied"].hidden, false);
  assert.equal(els["#admin-denied-title"].textContent,
    "Data pegawai belum bisa dibuka");
  assert.equal(deniedP.textContent, "Server belum terjangkau.");
  ctx.showAdminDenied(true);
  assert.equal(els["#admin-denied-title"].textContent,
    "Akun ini bukan pemilik");
});

test("v48 alur: loading dulu, definitif dari 403 khusus-pemilik", () => {
  const html = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(html, /id="admin-loading"[^>]*hidden/);
  assert.match(html, /Memuat data pegawai…/);
  assert.match(html, /id="admin-denied" hidden/);
  /* Panel dibuka -> loading sebelum fetch daftar pegawai. */
  const panel = js.slice(js.indexOf("function showPanel"));
  assert.ok(panel.indexOf("setCashiersLoading(true)") <
    panel.indexOf("loadCashiers()"));
  assert.match(js, /if\(!cashierState\) setCashiersLoading\(true\)/);
  /* 503/error jaringan bukan vonis bukan-pemilik. */
  assert.match(js, /res\.status === 403 &&\s*\n?\s*\(\(d && d\.reason === "khusus-pemilik"\)/);
  assert.match(js, /showAdminDenied\(false,\s*\n?\s*"Server belum terjangkau/);
  assert.match(js, /if\(!d\.canManage\)\{ showAdminDenied\(true\); return; \}/);
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
});
