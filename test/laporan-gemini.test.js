"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path");
const { aiInsight }=require("../lib/ai-service");
const { localInsight }=require("../lib/parser");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
const reply=obj=>({ok:true,status:200,json:async()=>({modelVersion:"gemini-2.5-flash",
 candidates:[{content:{parts:[{text:JSON.stringify(obj)}]}}],usageMetadata:{totalTokenCount:9}})});
const products=[
 {code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:12},
 {code:"SNK-001",name:"Kentang Goreng",price:18000,stock:17},
 {code:"BRV-021",name:"Cinnamon Roll",price:24000,stock:0}];
const body={products,favorites:["BRV-001","SNK-001"],transactions:[
 {status:"lunas",total:100000,items:[{name:"Kopi Susu Gula Aren",qty:19},{name:"Kentang Goreng",qty:7},{name:"Cinnamon Roll",qty:6}]}]};

test("Laporan: backend filter nonFavorite + whitelist + judul kunci",()=>{
 const d=localInsight(body);
 assert.deepEqual(d.nonFavoriteTop,[{name:"Cinnamon Roll",qty:6}]);
 assert.ok(d.menuNames.includes("Kentang Goreng"));
 assert.deepEqual(d.insights.map(i=>i.title),["Menu paling laris","Stok mulai habis","Ide promo"]);
});

test("Laporan Gemini salah favorit + menu karangan + Bundling ditolak per kartu",async()=>{
 let sent="";
 const d=await aiInsight(body,{env:{GEMINI_API_KEY:"test"},fetchImpl:async(u,o)=>{
   sent=o.body; return reply({insights:[
    {title:"Saran Menu Favorit & Ide Promo",body:"Menu yang belum masuk daftar favorit adalah Kentang Goreng (7 terjual)."},
    {title:"Status Stok Menipis & Kritis",body:"Cinnamon Roll sisa 0 (kritis). Siapkan stok lagi."},
    {title:"Promo",body:"Ide promo adalah Bundling Kentang Goreng dengan Es Espresso."}]})}});
 assert.equal(d.mode,"gemini-live");
 assert.deepEqual(d.insights.map(i=>i.title),["Menu paling laris","Stok mulai habis","Ide promo"]);
 assert.ok(!d.insights[0].body.includes("Kentang Goreng belum"));
 assert.ok(d.insights[0].body.includes("Cinnamon Roll belum tampil di Menu favorit pada halaman Pesanan"));
 assert.ok(d.insights[1].body.includes("Cinnamon Roll sisa 0"));
 assert.ok(!JSON.stringify(d.insights).includes("Es Espresso"));
 assert.ok(!JSON.stringify(d.insights).includes("Bundling"));
 assert.ok(sent.includes("nonFavoriteTop")&&sent.includes("whitelist"));
});

test("Laporan UI: bintang tidak dobel, periode pendek, SW v20",()=>{
 const html=read("public/index.html"), ai=read("public/assets/ai.js"), css=read("public/assets/styles.css");
 assert.ok(html.includes('ai-insight-icon" aria-hidden="true">✦</span><strong id="ai-insight-title">Ringkasan otomatis'));
 assert.ok(!html.includes('id="ai-insight-title">✦'));
 assert.ok(ai.includes('meta.textContent = "berdasarkan periode ini";'));
 assert.ok(css.includes(".ai-meta{")&&css.includes("white-space:normal"));
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
