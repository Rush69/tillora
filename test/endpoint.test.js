"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
process.env.NEBIUS_API_KEY = ""; // paksa fallback lokal, tanpa jaringan
process.env.TILLORA_PIN="pin-test-endpoint";
const { server } = require("../server");
let base, cookie="";
before(async ()=>{ await new Promise(r=>server.listen(0,r));
  base = `http://127.0.0.1:${server.address().port}`;
  const denied = await fetch(base+"/api/state");
  assert.equal(denied.status,401); /* tanpa login state terkunci */
  const login = await fetch(base+"/api/login",{method:"POST",
    headers:{"content-type":"application/json",cookie},
    body:JSON.stringify({user:"kasir",pin:"pin-test-endpoint"})});
  assert.equal(login.status,200);
  cookie = login.headers.get("set-cookie").split(";")[0];
  assert.match(login.headers.get("set-cookie"),/HttpOnly/); });
after(()=>server.close());

test("health jujur fallback lokal", async ()=>{
  const d = await (await fetch(base+"/api/health")).json();
  assert.equal(d.ok,true); assert.equal(d.aiMode,undefined); /* health publik tanpa aiMode */
  assert.equal(d.model,undefined); assert.equal(d.baseUrl,undefined); assert.equal(d.pinConfigured,true); /* health publik minim */
});
test("parse-transaction fallback draft + approval", async ()=>{
  const d = await (await fetch(base+"/api/ai/parse-transaction",{method:"POST",
    headers:{"content-type":"application/json",cookie},body:JSON.stringify({
      text:"2 kopi 1 croissant untuk Ibu Rina",
      products:[{id:"BRV-001",code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000},
                {id:"BRV-014",code:"BRV-014",name:"Croissant Mentega",price:22000}],
      customers:[{id:"CUST-0042",name:"Ibu Rina",type:"Member"}]})})).json();
  assert.equal(d.mode,"fallback-lokal"); assert.equal(d.needsApproval,true);
  assert.equal(d.items.length,2); assert.equal(d.customer.name,"Ibu Rina");
});
test("insight + parse-master + static + 404", async ()=>{
  const ins = await (await fetch(base+"/api/ai/insight",{method:"POST",
    headers:{"content-type":"application/json",cookie},
    body:JSON.stringify({transactions:[],products:[]})})).json();
  assert.equal(ins.mode,"fallback-lokal"); assert.ok(ins.insights.length>=1);
  const m = await (await fetch(base+"/api/ai/parse-master",{method:"POST",
    headers:{"content-type":"application/json",cookie},
    body:JSON.stringify({text:"produk Kopi Susu harga 18000 kategori Minuman"})})).json();
  assert.equal(m.kind,"product"); assert.equal(m.price,18000);
  const home = await fetch(base+"/"); assert.equal(home.status,200);
  assert.match(await home.text(),/Tulis atau ucapkan pesanan, mengecek AI…/);
  assert.equal((await fetch(base+"/tidak-ada")).status,404);
  assert.equal((await fetch(base+"/../server.js")).status,404);
});
