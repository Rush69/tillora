"use strict";
/* Super Admin terpisah: panel PIN kasir TIDAK lagi di halaman
   kasir (Data), melainkan halaman sendiri /admin dengan login
   pemilik. Server /api/cashiers tetap penjaga terakhir. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("halaman kasir bersih dari panel PIN kasir", () => {
  const index = read("public/index.html");
  const app = read("public/assets/app.js");
  assert.doesNotMatch(index, /cashier-form|PIN per kasir/);
  assert.doesNotMatch(app, /cashier-form|api\/cashiers|loadCashiers/);
  /* Navigasi kasir tetap 4 menu, tanpa menu admin. */
  for(const label of ["Beranda", "Pesanan", "Data", "Laporan"])
    assert.ok(index.includes(">" + label + "<"), label);
  assert.doesNotMatch(index, /data-nav="admin"|>Super Admin</);
});

test("halaman /admin terpisah: login pemilik + panel kasir", () => {
  const admin = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(admin, /SUPER ADMIN/);
  assert.match(admin, /Khusus pemilik/);
  assert.match(admin, /id="admin-login-form"/);
  assert.match(admin, /id="cashier-form"/);
  assert.match(admin, /name="robots" content="noindex, nofollow"/);
  assert.match(admin, /Kembali ke halaman kasir/);
  /* Login + kelola kasir lewat API yang sama, sesi cookie server. */
  assert.match(js, /fetch\("\/api\/login"/);
  assert.match(js, /fetch\("\/api\/session"/);
  assert.match(js, /fetch\("\/api\/cashiers"/);
  assert.match(js, /fetch\("\/api\/logout"/);
  /* Kasir biasa (canManage false) ditolak tampilannya. */
  assert.match(js, /!d\.canManage/);
  assert.match(admin, /Akun ini bukan pemilik/);
  /* Nama kasir di-escape sebelum innerHTML. */
  assert.match(js, /escHtml\(c\.name\)/);
});

test("route /admin + /super-admin di Vercel dan server lokal", () => {
  const vercel = JSON.parse(read("vercel.json"));
  assert.deepEqual(vercel.rewrites, [
    { source: "/admin", destination: "/admin.html" },
    { source: "/super-admin", destination: "/admin.html" }]);
  const adminHeaders = vercel.headers.find(h =>
    h.source.includes("admin"));
  assert.ok(adminHeaders.headers.some(h =>
    h.key === "x-robots-tag" && h.value.includes("noindex")));
  assert.match(read("server.js"), /admin\|super-admin/);
  assert.match(read("server.js"), /"admin\.html"/);
});

test("SW v31 precache shell admin, fallback navigasi benar", () => {
  const sw = read("public/sw.js");
  assert.ok(sw.includes('const CACHE = "tillora-pwa-v65"'));
  for(const f of ["./admin.html", "./assets/admin.css",
    "./assets/admin.js"]) assert.ok(sw.includes(f), f);
  assert.match(sw, /super-admin/);
  assert.equal(read("docs/sw.js"), sw);
  assert.equal(read("docs/admin.html"), read("public/admin.html"));
  assert.equal(read("docs/assets/admin.js"),
    read("public/assets/admin.js"));
});
