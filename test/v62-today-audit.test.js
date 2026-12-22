"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("v62 pending queue same cashier only",()=>{
 const s=read("public/assets/app.js");
 assert.ok(s.includes("rest._pendingOwner=pendingOwnerKey"));
 assert.ok(s.includes("q._pendingOwner!==pendingOwnerKey(user)"));
 assert.ok(s.includes("await restorePending(d.user)"));
 assert.ok(s.includes("await restorePending(d.user||u)"));
});
test("v62 health origin gate + minimal public + revocation wording + SW",()=>{
 assert.ok(read("api/health.js").includes("auth.checkOrigin(req)"));
 assert.ok(read("server.js").includes('url.pathname==="/api/health"){ if(!auth.checkOrigin(req))'));
 const {publicHealth}=require("../lib/ai-service");
 assert.deepEqual(Object.keys(publicHealth({},false)).sort(),
  ["app","dbConfigured","ok","pinConfigured"]);
 assert.ok(!read("README.md").includes("instant session revocation"));
 assert.ok(read("README.md").includes("in-memory per instance"));
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
 assert.equal(read("docs/sw.js"),read("public/sw.js"));
 assert.equal(read("docs/assets/app.js"),read("public/assets/app.js"));
});
