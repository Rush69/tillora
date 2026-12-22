"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

/* Jalankan helper asli dari app.js dengan DOM stub minimal. */
function harness(items) {
  const els = {};
  const el = sel => els[sel] || (els[sel] = {
    value: "", textContent: "", hidden: false, innerHTML: "",
    dataset: {}, classList: { add() {}, remove() {} } });
  el("#cust-input").value = "Ibu Rina";
  el("#ai-tx-input").value = "2 kopi susu, 1 croissant buat Bu Rina";
  el("#cash-in").value = "100000";
  const S = { draft: {
    customer: { id: "CUST-0042", name: "Ibu Rina", type: "Member" },
    items, method: "Tunai", savedAt: "2026-12-22T05:11:00.000Z",
    paymentKey: "k" } };
  let undo = null;
  const ctx = { S, $: el, defaultAiTxNote: () => "note-default",
    autosave() {}, renderTicket() {},
    toast: (msg, fn) => { undo = fn; } };
  const app = read("public/assets/app.js");
  const start = app.indexOf("function clearDraftContext()");
  const end = app.indexOf("function addItem(p)");
  assert.ok(start > 0 && end > start);
  vm.runInNewContext(app.slice(start, end), ctx);
  return { S, els, ctx, undo: () => undo && undo() };
}
const kopi = () => ({ code: "BRV-001", name: "Kopi Susu Gula Aren", qty: 2, price: 18000 });
const croissant = () => ({ code: "BRV-014", name: "Croissant Mentega", qty: 1, price: 22000 });

test("v40 hapus item terakhir: pelanggan + konteks ikut bersih", () => {
  const h = harness([croissant()]);
  h.ctx.removeDraftItem(0);
  assert.deepEqual(h.S.draft.items, []);
  assert.equal(h.S.draft.customer, null); // diskon member ikut hilang
  assert.equal(h.S.draft.method, "QRIS");
  assert.equal(h.S.draft.paymentKey, undefined);
  assert.equal(h.els["#cust-input"].value, "");
  assert.equal(h.els["#ai-tx-input"].value, "");
  assert.equal(h.els["#cash-in"].value, "");
  // Urungkan memulihkan item + pelanggan + metode
  h.undo();
  assert.equal(h.S.draft.items.length, 1);
  assert.equal(h.S.draft.customer.name, "Ibu Rina");
  assert.equal(h.S.draft.method, "Tunai");
  assert.equal(h.els["#cust-input"].value, "Ibu Rina");
});

test("v40 hapus sebagian: pelanggan tetap, metode tetap", () => {
  const h = harness([kopi(), croissant()]);
  h.ctx.removeDraftItem(1);
  assert.deepEqual(h.S.draft.items.map(i => i.code), ["BRV-001"]);
  assert.equal(h.S.draft.customer.name, "Ibu Rina");
  assert.equal(h.S.draft.method, "Tunai");
  assert.equal(h.els["#cust-input"].value, "Ibu Rina");
  assert.notEqual(h.els["#ai-tx-input"].value, "");
});

test("v40 minus qty 1 + qty 0 memakai jalur hapus yang sama", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("if(i.qty<=1){removeDraftItem(idx);return;}"));
  assert.ok(app.includes("if(v===0){removeDraftItem(idx);return;}"));
  assert.ok(app.includes('data-remove="${idx}"'));
  assert.ok(app.includes("b.onclick=()=>removeDraftItem(+b.dataset.remove)"));
  assert.ok(app.includes('min="0"'));
  // pola lama: minus berhenti di 1 / qty 0 ditolak
  assert.ok(!app.includes("i.qty=Math.max(1,i.qty-1)"));
});

test("v40 keranjang kosong: tanpa badge Belum dibayar + tanpa baris pelanggan", () => {
  const app = read("public/assets/app.js");
  const html = read("public/index.html");
  assert.ok(app.includes("ticketCust.hidden=S.draft.items.length===0;"));
  assert.ok(app.includes('draftBadge.textContent="● Belum dibayar";'));
  assert.ok(app.includes("else if(!draftBadge.classList.contains(\"green\"))draftBadge.hidden=true;"));
  assert.ok(html.includes('id="draft-badge" hidden'));
  assert.ok(html.includes('id="ticket-cust" hidden'));
  // sesudah bayar badge tidak lagi dipaksa Belum dibayar di keranjang kosong
  assert.ok(!app.includes('renderTicket();$("#draft-badge").textContent="● Belum dibayar"'));
});

test("v40 cache service worker naik", () => {
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
