"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { publicHealth } = require("../lib/ai-service");
const root = path.join(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

test("health publik minim, detail hanya sesi login, baseUrl tidak ada", () => {
  const pub = publicHealth({}, false);
  assert.deepEqual(Object.keys(pub).sort(),
    ["app", "dbConfigured", "ok", "pinConfigured"]);
  const full = publicHealth({}, true);
  assert.ok(!("baseUrl" in full));
  assert.ok("model" in full);
});

test("security headers di vercel.json + server.js", () => {
  const vj = read("vercel.json"), srv = read("server.js");
  for (const h of ["Content-Security-Policy", "X-Content-Type-Options",
    "X-Frame-Options", "Referrer-Policy", "Permissions-Policy",
    "Strict-Transport-Security"])
    assert.ok(vj.includes(h), h);
  assert.ok(vj.includes("frame-ancestors 'none'"));
  assert.ok(srv.includes("SECURITY_HEADERS"));
  assert.ok(srv.includes("microphone=(self)"));
});

test("XSS: data user di-escape, tanpa inline onerror (CSP)", () => {
  const app = read("public/assets/app.js"), ai = read("public/assets/ai.js");
  assert.ok(!app.includes('onerror="this.remove()"'));
  for (const frag of ["escHtml(x.customer)", "escHtml(x.name)",
    "escHtml(i.name)", "escHtml(p.name)", "escHtml(input.value.trim())",
    "escHtml(x.method)", "safeImgSrc"])
    assert.ok(app.includes(frag), frag);
  assert.ok(ai.includes("escAiHtml(i.title)"));
  assert.ok(ai.includes("escAiHtml(i.body)"));
});

test("privasi AI: nomor HP pelanggan + foto tidak dikirim", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("customers: TL.S.customers.map(c=>({id:c.id,name:c.name,type:c.type}))"));
  assert.ok(!ai.includes("customers: TL.S.customers }"));
  assert.ok(!ai.includes("transactions: TL.reportRows(),"));
  assert.ok(ai.includes("tillora-pwa-v65") === false); // SW dicek di bawah
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
});
