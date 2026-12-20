"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.NEBIUS_API_KEY = "";
const health = require("../api/health");
const parseTx = require("../api/ai/parse-transaction");
const parseMaster = require("../api/ai/parse-master");
const insight = require("../api/ai/insight");
const localParser = require("../public/assets/local-parser");
const fs = require("node:fs");
const path = require("node:path");

function mockRes(){
  return { statusCode:0, headers:{}, body:"",
    setHeader(k,v){ this.headers[k]=v; },
    end(b){ this.body=b||""; },
    json(){ return JSON.parse(this.body); } };
}
const catalog = {
  text:"2 kopi 1 croissant untuk Ibu Rina",
  products:[{id:"BRV-001",code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000},
            {id:"BRV-014",code:"BRV-014",name:"Croissant Mentega",price:22000}],
  customers:[{id:"CUST-0042",name:"Ibu Rina",type:"Member"}]
};

test("vercel health fallback jujur", ()=>{
  const res = mockRes(); health({method:"GET"}, res);
  assert.equal(res.statusCode,200);
  assert.equal(res.json().aiMode,"fallback-lokal");
});
test("vercel parse-transaction body ter-parse", async ()=>{
  const res = mockRes(); await parseTx({method:"POST", body:catalog}, res);
  const d = res.json();
  assert.equal(res.statusCode,200); assert.equal(d.mode,"fallback-lokal");
  assert.equal(d.items.length,2); assert.equal(d.customer.name,"Ibu Rina");
  assert.equal(d.needsApproval,true);
});
test("vercel parse-master + insight + method guard", async ()=>{
  let res = mockRes();
  await parseMaster({method:"POST", body:{text:"produk Kopi Susu harga 18000 kategori Minuman"}}, res);
  assert.equal(res.json().kind,"product"); assert.equal(res.json().price,18000);
  res = mockRes();
  await insight({method:"POST", body:{transactions:[],products:[]}}, res);
  assert.ok(res.json().insights.length>=1);
  res = mockRes(); await parseTx({method:"GET"}, res);
  assert.equal(res.statusCode,405);
});
test("parser browser static fallback sama hasil", ()=>{
  const d = localParser.parseTransaction(catalog.text, catalog);
  assert.equal(d.items.length,2); assert.equal(d.customer.name,"Ibu Rina");
  assert.equal(localParser.parseMaster("pelanggan Ibu Rina 081234567890 member").kind,"customer");
  assert.ok(localParser.localInsight({transactions:[],products:[]}).insights.length>=1);
});
test("seed demo cafe 21 item 3 kategori tanpa sembako", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const menu = app.match(/const MENU=\[([\s\S]*?)\];/)[1];
  const items = [...menu.matchAll(/name:"([^"]+)"[^}]*type:"([^"]+)",price:(\d+)/g)];
  assert.equal(items.length,21);
  const byCat = {};
  for(const [,name,type,price] of items){
    byCat[type]=(byCat[type]||0)+1;
    assert.ok(+price>=6000 && +price<=30000, name+" harga realistis");
  }
  assert.deepEqual(byCat,{Minuman:9,Bakery:6,"Makanan Ringan":6});
  for(const name of ["Espresso","Americano","Cafe Latte","Cappuccino","Pain au Chocolat","Banana Bread","Kentang Goreng","Chicken Wings","Dimsum Ayam"])
    assert.ok(app.includes(name), name);
  assert.ok(!app.includes("Beras Organik"));
  assert.ok(app.includes('const FREQUENT=["BRV-001","BRV-014","BRV-032","SNK-001"]'));
});
test("upload foto produk: preview, kompres, ganti foto existing", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  assert.ok(html.includes('id="m-photo" type="file" accept="image/*"'));
  assert.ok(html.includes('id="m-photo-preview"'));
  assert.ok(html.includes('id="master-photo-file"'));
  assert.ok(app.includes("function compressPhoto"));
  assert.ok(app.includes('toDataURL("image/jpeg",0.82)'));
  assert.ok(app.includes("rec.image=pendingPhoto"));
  assert.ok(app.includes("rec.image=await compressPhoto(f)"));
  // foto upload (data URI) menang atas foto bawaan & tidak ditimpa migrasi
  assert.ok(app.includes('p.image.startsWith("data:")'));
  assert.ok(app.includes('if(!(old.image&&old.image.startsWith("data:")))'));
});

test("struk LUNAS hilang saat pindah menu, tidak balik sendiri", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const go = app.match(/function go\(v\)\{([\s\S]*?)\n\}/)[1];
  assert.ok(go.includes('if(v!=="transaksi")hideReceipt();'));
  // hideReceipt mengosongkan teks, jadi balik Transaksi tidak bisa memunculkan struk lama
  assert.ok(app.includes('receipt.hidden=true;receipt.textContent="";receipt.classList.remove("tear");'));
  // satu-satunya yang menampilkan struk adalah pay()
  assert.equal([...app.matchAll(/receipt\.hidden=false/g)].length,1);
});

test("hint keyboard ⌘K/F2/F8 sembunyi di mobile, tetap desktop", ()=>{
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  // aturan sembunyi hanya di dalam breakpoint mobile/tablet
  const mobile = css.slice(css.indexOf("@media (max-width:1023px)"));
  assert.ok(mobile.includes("kbd,.kbd-hint,.kbd-label{display:none!important}"));
  assert.ok(mobile.includes(".palette-search{display:inline}"));
  // hint tetap ada di markup untuk desktop
  assert.ok(html.includes('id="palette-btn" class="kbd-btn"'));
  assert.ok(html.includes("<kbd>F2</kbd>"));
  assert.ok(html.includes('<span class="kbd-hint"> · <kbd>F8</kbd></span>'));
  assert.ok(html.includes('<span class="kbd-hint"> · F8</span>'));
  // mobile: ikon cari, bukan ⌘K; desktop sebaliknya
  assert.ok(html.includes('<span class="kbd-label">⌘K</span><span class="palette-search"'));
  assert.ok(css.includes(".palette-search{display:none"));
  // copy Gemini
  for(const t of ["Pilih menu, cek, lalu bayar.","ketik biasa, cek dulu sebelum bayar",
    'placeholder="2 kopi susu, 1 roti buat Bu Rina"',
    "AI cuma bantu isi. Cek dulu sebelum tekan Bayar.",
    "Pelanggan baru? Ketik namanya, lalu pilih + Tambah.",
    "Ketik nama menu, lalu pilih dari daftar. Harga langsung terisi."])
    assert.ok(html.includes(t), t);
  // teks dashboard tidak menyebut F2 di mobile
  assert.ok(app.includes('window.matchMedia("(max-width:1023px)")'));
});
