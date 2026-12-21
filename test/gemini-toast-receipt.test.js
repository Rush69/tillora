"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("toast bayar radius 14px dan di HP di atas sticky-pay", () => {
  const app = read("public/assets/app.js");
  const css = read("public/assets/styles.css");
  /* pay() memakai varian toast-pay, bukan pil oval bawaan */
  assert.ok(app.includes('toast(`Pembayaran ${rp(total)} selesai`,null,"toast-pay");'));
  assert.ok(!app.includes("Struknya siap"));
  assert.ok(css.includes(".toast.toast-pay{border-radius:14px;"));
  /* satu baris + sentuhan tembus ke Cetak/Bagikan di bawahnya */
  assert.ok(css.includes("white-space:nowrap;pointer-events:none}"));
  assert.ok(css.includes(".toast.toast-pay span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"));
  /* di HP toast duduk di atas sticky-pay + safe-area, lebar tepi layar */
  assert.ok(css.includes(".toast.toast-pay{left:12px;right:12px;transform:none;bottom:calc(88px + env(safe-area-inset-bottom))}"));
});

test("indikator Beranda: nama kasir aktif · Ganti shift", () => {
  const app = read("public/assets/app.js");
  const html = read("public/index.html");
  const css = read("public/assets/styles.css");
  assert.ok(html.includes('id="cashier-bar"'));
  assert.ok(html.includes('Kasir aktif: <strong id="dash-cashier">Kasir</strong>'));
  assert.ok(html.includes('id="dash-shift-btn">Ganti shift</button>'));
  /* indikator di dalam Beranda, sebelum command cari menu */
  const dash = html.indexOf('id="view-dashboard"');
  const bar = html.indexOf('id="cashier-bar"');
  const command = html.indexOf('id="dash-command"');
  assert.ok(dash >= 0 && bar > dash && bar < command);
  /* nama mengikuti kasir yang login, tombol memakai alur keluar yang sama
     (konfirmasi draft + hapus sesi) seperti palette */
  assert.ok(app.includes('dashCashier.textContent=S.user||"Kasir";'));
  assert.ok(app.includes('$("#dash-shift-btn").onclick=()=>requestLogout();'));
  assert.ok(css.includes(".cashier-bar{display:flex;"));
});

test("tombol Cetak/Bagikan di bawah struk inline sesudah bayar", () => {
  const app = read("public/assets/app.js");
  const html = read("public/index.html");
  const css = read("public/assets/styles.css");
  /* urutan: struk inline lalu baris tombol Cetak/Bagikan */
  const receipt = html.indexOf('id="receipt" class="receipt"');
  const actions = html.indexOf('id="receipt-inline-actions"');
  assert.ok(receipt >= 0 && actions > receipt);
  assert.ok(html.includes('id="receipt-inline-print">Cetak</button>'));
  assert.ok(html.includes('id="receipt-inline-share">Bagikan</button>'));
  /* tampil sesudah bayar, hilang bersama struk saat pindah menu/transaksi baru */
  assert.ok(app.includes('$("#receipt-inline-actions").hidden=false;'));
  assert.ok(app.includes('const actions=$("#receipt-inline-actions");if(actions)actions.hidden=true;'));
  /* Cetak/Bagikan inline memakai struk terakhir, handler sama dengan modal */
  assert.ok(app.includes('$("#receipt-inline-print").onclick=()=>printReceipt(lastReceiptId);'));
  assert.ok(app.includes('$("#receipt-inline-share").onclick=()=>shareReceipt(S.transactions.find(x=>x.id===lastReceiptId));'));
  assert.ok(app.includes('$("#receipt-share").onclick=()=>shareReceipt(S.transactions.find(x=>x.id===receiptModalId));'));
  assert.ok(css.includes(".receipt-inline-actions{display:grid;grid-template-columns:1fr 1fr;"));
  assert.ok(css.includes(".receipt-inline-actions .btn{width:100%;min-height:48px}"));
});

test("modal struk panjang: item scroll, tombol terpin", () => {
  const css = read("public/assets/styles.css");
  /* kartu modal dibatasi tinggi layar dan jadi kolom flex */
  assert.ok(css.includes(".receipt-modal{place-items:center;padding:12px}"));
  assert.ok(css.includes(".receipt-card{display:flex;flex-direction:column;max-height:calc(100dvh - 24px)}"));
  /* badan struk (daftar item) yang scroll, bukan seluruh modal */
  assert.ok(css.includes(".receipt-text{overflow-y:auto;min-height:0;overscroll-behavior:contain;"));
  /* judul + tombol Cetak/Bagikan/Tutup terpin, tidak ikut scroll */
  assert.ok(css.includes(".receipt-title-row{flex:0 0 auto}"));
  assert.ok(css.includes(".receipt-actions{flex:0 0 auto}"));
  /* cetak tetap utuh: scroll dibuka, tinggi tidak dibatasi */
  assert.ok(css.includes(".receipt-card{display:block;max-height:none}"));
  assert.ok(css.includes(".receipt-text{overflow:visible}"));
});

test("docs/ (GitHub Pages) ikut membawa perubahan yang sama", () => {
  assert.equal(read("docs/index.html"), read("public/index.html"));
  assert.equal(read("docs/assets/app.js"), read("public/assets/app.js"));
  assert.equal(read("docs/assets/styles.css"), read("public/assets/styles.css"));
});
