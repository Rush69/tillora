"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path");
const { aiInsight }=require("../lib/ai-service");
const { localInsight }=require("../lib/parser");
const browserParser=require("../public/assets/local-parser.js");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
const reply=obj=>({ok:true,status:200,json:async()=>({modelVersion:"gemini-2.5-flash",
 candidates:[{content:{parts:[{text:JSON.stringify(obj)}]}}],usageMetadata:{totalTokenCount:9}})});
const products=[
 {code:"BRV-021",name:"Cinnamon Roll",price:24000,stock:0},
 {code:"BRV-014",name:"Croissant Mentega",price:22000,stock:4},
 {code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:12},
 {code:"SNK-001",name:"Kentang Goreng",price:18000,stock:17}];
const body={products,favorites:["BRV-001","SNK-001"],transactions:[
 {status:"lunas",total:200000,items:[{name:"Cinnamon Roll",qty:6},{name:"Kopi Susu Gula Aren",qty:19}]}]};

test("Gemini 9.9 lokal: stockByName angka sisa resmi server+browser",()=>{
 for(const fn of [localInsight,browserParser.localInsight]){
  const d=fn(body);
  assert.equal(d.stockByName["Cinnamon Roll"],0);
  assert.equal(d.stockByName["Croissant Mentega"],4);
  assert.ok(d.insights[1].body.includes("Cinnamon Roll sisa 0 (kritis), Croissant Mentega sisa 4 (menipis)"));
 }
});

test("Gemini 9.9 AI: angka sisa stok kartu salah/kurang ditolak ke lokal",async()=>{
 const d=await aiInsight(body,{env:{GEMINI_API_KEY:"test"},fetchImpl:async()=>reply({insights:[
  {title:"Menu paling laris",body:"Kopi Susu Gula Aren (19 terjual). Semua menu terlaris ini sudah tampil di Menu favorit pada halaman Pesanan."},
  {title:"Stok mulai habis",body:"Cinnamon Roll sisa 2 (kritis), Croissant Mentega sisa 4 (menipis). Siapkan stok lagi."},
  {title:"Ide promo",body:"Coba paket Kopi Susu Gula Aren sisa 99 + Kentang Goreng sisa 17 saat cafe lagi sepi."}]})});
 assert.ok(d.insights[1].body.includes("Cinnamon Roll sisa 0 (kritis)"),d.insights[1].body);
 assert.ok(!d.insights[2].body.includes("sisa 99"),d.insights[2].body);
 assert.ok(d.insights[2].body.includes("Kopi Susu Gula Aren sisa 12"),d.insights[2].body);
});

test("Gemini 9.9 AI: kartu stok lengkap angka persis diterima",async()=>{
 const d=await aiInsight(body,{env:{GEMINI_API_KEY:"test"},fetchImpl:async()=>reply({insights:[
  {title:"Menu paling laris",body:"Kopi Susu Gula Aren (19 terjual)."},
  {title:"Stok mulai habis",body:"Cinnamon Roll sisa 0 (kritis), Croissant Mentega sisa 4 (menipis). Siapkan stok lagi."},
  {title:"Ide promo",body:"Coba paket Kopi Susu Gula Aren + Kentang Goreng saat cafe lagi sepi."}]})});
 assert.ok(d.insights[1].body.startsWith("Cinnamon Roll sisa 0"));
});

test("Gemini 9.9 UI: periode dua baris separator di antar, subtitle berdasarkan periode, SW v21",()=>{
 const css=read("public/assets/styles.css"), app=read("public/assets/app.js"),
       ai=read("public/assets/ai.js"), html=read("public/index.html");
 assert.ok(app.includes('<span class="summary-line">${escHtml(periodLabel)} (WIB)</span><span class="summary-line">'));
 assert.ok(app.includes('<span class="summary-sep" aria-hidden="true">·</span>'));
 assert.ok(!app.includes('summary-part">· '));
 assert.ok(css.includes(".summary-line{display:flex;flex-wrap:wrap"));
 assert.ok(html.includes('id="ai-insight-meta">berdasarkan periode ini</span>'));
 assert.ok(ai.includes('meta.textContent = "berdasarkan periode ini";'));
 assert.ok(css.includes("#ai-insight-meta{order:4;flex:1 1 100%}"));
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
});
