"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {mergeStates,cleanState}=require("../lib/turso");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
test("merge: tombstone undo tidak hidup lagi, edit/restock terbaru menang",()=>{
 const server={products:[{id:"A",stock:2,_updatedAt:"2026-12-21T10:00:00Z"}],customers:[{id:"C1",name:"Lama"}],transactions:[],seq:4113,tombstones:{products:[],customers:["C1"],transactions:[]}};
 const stale={products:[{id:"A",stock:9,_updatedAt:"2026-12-21T09:00:00Z"}],customers:[{id:"C1",name:"Basi"}],transactions:[],seq:4113,tombstones:{products:[],customers:[],transactions:[]}};
 const m=mergeStates(server,stale);
 assert.equal(m.customers.length,0);assert.equal(m.products[0].stock,2);
 const restock=structuredClone(stale);restock.products[0]={id:"A",stock:20,_updatedAt:"2026-12-21T11:00:00Z"};
 assert.equal(mergeStates(server,restock).products[0].stock,20);
 assert.equal(cleanState({...stale,tombstones:{customers:["C1"]}}).customers.length,0);
});
test("stale/undo/zoom: pull 5s, bayar cek segar, undo by id+tombstone, zoom bebas",()=>{
 const app=read("public/assets/app.js"),html=read("public/index.html");
 assert.ok(app.includes("syncPull(false);},5000)"));
 assert.ok(app.includes("async function pay()"));
 assert.ok(app.includes("await syncPull(false);"));
 assert.ok(app.includes("addTombstone(kind,rec.id)"));
 assert.ok(app.includes("S[kind]=S[kind].filter(x=>x.id!==rec.id)"));
 assert.ok(!app.includes("list.indexOf(rec)"));
 assert.ok(!html.includes("user-scalable=no")&&!html.includes("maximum-scale"));
 assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
 assert.equal(read("docs/assets/app.js"),app);
});
