"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("toast bayar radius 14px di atas layar, tidak menutupi Cetak/Bagikan", () => {
  const app = read("public/assets/app.js");
  const css = read("public/assets/styles.css");
  /* pay() memakai varian toast-pay, bukan pil oval bawaan */
  assert.ok(app.includes('toast(`Pembayaran ${rp(total)} selesai`,null,"toast-pay");'));
  assert.ok(!app.includes("Struknya siap"));
  assert.ok(css.includes(".toast.toast-pay{top:calc(164px + env(safe-area-inset-top));bottom:auto;width:min(560px,92vw);max-width:92vw;border-radius:12px;"));
  /* satu baris + sentuhan tembus ke Cetak/Bagikan di bawahnya */
  assert.ok(css.includes("white-space:nowrap;pointer-events:none}"));
  assert.ok(css.includes(".toast.toast-pay span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"));
  /* di HP toast di atas layar bawah topbar, jauh dari struk/Cetak/Bagikan/sticky-pay */
  assert.ok(css.includes(".toast.toast-pay{left:50%;right:auto;transform:translateX(-50%);width:min(560px,92vw);max-width:92vw;top:calc(150px + env(safe-area-inset-top));bottom:auto}"));
  assert.ok(!css.includes("bottom:calc(88px + env(safe-area-inset-bottom))"));
  /* toast bayar lebih singkat: 3,5 detik */
  assert.ok(app.includes('variant==="toast-pay"?3500:6000'));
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

test("copy note Pesanan mengikuti provider: Gemini live bukan Bantuan lokal", () => {
  const ai = read("public/assets/ai.js");
  const app = read("public/assets/app.js");
  const html = read("public/index.html");
  assert.ok(ai.includes('function aiTxNoteText(provider=currentAiProvider)'));
  assert.ok(ai.includes('(provider?"AI "+provider:"Bantuan lokal")+" cuma bantu isi, cek dulu sebelum tekan Bayar."'));
  assert.ok(ai.includes('window.TilloraAiTxNoteText=()=>aiTxNoteText();'));
  assert.ok(ai.includes('currentAiProvider=provider||null;'));
  /* peringatan stok/transkrip tidak ditimpa saat heading diperbarui */
  assert.ok(ai.includes('if(note&&!note.dataset.capCodes&&['));
  /* reset sesudah bayar + cap bersih memakai note provider aktif */
  assert.ok(app.includes('capNote.textContent=defaultAiTxNote();'));
  assert.ok(app.includes('aiNote.textContent=defaultAiTxNote();'));
  assert.ok(!app.includes('aiNote.textContent="Ketik atau tekan Suara lalu bicara. Bantuan lokal'));
  /* markup awal netral, tidak mengklaim lokal sebelum health terbaca */
  assert.ok(html.includes('id="ai-tx-note">Ketik atau tekan Suara lalu bicara. Cek dulu sebelum tekan Bayar.</p>'));
});

test("toast umum lebar 560 radius 12, Urungkan tetap bisa dipencet", () => {
  const css = read("public/assets/styles.css");
  const app = read("public/assets/app.js");
  assert.ok(css.includes(".toast{position:fixed;left:50%;transform:translateX(-50%);top:calc(164px + env(safe-area-inset-top));bottom:auto;width:min(560px,92vw);max-width:92vw;"));
  assert.ok(css.includes("border-radius:12px;padding:12px 18px;z-index:70;display:flex;gap:12px;align-items:center;justify-content:center;text-align:center;"));
  assert.ok(!css.includes("border-radius:var(--pill);padding:11px 18px"));
  /* Urungkan: tombol target 40px, toast umum tidak pointer-events:none
     (hanya toast-pay yang tembus sentuhan) */
  assert.ok(css.includes(".toast button{background:none;border:0;color:#FDE68A;font-weight:800;flex:0 0 auto;min-height:40px;"));
  const general = css.match(/\.toast\{[^}]*\}/)[0];
  assert.ok(!general.includes("pointer-events:none"));
  assert.ok(app.includes('b.textContent="Urungkan"') || app.includes("Urungkan"));
  /* toast ber-Urungkan tidak sempit vertikal: min 260px, maks 92vw,
     teks dibatasi satu-dua baris */
  assert.ok(css.includes(".toast:has(button){min-width:min(260px,92vw);max-width:92vw}"));
  assert.ok(css.includes(".toast:has(button) span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}"));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v16"'));
});
