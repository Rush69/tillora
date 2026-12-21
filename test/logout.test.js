"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Keluar di palette cari menu/halaman, tepat di bawah Beranda", () => {
  const app = read("public/assets/app.js");
  const css = read("public/assets/styles.css");
  const html = read("public/index.html");
  /* urutan command: Beranda lalu Keluar, tidak ada command di antaranya */
  const beranda = app.indexOf('{label:"Beranda",run:()=>go("dashboard")},');
  const keluar = app.indexOf('{label:"Keluar"');
  assert.ok(beranda >= 0 && keluar > beranda);
  assert.equal(app.slice(app.indexOf("},", beranda) + 2, keluar).includes("{label:"), false,
    "Keluar persis sesudah Beranda");
  assert.ok(app.includes('keywords:"keluar logout kasir",danger:true,run:()=>logout()'));
  /* bisa dicari pakai kata keluar/logout, tampil merah jelas */
  assert.ok(app.includes('(c.label+" "+(c.keywords||"")).toLowerCase().includes(q.toLowerCase())'));
  assert.ok(app.includes('c.danger?" cmd-danger":""'));
  assert.ok(css.includes(".palette-card li button.cmd-danger{color:var(--error)"));
  assert.ok(css.includes("min-height:44px"));
  /* satu-satunya jalan keluar: tidak ada tombol logout lain di header */
  assert.ok(!html.includes('id="logout"'));
  assert.equal([...app.matchAll(/run:\(\)=>logout\(\)/g)].length, 1);
});

test("logout(): hapus sesi server + lokal, balik login PIN", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("async function logout(){"));
  assert.ok(app.includes('fetch("api/logout",{method:"POST",credentials:"same-origin"})'));
  assert.ok(app.includes("authState.authenticated=false;syncConfigured=null;syncReady=false;"));
  assert.ok(app.includes("clearTimeout(syncTimer);"));
  assert.ok(app.includes("S.user=null;save();"));
  assert.ok(app.includes('$("#login-pass").value="";'));
  assert.ok(app.includes('$("#app").hidden=true;$("#view-login").hidden=false;'));
  /* anti dobel pencet */
  assert.ok(app.includes("if(logoutBusy)return;"));
  assert.ok(app.includes("logoutBusy=false;"));
  /* gagal hapus sesi server disampaikan jujur, bukan diam-diam */
  assert.ok(app.includes("sesi server belum terhapus"));
});

test("docs/ (GitHub Pages) ikut membawa Keluar palette yang sama", () => {
  assert.equal(read("docs/index.html"), read("public/index.html"));
  assert.equal(read("docs/assets/app.js"), read("public/assets/app.js"));
  assert.equal(read("docs/assets/styles.css"), read("public/assets/styles.css"));
});
