"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Ganti shift / Keluar tetap di palette, di bawah Beranda, divider + ikon + nama kasir", () => {
  const app = read("public/assets/app.js");
  const css = read("public/assets/styles.css");
  const html = read("public/index.html");
  /* urutan command: Beranda lalu Keluar, tidak ada command di antaranya */
  const beranda = app.indexOf('{label:"Beranda",run:()=>go("dashboard")},');
  const keluar = app.indexOf('{label:"Ganti shift / Keluar"');
  assert.ok(beranda >= 0 && keluar > beranda);
  assert.equal(app.slice(app.indexOf("},", beranda) + 2, keluar).includes("{label:"), false,
    "Keluar persis sesudah Beranda");
  /* label dinamis menyebut nama kasir aktif */
  assert.ok(app.includes('labelFn:()=>`Ganti shift / Keluar${S.user?` (${S.user})`:""}`'));
  assert.ok(app.includes('keywords:"keluar logout kasir ganti shift",danger:true,divider:true'));
  assert.ok(app.includes("run:()=>requestLogout()"));
  /* ikon pintu keluar inline SVG, bukan emoji */
  assert.ok(app.includes('<svg class="cmd-icon"'));
  assert.ok(app.includes('aria-hidden="true"><path d="M9 21H5'));
  /* divider hanya bila bukan item pertama hasil filter */
  assert.ok(app.includes('c.divider&&i>0?\' class="cmd-divider"\''));
  assert.ok(css.includes(".palette-card li.cmd-divider{border-top:1px solid var(--hairline)"));
  assert.ok(css.includes(".palette-card .cmd-icon{width:18px;height:18px;flex:0 0 auto}"));
  /* bisa dicari pakai kata keluar/logout/ganti shift, tampil merah jelas */
  assert.ok(app.includes('(labelOf(c)+" "+(c.keywords||"")).toLowerCase().includes(q.toLowerCase())'));
  assert.ok(app.includes('c.danger?" cmd-danger":""'));
  assert.ok(css.includes(".palette-card li button.cmd-danger{color:var(--error)"));
  assert.ok(css.includes("min-height:44px"));
  /* label nama kasir di-escape, tidak jadi HTML */
  assert.ok(app.includes("<span>${escHtml(labelOf(c))}</span>"));
  /* satu-satunya jalan keluar: tidak ada tombol logout lain di header */
  assert.ok(!html.includes('id="logout"'));
  assert.equal([...app.matchAll(/run:\(\)=>requestLogout\(\)/g)].length, 1);
});

test("konfirmasi keluar hanya bila ada pesanan belum dibayar", () => {
  const app = read("public/assets/app.js");
  const html = read("public/index.html");
  assert.ok(app.includes("function requestLogout(){"));
  assert.ok(app.includes("if(S.draft.items.length){"));
  /* teks konfirmasi jujur: pesanan tetap tersimpan, hanya sesi dihapus */
  assert.ok(app.includes("Masih ada pesanan belum dibayar"));
  assert.ok(app.includes("bisa dilanjutkan kasir berikutnya — yang dihapus hanya sesi login"));
  assert.ok(app.includes('$("#logout-modal").hidden=false;'));
  /* tanpa draft: langsung keluar tanpa konfirmasi */
  assert.ok(app.includes("  logout();\n}\nfunction closeLogoutConfirm()"));
  /* modal: Tetap di sini / Ya, keluar; klik luar + Escape membatalkan */
  assert.ok(html.includes('id="logout-modal"'));
  assert.ok(html.includes('id="logout-cancel">Tetap di sini</button>'));
  assert.ok(html.includes('id="logout-confirm">Ya, keluar</button>'));
  assert.ok(app.includes('$("#logout-cancel").onclick=closeLogoutConfirm;'));
  assert.ok(app.includes('$("#logout-confirm").onclick=()=>{closeLogoutConfirm();logout();};'));
  assert.ok(app.includes('closePalette();closeLogoutConfirm();'));
});

test("logout(): hanya hapus sesi server + lokal, balik login PIN, draft/data utuh", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("async function logout(){"));
  assert.ok(app.includes('fetch("api/logout",{method:"POST",credentials:"same-origin"})'));
  assert.ok(app.includes("authState.authenticated=false;syncConfigured=null;syncReady=false;"));
  assert.ok(app.includes("clearTimeout(syncTimer);"));
  assert.ok(app.includes("S.user=null;save();"));
  assert.ok(app.includes('$("#login-pass").value="";'));
  assert.ok(app.includes('$("#app").hidden=true;$("#view-login").hidden=false;'));
  /* draft pesanan + transaksi tidak disentuh logout */
  const body = app.slice(app.indexOf("async function logout(){"), app.indexOf("/* ---------- dashboard ---------- */"));
  assert.ok(!body.includes("S.draft="), "logout tidak menghapus draft");
  assert.ok(!body.includes("S.transactions="), "logout tidak menghapus transaksi");
  /* anti dobel pencet */
  assert.ok(app.includes("if(logoutBusy)return;"));
  assert.ok(app.includes("logoutBusy=false;"));
  /* gagal hapus sesi server disampaikan jujur, bukan diam-diam */
  assert.ok(app.includes("sesi server belum terhapus"));
});

test("transaksi mencatat nama kasir aktif, tampil di struk", () => {
  const app = read("public/assets/app.js");
  /* pay() mencatat kasir aktif saat bayar */
  assert.ok(app.includes('cashier:S.user||"kasir",user:S.user||"kasir",'));
  /* struk membaca field cashier, fallback user untuk data lama */
  assert.ok(app.includes('const kasirRaw=String(tx.cashier||tx.user||"").trim();'));
  assert.ok(app.includes("`Kasir: ${kasir}`"));
  assert.ok(app.includes("Kasir: ${escHtml(kasir)}"));
});

test("docs/ (GitHub Pages) ikut membawa Keluar palette yang sama", () => {
  assert.equal(read("docs/index.html"), read("public/index.html"));
  assert.equal(read("docs/assets/app.js"), read("public/assets/app.js"));
  assert.equal(read("docs/assets/styles.css"), read("public/assets/styles.css"));
});
