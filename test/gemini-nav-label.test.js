"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("nav sticky: latar blur penuh, bukan gradasi transparan", () => {
  const css = read("public/assets/styles.css");
  const topbar = css.match(/\.topbar\{[^}]+\}/)[0];
  assert.ok(topbar.includes("position:sticky"));
  assert.ok(topbar.includes("background:rgba(244,243,239,.85)"));
  assert.ok(topbar.includes("backdrop-filter:blur(14px) saturate(1.4)"));
  assert.ok(topbar.includes("-webkit-backdrop-filter:blur(14px) saturate(1.4)"));
  assert.ok(topbar.includes("border-bottom:1px solid var(--hairline)"));
  assert.ok(!topbar.includes("linear-gradient"));
  assert.ok(!topbar.includes("transparent"));
});

test("kasir aktif: tidak ada titik sisa (dot + pemisah ·) di cashier-bar", () => {
  const html = read("public/index.html");
  const bar = html.match(/<div class="cashier-bar"[^>]*>.*?<\/div>/)[0];
  assert.ok(bar.includes("Kasir aktif:"));
  assert.ok(bar.includes('id="dash-shift-btn"'));
  assert.ok(!bar.includes('class="dot"'));
  assert.ok(!bar.includes("<span aria-hidden=\"true\">·</span>"));
});

test("label data: tersinkron di semua perangkat, bukan browser & PWA", () => {
  const app = read("public/assets/app.js");
  const ai = read("public/assets/ai.js");
  assert.ok(app.includes('setDbMode("Data tersinkron di semua perangkat")'));
  assert.ok(ai.includes('"✦ Bantuan lokal · data tersinkron di semua perangkat"'));
  for (const src of [app, ai, read("public/index.html")]) {
    assert.ok(!src.includes("browser & PWA"));
    assert.ok(!src.includes("Data bersama tersambung"));
  }
});
