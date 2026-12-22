"use strict";
const test = require("node:test"), assert = require("node:assert/strict"),
  fs = require("node:fs"), path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("v59 admin-report origin gate before guard/data, all methods", async () => {
  const src = read("api/admin-report.js");
  assert.match(src, /checkOrigin\(req\)[\s\S]*guardLive\(req\)/);
  const { handleAdminReport } = require("../api/admin-report");
  for (const method of ["GET", "HEAD", "POST"]) {
    let out;
    await handleAdminReport(
      { method, url: "/api/admin-report?format=csv",
        headers: { host: "tillora.test",
          origin: "https://evil.example" } },
      {}, (res, code, obj) => { out = { code, obj }; },
      { getSharedState: async () => {
          throw new Error("data must not be read cross-origin"); } });
    assert.equal(out.code, 403, method);
    assert.match(out.obj.error, /origin tidak diizinkan/);
  }
  /* Sec-Fetch-Site cross-site juga ditolak walau tanpa Origin. */
  let out;
  await handleAdminReport(
    { method: "GET", url: "/api/admin-report",
      headers: { host: "tillora.test",
        "sec-fetch-site": "cross-site" } },
    {}, (res, code, obj) => { out = { code, obj }; });
  assert.equal(out.code, 403);
});

test("v59 throttle copy states scope and consequence accurately", () => {
  const h = read("lib/login-handler.js");
  /* Kunci akun: nama saja, berlaku semua jaringan, PIN benar pun
     ditolak, ganti jaringan tidak membantu, pemilik bisa buka. */
  assert.match(h, /Akun ini terkunci sementara/);
  assert.match(h, /berlaku dari jaringan mana pun/);
  assert.match(h, /PIN yang benar pun belum bisa masuk/);
  assert.match(h, /ganti jaringan " \+\s*"tidak membantu/);
  assert.match(h, /minta pemilik membuka kunci/);
  assert.doesNotMatch(h, /Kunci akun ini saja \(bukan jaringan\)/);
  /* Rem jaringan: bukan kunci akun, PIN benar tetap masuk. */
  assert.match(h, /Rem jaringan aktif/);
  assert.match(h, /PIN kamu belum tentu salah/);
  assert.match(h, /akunmu tidak terkunci/);
});

test("v59 bootstrap text conditional on server availability", () => {
  const html = read("public/admin.html");
  assert.doesNotMatch(html, /PIN bersama lama/);
  assert.match(html,
    /id="admin-login-hint">Masuk pakai nama \+ PIN pemilik sendiri\.</);
  const js = read("public/assets/admin.js");
  assert.match(js, /bootstrapAvailable\s*\?/);
  assert.match(js, /Pengaturan awal: masuk pakai nama bebas \+ PIN bersama/);
  assert.match(js, /d\.bootstrapAvailable/);
  for (const f of ["api/session.js", "server.js"]) {
    const s = read(f);
    assert.match(s, /bootstrapAvailable/, f);
    assert.match(s, /st\.count===0|st\.count === 0/, f);
  }
});

test("v59 eval latency rows + structured-output wording + demo scope", () => {
  const readme = read("README.md"), devpost = read("DEVPOST-DRAFT.md"),
    evalReport = read("eval/EVAL-REPORT.md");
  for (const doc of [readme, devpost]) {
    assert.match(doc, /2\.46 s/);
    assert.match(doc, /2\.68 s/);
    assert.match(doc, /0\.41 ms/);
    assert.doesNotMatch(doc,
      /documented structured-output mode for Nemotron/);
    assert.match(doc, /did not verify or use/);
    assert.match(doc, /demo-store|demo data/);
    assert.match(doc, /22 Dec 2026/);
    assert.match(doc, /not a real cafe|not\s+\n?\s*a real cafe/);
  }
  assert.match(readme, /\| Avg latency \| p95 latency \|/);
  assert.match(readme, /identical by\s*\nconstruction/);
  assert.match(evalReport, /p95 2\.68 dtk/);
  assert.match(evalReport, /identik by construction/);
});

test("v59 SW cache + docs mirror", () => {
  assert.match(read("public/sw.js"), /tillora-pwa-v65/);
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
  assert.equal(read("docs/admin.html"), read("public/admin.html"));
  assert.equal(read("docs/assets/admin.js"),
    read("public/assets/admin.js"));
});
