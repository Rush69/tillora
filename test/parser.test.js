"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseTransaction, parseMaster, localInsight } = require("../lib/parser");

const catalog = {
  products:[
    {id:"BRV-001",code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:24},
    {id:"BRV-014",code:"BRV-014",name:"Croissant Mentega",price:22000,stock:4}],
  customers:[{id:"CUST-0042",name:"Ibu Rina",type:"Member"}]
};

test("parse kalimat natural tanpa koma", ()=>{
  const d = parseTransaction("2 kopi 1 croissant untuk Ibu Rina", catalog);
  assert.equal(d.customer.name,"Ibu Rina");
  assert.deepEqual(d.items.map(i=>[i.code,i.qty,i.price]),
    [["BRV-001",2,18000],["BRV-014",1,22000]]);
  assert.equal(d.needsApproval,true);
});
test("qty kata + item tak dikenal dilaporkan", ()=>{
  const d = parseTransaction("dua kopi, satu donat", catalog);
  assert.equal(d.items[0].qty,2);
  assert.ok(d.unknown.length>=1);
});
test("tanpa pelanggan tetap draft", ()=>{
  const d = parseTransaction("1 croissant", catalog);
  assert.equal(d.customer,null); assert.equal(d.items.length,1);
});
test("parse master produk & pelanggan", ()=>{
  const p = parseMaster("produk Kopi Susu harga 18000 kategori Minuman");
  assert.deepEqual([p.kind,p.price,p.type],["product",18000,"Minuman"]);
  const c = parseMaster("pelanggan Ibu Rina 0812-0000-0042 member");
  assert.equal(c.kind,"customer"); assert.equal(c.type,"Member");
});
test("insight lokal terlaris + stok menipis", ()=>{
  const d = localInsight({ products:catalog.products, transactions:[
    {status:"lunas",total:40000,items:[{name:"Kopi Susu Gula Aren",qty:2}]},
    {status:"void",total:99999,items:[{name:"Croissant Mentega",qty:9}]}]});
  assert.equal(d.omzet,40000);
  assert.equal(d.topProducts[0].name,"Kopi Susu Gula Aren");
  assert.equal(d.lowStock[0].name,"Croissant Mentega");
  assert.equal(d.insights.length,3);
});
