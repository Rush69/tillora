"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path");
const { aiInsight }=require("../lib/ai-service");
const { localInsight }=require("../lib/parser");
const browserParser=require("../public/assets/local-parser.js");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
const reply=obj=>({ok:true,status:200,json:async()=>({modelVersion:"gemini-2.5-flash",
 candidates:[{content:{parts:[{text:JSON.stringify(obj)}]}}],usageMetadata:{totalTokenCount:9}})});
/* Kasus Gemini 9.8: menu terlaris stok 0 tidak boleh jadi promo. */
const products=[
 {code:"BRV-021",name:"Cinnamon Roll",price:24000,stock:0},
 {code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:12},
 {code:"SNK-001",name:"Kentang Goreng",price:18000,stock:17},
 {code:"BRV-014",name:"Croissant Mentega",price:22000,stock:4}];
const body={products,favorites:["BRV-001","SNK-001"],transactions:[
 {status:"lunas",total:200000,items:[{name:"Cinnamon Roll",qty:20},{name:"Kopi Susu Gula Aren",qty:19},{name:"Kentang Goreng",qty:7}]}]};

test("Gemini 9.8 lokal: promo tidak menyebut item stok 0/tipis, kalimat favorit jelas",()=>{
 for(const fn of [localInsight,browserParser.localInsight]){
  const d=fn(body), promo=d.insights[2].body;
  assert.ok(!promo.includes("Cinnamon Roll"),promo);
  assert.ok(!promo.includes("Croissant Mentega"),promo);
  assert.ok(promo.includes("Kopi Susu Gula Aren")&&promo.includes("Kentang Goreng"),promo);
  assert.ok(d.insights[0].body.includes("Catatan: Cinnamon Roll belum tampil di Menu favorit pada halaman Pesanan."));
  assert.ok(d.promoSafeNames.includes("Kopi Susu Gula Aren"));
  assert.ok(d.promoUnsafeNames.includes("Cinnamon Roll"));
 }
});

test("Gemini 9.8 lokal: semua terlaris stok tipis = tahan promo tanpa nama item habis",()=>{
 const d=localInsight({products:products.map(p=>({...p,stock:0})),
  favorites:body.favorites,transactions:body.transactions});
 assert.ok(d.insights[2].body.startsWith("Tahan dulu promo paket"));
 assert.ok(!d.insights[2].body.includes("Cinnamon Roll"));
});

test("Gemini 9.8 AI: promo item stok 0 + kalimat favorit kabur ditolak per kartu",async()=>{
 let sent="";
 const d=await aiInsight(body,{env:{GEMINI_API_KEY:"test"},fetchImpl:async(u,o)=>{
  sent=o.body; return reply({insights:[
   {title:"Menu paling laris",body:"Cinnamon Roll (20 terjual) belum masuk daftar favorit."},
   {title:"Stok mulai habis",body:"Cinnamon Roll sisa 0 (kritis). Siapkan stok lagi."},
   {title:"Ide promo",body:"Coba paket Cinnamon Roll + Kopi Susu Gula Aren saat cafe lagi sepi."}]})}});
 assert.ok(d.insights[0].body.includes("belum tampil di Menu favorit pada halaman Pesanan"));
 assert.ok(!d.insights[2].body.includes("Cinnamon Roll"),d.insights[2].body);
 assert.ok(sent.includes("promoSafeNames")&&sent.includes("promoUnsafeNames"));
});

test("Gemini 9.8 UI: subtitle tidak terpotong, separator ringkasan menempel, SW v20",()=>{
 const css=read("public/assets/styles.css"), app=read("public/assets/app.js");
 assert.ok(css.includes(".ai-meta{")&&css.includes("white-space:normal")&&css.includes("overflow-wrap:anywhere"));
 assert.ok(css.includes("@media(max-width:640px){.ai-meta{order:4;flex:1 1 100%}"));
 assert.ok(css.includes("#report-summary{line-height:1.55;display:flex;flex-wrap:wrap"));
 assert.ok(app.includes('<span class="summary-part">· penjualan'));
 assert.ok(!app.includes('(WIB) · <span'));
 assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v20"'));
});
