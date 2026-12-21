"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("view terakhir dipertahankan, enter tidak reset Beranda",()=>{
  const app=read("public/assets/app.js");
  assert.ok(app.includes('const VIEW_KEY="tillora-last-view"'));
  assert.ok(app.includes("localStorage.setItem(VIEW_KEY,v)"));
  assert.ok(app.includes('go(currentView||"dashboard",{force:true})'));
  assert.ok(!app.includes('setTimeout(()=>go("dashboard"),350)'));
  assert.ok(app.includes('if(!$("#app").hidden)return;'));
  assert.ok(app.includes("v===currentView"));
});
test("textarea AI wrap 2 baris, Enter submit",()=>{
  const html=read("public/index.html"),css=read("public/assets/styles.css"),ai=read("public/assets/ai.js");
  assert.ok(html.includes('<textarea id="ai-tx-input" rows="2"'));
  assert.ok(css.includes(".ai-row textarea{resize:none;overflow-wrap:anywhere;white-space:pre-wrap"));
  assert.ok(ai.includes('e.key==="Enter"&&!e.shiftKey'));
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v14"'));
});
