"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path");
const { buildCopilotFacts, copilotTextIssue, localCopilotAnswer, formatDayId } =
  require("../lib/owner-copilot");
const { aiOwnerCopilot } = require("../lib/ai-service");
const RANGE={from:"2026-12-01",to:"2026-12-22",spanDays:22};
const STATE={products:[{name:"Kopi Susu Gula Aren",stock:2},
 {name:"Croissant Mentega",stock:0},{name:"Cinnamon Roll",stock:0}],
 transactions:[
 {date:"2026-12-21T03:00:00Z",method:"QRIS",cashier:"Utama",status:"lunas",subtotal:900000,discount:0,total:900000,items:[{name:"Kopi Susu Gula Aren",qty:29,price:18000}]},
 {date:"2026-12-22T03:00:00Z",method:"Tunai",cashier:"Rava",status:"lunas",subtotal:100000,discount:0,total:100000,items:[{name:"Kopi Susu Gula Aren",qty:1,price:18000}]}]};
const reply=c=>({ok:true,status:200,json:async()=>({model:"m",choices:[{message:{content:c}}]})});

test("v57 klaim lebih cepat/aman ditolak, kalimat lokal", async()=>{
 assert.equal(copilotTextIssue("QRIS lebih cepat dan lebih aman",[]),"klaim-tidak-berdasar");
 const d=await aiOwnerCopilot({question:"QRIS vs tunai?",range:RANGE,state:STATE},
  {env:{NEBIUS_API_KEY:"test"},retryDelayMs:0,logImpl:()=>{},
   fetchImpl:async()=>reply(JSON.stringify({factIds:["bayar-qris"],sentence:"QRIS lebih cepat dan lebih aman"}))});
 assert.equal(d.sentenceSource,"lokal");
 assert.doesNotMatch(d.summary,/lebih (cepat|aman)/i);
});
test("v57 omzet buka hari puncak 21 Des 2026 + rekomendasi restok",()=>{
 assert.equal(formatDayId("2026-12-21"),"21 Des 2026");
 const b=buildCopilotFacts(STATE,RANGE);
 const a=localCopilotAnswer("omzet periode ini?",b);
 assert.match(a.summary,/^Hari puncak 21 Des 2026 menyumbang Rp900\.000/);
 assert.match(a.recommendation,/Restok dulu Cinnamon Roll \(sisa 0\), Croissant Mentega \(sisa 0\), Kopi Susu Gula Aren \(sisa 2\) sebelum promosi/);
 assert.match(b.facts.find(f=>f.id==="hari-terbaik").text,/^21 Des 2026/);
});
test("v57 Utama (PIN lama) + menu buka semua habis + dedupe promosi",()=>{
 const b=buildCopilotFacts(STATE,RANGE);
 assert.ok(b.facts.some(f=>f.label==="Kasir Utama (PIN lama)"));
 assert.match(localCopilotAnswer("per kasir?",b).summary,/Utama \(PIN lama\)/);
 const a=localCopilotAnswer("menu laris dan stok restok?",b);
 assert.match(a.summary,/2 menu stoknya habis \(Cinnamon Roll, Croissant Mentega\)/);
 const cross=b.facts.find(f=>f.id==="silang-terlaris-kritis");
 assert.doesNotMatch(cross.text,/sebelum promosi/);
 assert.equal((a.recommendation.match(/sebelum promosi/g)||[]).length,1);
});
test("v57 SW v57",()=>{
 assert.ok(fs.readFileSync(path.join(__dirname,"..","public/sw.js"),"utf8")
  .includes('const CACHE = "tillora-pwa-v65"'));
});
