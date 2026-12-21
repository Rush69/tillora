"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const parser = require("../lib/parser");
const localParser = require("../public/assets/local-parser");
const { aiParseTransaction } = require("../lib/ai-service");

const cat = { products:[
  {code:"BRV-001",name:"Kopi Susu Gula Aren",type:"Minuman",price:18000,stock:24},
  {code:"BRV-014",name:"Croissant Mentega",type:"Bakery",price:22000,stock:4},
  {code:"BRV-021",name:"Cinnamon Roll",type:"Bakery",price:24000,stock:2},
  {code:"SNK-004",name:"Roti Bakar Cokelat Keju",type:"Makanan Ringan",price:16000,stock:13}],
  customers:[{id:"C1",name:"Ibu Rina",type:"Member"}] };

test("contoh spesifik: 2 kopi susu 1 croissant", ()=>{
  const d = parser.parseTransaction("2 kopi susu, 1 croissant buat Bu Rina", cat);
  assert.deepEqual(d.items.map(i=>[i.code,i.qty]),[["BRV-001",2],["BRV-014",1]]);
  assert.equal(d.ambiguities.length,0);
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  assert.ok(html.includes('placeholder="Contoh: 2 kopi susu, 1 croissant buat Bu Rina"'));
  assert.ok(ai.includes("contoh: dua kopi susu, satu croissant."));
  assert.ok(!html.includes("1 roti buat") && !ai.includes("satu roti."));
});

test("susu saja boleh Kopi Susu, roti saja tidak ditebak", ()=>{
  for(const P of [parser, localParser]){
    let d = P.parseTransaction("1 susu", cat);
    assert.deepEqual(d.items.map(i=>[i.code,i.qty]),[["BRV-001",1]]);
    d = P.parseTransaction("2 kopi susu, 1 roti buat Bu Rina", cat);
    assert.deepEqual(d.items.map(i=>[i.code,i.qty]),[["BRV-001",2]]);
    assert.equal(d.ambiguities.length,1);
    assert.equal(d.ambiguities[0].term,"roti");
    assert.equal(d.ambiguities[0].qty,1);
    assert.ok(d.ambiguities[0].question.includes("Menu roti yang mana?"));
    assert.deepEqual(d.ambiguities[0].options.map(o=>o.code),
      ["BRV-014","BRV-021","SNK-004"]);
    assert.ok(d.note.includes("belum masuk pesanan"));
    // spesifik tetap jalan
    d = P.parseTransaction("1 roti bakar", cat);
    assert.deepEqual(d.items.map(i=>i.code),["SNK-004"]);
    assert.equal(d.ambiguities.length,0);
    // tanpa koma, qty kata
    d = P.parseTransaction("satu susu satu roti", cat);
    assert.deepEqual(d.items.map(i=>i.code),["BRV-001"]);
    assert.equal(d.ambiguities[0].qty,1);
  }
});

test("AI provider menebak roti dibuang server, pilihan ditanya", async ()=>{
  const env = { GEMINI_API_KEY:"test-key", GEMINI_MODEL:"gemini-2.5-flash" };
  const fetchImpl = async ()=>({ ok:true, json: async ()=>({
    candidates:[{ content:{ parts:[{ text: JSON.stringify({
      customerName:"Ibu Rina",
      items:[{code:"BRV-001",qty:2},{code:"SNK-004",qty:1}], unknown:[] }) }] } }],
    usageMetadata:{ totalTokenCount:10 } }) });
  const d = await aiParseTransaction(
    { text:"2 kopi susu, 1 roti buat Bu Rina", products:cat.products, customers:cat.customers },
    { env, fetchImpl });
  assert.equal(d.mode,"gemini-live");
  assert.deepEqual(d.items.map(i=>[i.code,i.qty]),[["BRV-001",2]]);
  assert.equal(d.ambiguities.length,1);
  assert.ok(d.note.includes("Menu roti yang mana?"));
});

test("UI pilihan roti: tombol, klik baru masuk draft", ()=>{
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  assert.ok(html.includes('id="ai-ambiguity"'));
  assert.ok(ai.includes("renderAmbiguity(d.ambiguities)"));
  assert.ok(ai.includes("ai-amb-btn"));
  assert.ok(ai.includes("TL.S.draft.items.push"));
  assert.ok(css.includes(".ai-amb-btn{min-height:44px"));
});
