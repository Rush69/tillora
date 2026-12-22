"use strict";
const test=require("node:test"), assert=require("node:assert");
const fs=require("node:fs"), path=require("node:path");
const root=path.join(__dirname,"..");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const parser=require("../public/assets/local-parser.js");
const products=[
 {code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:24,type:"Minuman"},
 {code:"BAK-001",name:"Croissant Mentega",price:22000,stock:1,type:"Bakery"}];
const customers=[{id:"C1",name:"Ibu Rina",type:"Member"}];

test("v44 local confident: kalimat Rico bersih, qty=stok bukan capped",()=>{
  const d=parser.parseTransaction("Dua kopi susu, satu kroisan buat Bu Rina",
    {products,customers});
  assert.equal(d.items.length,2);
  assert.equal(d.customer.name,"Ibu Rina");
  assert.deepEqual(d.unknown,[]); assert.deepEqual(d.ambiguities,[]);
  assert.deepEqual(d.capped,[]); assert.deepEqual(d.outOfStock,[]);
});
test("v44 local-first UI: instan + verifikasi latar, beda pendapat tidak mengubah cart",()=>{
  const ai=read("public/assets/ai.js");
  assert.match(ai,/function localConfident/);
  assert.match(ai,/Terisi instan lokal · AI "\+\(currentAiProvider/);
  assert.match(ai,/verifyInBackground\(text,localFirst,meta,note\)/);
  assert.match(ai,/providerLabelFromMode\(d\)/);
  assert.match(ai,/Keranjang tidak diubah/);
  assert.match(ai,/d\.customerName&&!d\.customer\) return null/);
});
test("v44 qty badge: qty=stok tidak ada badge disesuaikan",()=>{
  const app=read("public/assets/app.js");
  assert.doesNotMatch(app,/badge stock-max/);
  assert.match(app,/i\.qty>\(prod\.stock\?\?0\)\?\{i,prod\}:null/);
});
test("v44 invoice satu sumber: receiptNo mengganti layar, sementara dilabeli",()=>{
  const app=read("public/assets/app.js");
  assert.match(app,/const txNo=tx=>tx\.receiptNo\|\|tx\.id/);
  assert.match(app,/function refreshReceiptViews\(\)/);
  assert.match(app,/refreshReceiptViews\(\); \/\* receiptNo server/);
  assert.match(app,/nomor sementara, menunggu server/);
  // cetak/bagi/riwayat semua txNo dari tx terkini
  assert.match(app,/title:"Struk "\+txNo\(tx\)/);
  assert.match(app,/escHtml\(txNo\(x\)\)/);
});
test("v44 prompt katalog ramping code|nama tanpa harga + SW v44",()=>{
  const svc=read("lib/ai-service.js");
  assert.match(svc,/Data pesanan \(JSON/);
  assert.doesNotMatch(svc,/code\|nama\|harga/);
  assert.match(read("public/sw.js"),/tillora-pwa-v65/);
});
