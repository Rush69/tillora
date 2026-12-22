"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("v49 RBAC void strict: tombol hanya canVoid===true, server owner-only tetap",()=>{
 const app=read("public/assets/app.js");
 assert.ok(app.includes('authState.canVoid===true'));
 assert.ok(!app.includes('authState.canVoid!==false'));
 assert.ok(app.includes('if(authState.canVoid!==true)'));
 assert.ok(read("api/state.js").includes("requireOwnerVoid: ownerExists"));
 assert.ok(read("lib/turso.js").includes('void-denied'));
 assert.ok(read("api/session.js").includes('canVoid: !!s && (!ownerExists || s.role === "owner")'));
});
test("v49 heading netral + latency + skeleton + receipt pending + chart + restock",()=>{
 const html=read("public/index.html"),ai=read("public/assets/ai.js"),app=read("public/assets/app.js"),css=read("public/assets/styles.css");
 assert.ok(html.includes("mengecek AI…")&&!html.includes("dibantu lokal"));
 assert.ok(ai.includes("aiProviderKnown")&&ai.includes("latencyMs"));
 assert.ok((html.match(/class="skeleton"/g)||[]).length>=3);
 assert.ok(app.includes("syncReceiptActionState")&&app.includes("Menunggu nomor struk"));
 assert.ok(app.includes("labelStep")&&css.includes(".chart.single .bar{max-width:56px"));
 assert.ok(read("public/assets/local-parser.js").includes("restok sekarang"));
 assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
});
