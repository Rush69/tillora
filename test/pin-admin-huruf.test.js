"use strict";
/* PIN bersama pemilik campuran huruf+angka+@ : halaman /admin
   tidak boleh mengunci keyboard HP ke angka saja (inputmode
   numeric), dan PIN per kasir baru boleh huruf/angka/@ juga. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");

test("admin: input PIN tidak dikunci keyboard angka", () => {
  const html = read("public/admin.html");
  assert.doesNotMatch(html, /id="admin-pass"[^>]*inputmode="numeric"/);
  assert.doesNotMatch(html, /id="cashier-pin"[^>]*inputmode="numeric"/);
  assert.match(html, /id="admin-pass"[^>]*autocapitalize="none"/);
  assert.match(read("public/index.html"),
    /id="login-pass"[^>]*autocapitalize="none"/);
  assert.match(read("public/assets/admin.js"),
    /\^\[A-Za-z0-9@\]\{6,32\}\$/);
});

test("PIN huruf+angka+@ diterima, yang lain ditolak", () => {
  assert.deepEqual(auth.validateCashierInput("Rico", "Kopi@2026x", "owner"),
    { name: "Rico", pin: "Kopi@2026x", role: "owner" });
  assert.ok(auth.validateCashierInput("Rico", "abc@1", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "Kopi#2026", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "Kopi 2026", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "password", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "@@@@@@", "owner").error);
  assert.ok(auth.validateCashierInput("Rico", "x".repeat(33), "owner").error);
});

test("login PIN bersama huruf+angka+@ + hash kasir @", () => {
  const env = { TILLORA_PIN: "Rahasia@123" };
  assert.equal(auth.checkPin("Rahasia@123", env), true);
  assert.equal(auth.checkPin("rahasia@123", env), false);
  assert.deepEqual(auth.checkCashierInfo("Rico", "Rahasia@123", env),
    { name: "Rico", role: "cashier" });
  const h = auth.hashCashierPin("Kopi@2026x");
  assert.equal(auth.verifyCashierPinHash("Kopi@2026x", h), true);
  assert.equal(auth.verifyCashierPinHash("Kopi@2026y", h), false);
  assert.ok(!h.includes("Kopi@2026x"));
});
