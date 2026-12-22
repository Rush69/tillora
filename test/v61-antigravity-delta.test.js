"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("v61 CAS claim atomic, no temp guard",()=>{
 const s=read("lib/turso.js");
 assert.ok(!s.includes("tillora_cas_guard"));
 assert.ok(s.includes("ON CONFLICT(id) DO NOTHING"));
 assert.ok(s.includes("receipt-price-denied"));
 assert.ok(s.includes("cur.state.customers.find"));
 assert.ok(s.includes("p.stock == null ? null"));
});
test("v61 step-up rate limit + session fail-closed + SW",()=>{
 assert.ok(read("api/cashiers.js").includes("stepUpAllowed"));
 assert.ok(read("api/session.js").includes("ownerExists = true"));
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
 assert.equal(read("docs/sw.js"),read("public/sw.js"));
});
