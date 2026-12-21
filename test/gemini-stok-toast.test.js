"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const app = read("public/assets/app.js"), ai = read("public/assets/ai.js"),
      css = read("public/assets/styles.css");

test("Gemini: warning amber qty disesuaikan stok + label dibatasi stok maks", () => {
  assert.ok(app.includes('badge stock-max">Qty disesuaikan · dibatasi stok maks ${stock}'));
  assert.ok(css.includes(".badge.stock-max{background:var(--amber-bg);color:var(--amber)"));
  assert.ok(css.includes("#ai-tx-note.stock-warning{background:#FEF3C7;border:1px solid #F59E0B;color:#92400E"));
  assert.ok(ai.includes('note.classList.add("stock-warning")'));
  assert.ok(ai.includes("Qty ${it.name} disesuaikan stok, dibatasi stok maks ${stock}"));
  /* over stok tetap merah, bukan amber */
  assert.ok(app.includes('badge stock-warn">Stok cuma ${stock}'));
  assert.ok(css.includes("#ai-tx-note.stock-danger{"));
});

test("Gemini: tombol + disabled saat qty mentok stok maks", () => {
  assert.ok(app.includes('atMax=stock!=null&&stock>0&&i.qty>=stock'));
  assert.ok(app.includes('${atMax||over?"disabled aria-disabled=\\"true\\" title=\\"Sudah dibatasi stok maks\\"":""}'));
  assert.ok(css.includes(".qty button:disabled{opacity:.35;cursor:not-allowed}"));
});

test("Gemini: toast umum di bawah heading, toast stok amber, batal tetap bawah", () => {
  assert.ok(css.includes(".toast{position:fixed;left:50%;transform:translateX(-50%);top:calc(164px + env(safe-area-inset-top));bottom:auto;"));
  assert.ok(css.includes("@media(max-width:1023px){.toast{top:calc(150px + env(safe-area-inset-top))}}"));
  assert.ok(css.includes(".toast.toast-warn{background:#FEF3C7;color:#92400E;border:1px solid #F59E0B"));
  assert.ok(css.includes(".toast.toast-wide{left:12px;right:12px;transform:none;top:auto;bottom:calc(12px"));
  assert.ok(app.includes('toast(`Qty ${i.name} disesuaikan stok, dibatasi stok maks ${stock}.`,null,"toast-warn")'));
});

test("Gemini: harga satuan @Rp, hitungan item, Draf tersimpan", () => {
  assert.ok(app.includes('<span class="unit-price">@${rp(i.price)}</span>'));
  assert.ok(css.includes(".unit-price{display:block;"));
  assert.ok(app.includes('`${itemCount} item`'));
  assert.ok(ai.includes("item). Cek dulu, lalu tekan Bayar."));
  assert.ok(app.includes('"Draf tersimpan "+fmtTime(new Date())+" WIB"'));
  assert.ok(app.includes('"Draf tersimpan "+fmtTime(S.draft.savedAt)+" WIB"'));
  assert.ok(!app.includes('"Tersimpan "+fmtTime'));
});

test("SW cache naik v16", () => {
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v16"'));
});
