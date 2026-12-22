"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.NEBIUS_API_KEY = "";
const health = require("../api/health");
const aiAction = require("../api/ai/[action]");
const viaAi = action => (req,res) =>
  aiAction(Object.assign({ url:"/api/ai/"+action }, req), res);
const parseTx = viaAi("parse-transaction");
const parseMaster = viaAi("parse-master");
const insight = viaAi("insight");
const localParser = require("../public/assets/local-parser");
process.env.TILLORA_PIN="pin-test-vercel";
const AUTH={cookie:"tillora_session="+
  require("../lib/auth").createSession("kasir")};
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
  assert.equal(res.json().aiMode,undefined);
});
test("vercel parse-transaction body ter-parse", async ()=>{
  const res = mockRes(); await parseTx({method:"POST", headers:AUTH, body:catalog}, res);
  const d = res.json();
  assert.equal(res.statusCode,200); assert.equal(d.mode,"fallback-lokal");
  assert.equal(d.items.length,2); assert.equal(d.customer.name,"Ibu Rina");
  assert.equal(d.needsApproval,true);
});
test("vercel parse-master + insight + method guard", async ()=>{
  let res = mockRes();
  await parseMaster({method:"POST", headers:AUTH, body:{text:"produk Kopi Susu harga 18000 kategori Minuman"}}, res);
  assert.equal(res.json().kind,"product"); assert.equal(res.json().price,18000);
  res = mockRes();
  await insight({method:"POST", headers:AUTH, body:{transactions:[],products:[]}}, res);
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
  assert.ok(app.includes('toDataURL("image/jpeg",0.72)'));
  assert.ok(app.includes("rec.image=pendingPhoto"));
  assert.ok(app.includes("rec.image=await compressPhoto(f)"));
  // foto upload (data URI) menang atas foto bawaan & tidak ditimpa migrasi
  assert.ok(app.includes('p.image.startsWith("data:")'));
  assert.ok(app.includes('if(!(old.image&&old.image.startsWith("data:")))'));
});

test("struk LUNAS hilang saat pindah menu, tidak balik sendiri", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const go = app.match(/function go\(v,options=\{\}\)\{([\s\S]*?)\n\}/)[1];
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
  for(const t of ["Pilih menu, cek, lalu bayar.","ketik atau bicara, cek dulu sebelum bayar",
    'placeholder="Contoh: 2 kopi susu, 1 croissant buat Bu Rina"',
    "Ketik atau tekan Suara lalu bicara. Cek dulu sebelum tekan Bayar.",
    "Pelanggan baru? Ketik namanya, lalu pilih + Tambah.",
    "Ketik nama menu, lalu pilih dari daftar. Harga langsung terisi."])
    assert.ok(html.includes(t), t);
  // teks dashboard tidak menyebut F2 di mobile
  assert.ok(app.includes('window.matchMedia("(max-width:1023px)")'));
});

test("WIB konsisten, seed tidak future, pelanggan cocok, total cocok", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  // satu sumber timezone WIB untuk Beranda/Laporan/grafik/tabel/ekspor
  assert.ok(app.includes('const TZ="Asia/Jakarta"'));
  assert.ok(app.includes("function wibKey(d)"));
  assert.ok(app.includes("wibKey(x.date)===t"));            // Beranda hari ini
  assert.ok(app.includes("const d=wibKey(x.date);return d>=from&&d<=to")); // Laporan
  assert.ok(app.includes("byDay[d]"));                       // grafik per hari WIB
  assert.ok(app.includes("fmtDateTime(x.date)} WIB"));      // tabel
  assert.ok(!app.includes("x.date.slice(0,10)"));            // tidak ada tanggal UTC lagi
  assert.ok(!app.includes("toISOString().slice(0,10)") || app.includes("addDaysKey"));
  // seed tidak dari masa depan + pelanggan seed lengkap (Budi & Maya ada di Data)
  assert.ok(app.includes("if(d>now)d=new Date(now.getTime()"));
  for(const n of ["Ibu Rina","Pak Dedi","Sari","Budi","Maya"]) assert.ok(app.includes(`name:"${n}"`), n);
  assert.ok(app.includes("customers:SEED_CUSTOMERS.map"));
  // total = item - diskon member, footer laporan = total ringkasan
  assert.ok(app.includes("total:subtotal-discount"));
  assert.ok(app.includes("x.total=x.subtotal-x.discount"));
  assert.ok(app.includes("Total lunas (${lunas.length}&nbsp;pesanan)"));
  assert.ok(html.includes('id="dash-tape-sub"'));
});

test("mobile kartu, filter kategori 2 kolom, bayar nonaktif total 0", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // kartu mobile dengan label, nominal/invoice/telepon nowrap
  assert.ok(css.includes("table.master-table,table.report-table{min-width:0"));
  assert.ok(css.includes("content:attr(data-label)"));
  assert.ok(css.includes(".nowrap-cell,.tape-total,.freq-price{white-space:nowrap}"));
  assert.ok(app.includes('data-label="No. struk"'));
  assert.ok(app.includes('data-label="${kind==="customer"?"Nomor HP":"Kode"}"'));
  // menu favorit 2 kolom + filter kategori
  assert.ok(css.includes(".frequent{grid-template-columns:repeat(2,minmax(0,1fr))}"));
  for(const cat of ["Semua","Minuman","Bakery","Makanan Ringan"])
    assert.ok(html.includes(`data-freq-cat="${cat}"`), cat);
  assert.ok(app.includes("S.products.filter(p=>p.type===freqCat)"));
  // chip filter tidak ditimpa handler chip preset Laporan
  assert.ok(app.includes('$$(".chip[data-preset]")'));
  // Bayar nonaktif saat total Rp0, sticky menampilkan jumlah menu + total
  assert.ok(html.includes('id="pay-btn" class="btn primary pay-big" disabled'));
  assert.ok(html.includes('id="sticky-pay-btn" disabled'));
  assert.ok(html.includes('id="sticky-count"'));
  assert.ok(app.includes('$("#pay-btn").disabled=total<=0||over.length>0;'));
  assert.ok(app.includes('$("#sticky-pay-btn").disabled=total<=0||over.length>0;'));
  assert.ok(app.includes("`${itemCount} item`"));
});

test("Gemini ronde 2: palette, stok, badge, diskon, tunai, batalkan, kartu ringkas", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // placeholder pendek Beranda/Data/modal cari
  for(const p of ['placeholder="Cari menu…"','placeholder="Contoh: Kopi Susu 18000"',
    'placeholder="Ibu Rina / Kopi Susu"','placeholder="Cari nama/kode…"','placeholder="Cari nama menu…"'])
    assert.ok(html.includes(p), p);
  assert.ok(!html.includes("Mau ke mana?"));
  // palette: shortcut sembunyi mobile, Bayar sembunyi cart kosong / di Laporan
  assert.ok(app.includes("c.shortcut&&!isMobile()"));
  assert.ok(app.includes('S.draft.items.length>0&&overStockItems().length===0&&$("#view-report").hidden'));
  // nama menu Data wrap (textarea), kartu ringkas
  assert.ok(app.includes('<textarea class="inline-edit name-edit" rows="1"'));
  assert.ok(css.includes("white-space:pre-wrap"));
  assert.ok(css.includes("table.master-table tr{padding:4px 12px"));
  // stok tampil + edit + form + berkurang saat bayar
  assert.ok(html.includes('id="m-stock"'));
  assert.ok(app.includes('data-label="Harga · Stok"'));
  assert.ok(app.includes("data-stock="));
  assert.ok(app.includes("Stok ${p.stock??0}"));
  assert.ok(app.includes("p.stock=Math.max(0,(p.stock??0)-i.qty)"));
  // badge ganda hilang, diskon Rp0 sembunyi, uang tunai hanya Tunai
  assert.ok(html.includes('id="draft-meta" hidden></small>'));
  assert.ok(!app.includes("Belum dibayar · tersimpan"));
  assert.ok(html.includes('id="t-discount-row" hidden'));
  assert.ok(app.includes('$("#t-discount-row").hidden=disc<=0;'));
  assert.ok(html.includes('id="cash-wrap" hidden'));
  assert.ok(app.includes('$("#cash-wrap").hidden=!tunai;$("#change-hint").hidden=!tunai;'));
  // + target besar, kartu bisa ditap
  assert.ok(css.includes(".freq-card .plus{width:40px;height:40px"));
  // Batalkan: popup konfirmasi + alasan wajib (pengganti confirm/prompt)
  assert.ok(app.includes("openVoid(b.dataset.void)"));
  assert.ok(html.includes('id="void-modal"'));
});

test("Gemini ronde 3: kartu Data ringkas, stok warna, search ×, keranjang, footer", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // kartu Data: kode·kategori satu baris, detail terpisah sembunyi di mobile
  assert.ok(app.includes('<small class="master-meta mono">${escHtml(x.code)} · ${escHtml(x.type)}</small>'));
  assert.ok(app.includes('class="master-detail-cell mono nowrap-cell"'));
  assert.ok(css.includes("table.master-table td.master-detail-cell{display:none}"));
  assert.ok(css.includes("table.master-table .master-meta{display:block}"));
  // harga + stok sejajar dalam satu sel/baris
  assert.ok(app.includes('<td class="price-stock-cell" data-label="Harga · Stok"><span class="price-stock-line">'));
  assert.ok(app.includes('<strong class="num master-price">${rp(x.price)}</strong>'));
  assert.ok(css.includes(".price-stock-line{display:flex;align-items:center;justify-content:space-between"));
  // indikator Tersimpan per kartu, dipasang saat nama/stok/foto/form disimpan
  assert.ok(app.includes('class="saved-indicator" data-saved="${kind}:${escHtml(x.id)}"'));
  assert.ok(app.includes('const label="✓ Tersimpan "+fmtTime(new Date())+" WIB"'));
  assert.ok(app.includes('if(save())markMasterSaved("product",rec.id)'));
  assert.ok(app.includes('if(save())markMasterSaved(kind,id)'));
  assert.ok(app.includes('if(ok)markMasterSaved(type,rec.id)'));
  assert.ok(css.includes(".saved-indicator{"));
  // stok ≤5 oranye, ≤3 merah — di Data dan Menu favorit
  assert.ok(app.includes('const stockState=n=>(n??0)<=3?"stock-critical":(n??0)<=5?"stock-low":""'));
  assert.ok(app.includes('class="stock-control ${stockState(stock)}"'));
  assert.ok(app.includes('class="freq-stock ${stockState(p.stock)}"'));
  assert.ok(app.includes("· menipis") && app.includes("· kritis"));
  assert.ok(css.includes(".stock-control.stock-low,.freq-card .freq-stock.stock-low{background:#FFEDD5;color:#C2410C"));
  assert.ok(css.includes(".stock-control.stock-critical,.freq-card .freq-stock.stock-critical{background:#FEE2E2;color:#B91C1C"));
  // search modal: placeholder baru + tombol × hapus/tutup
  assert.ok(html.includes('placeholder="Cari menu atau halaman"'));
  assert.ok(html.includes('id="palette-clear" class="palette-clear" aria-label="Hapus pencarian">×</button>'));
  assert.ok(app.includes('$("#palette-clear").onclick=()=>{'));
  assert.ok(app.includes('if(!$("#palette-input").value){closePalette();return;}'));
  assert.ok(css.includes(".palette-search-row{display:flex"));
  // Pesanan: label keranjang kosong + spacing Tambah menu / Menu favorit
  assert.ok(html.includes("<strong>Keranjang masih kosong</strong>"));
  assert.ok(html.includes('<small id="sticky-count">Keranjang kosong</small>'));
  assert.ok(app.includes('itemCount?`${itemCount} item`:"Keranjang kosong"'));
  assert.ok(html.includes('class="add-menu-label" for="item-input"'));
  assert.ok(css.includes(".add-menu-label{display:block;margin:0 0 10px}"));
  assert.ok(css.includes("#view-transaksi .section-title{margin:24px 0 10px}"));
  assert.ok(css.includes(".ticket-empty{margin:12px 0 4px;padding:30px 14px"));
  // Laporan: footer tanpa sel STATUS kosong
  assert.ok(!app.includes('<td data-label="Status"></td>'));
  assert.ok(app.includes('<td class="num nowrap-cell" data-label="Total"><strong>${rp(omzet)}</strong></td></tr></tfoot>'));
});

test("Gemini 8.6: SKU sendiri, badge stok, label NAMA hilang, panduan di atas, uji stok/tunai/batalkan", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // kartu favorit: SKU baris sendiri, badge Stok/KRITIS terpisah dari SKU
  assert.ok(app.includes('<small class="freq-sku mono">${escHtml(p.code)}</small>'));
  assert.ok(app.includes('Stok ${p.stock??0}${(p.stock??0)<=3?" · KRITIS"'));
  assert.ok(!app.includes('${p.code} · Stok'));
  assert.ok(css.includes(".freq-sku{display:block"));
  assert.ok(css.includes(".freq-card .freq-stock{display:inline-block"));
  // Data: label NAMA berulang hilang di mobile, panduan edit di atas daftar
  assert.ok(css.includes('table.master-table td[data-label="Nama"]::before{display:none}'));
  assert.ok(html.indexOf('class="hint master-guide"') < html.indexOf('id="master-list"'));
  assert.ok(!app.includes("Nama dan stok bisa langsung diubah"));
  // AI draft stok kurang: peringatan note/toast + badge ticket + Bayar terblokir
  assert.ok(ai.includes("Kurangi dulu sebelum bayar ya."));
  assert.ok(app.includes('badge stock-warn">Stok cuma ${stock}'));
  assert.ok(app.includes("Kurangi dulu ya.`);return;"));
  // tunai kembalian di struk
  assert.ok(app.includes('row("Tunai",rp(cash))')); assert.ok(app.includes('row("Kembali",rp(change))'));
  assert.ok(app.includes("Kembalian ${rp(cash-total)}"));
  // Batalkan popup: konfirmasi + alasan wajib, tanpa confirm/prompt bawaan
  assert.ok(html.includes('id="void-reason"'));
  assert.ok(html.includes('id="void-confirm"'));
  assert.ok(app.includes('$("#void-error").hidden=false'));
  assert.ok(!app.includes("confirm(`Batalkan"));
  assert.ok(!app.includes('prompt("Kenapa'));
});

test("Input suara AI: MediaRecorder mulai/berhenti, transkrip server, fallback jujur", ()=>{
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  assert.ok(html.includes('id="ai-voice-btn"'));
  assert.ok(html.includes('aria-label="Isi pesanan pakai suara"'));
  // Bukan Web Speech lagi (nyangkut di HP): MediaRecorder + getUserMedia
  assert.ok(!ai.includes("new Recognition()"));
  assert.ok(ai.includes("navigator.mediaDevices.getUserMedia({ audio:true })"));
  assert.ok(ai.includes("new MediaRecorder(stream"));
  assert.ok(ai.includes('label.textContent = "● Berhenti 0:00"'));
  assert.ok(ai.includes("● Merekam… bicara pesananmu"));
  assert.ok(ai.includes("VOICE_MAX_MS = 20000"));
  assert.ok(ai.includes('apiUrl("/api/ai/transcribe")'));
  assert.ok(ai.includes("voiceConfigured"));
  // Fallback jujur tanpa key + tetap ketik
  assert.ok(ai.includes("Transkrip suara belum aktif: key AI (Nebius/Gemini) belum terpasang di server. Ketik pesanan saja ya."));
  assert.ok(ai.includes("Izin mikrofon ditolak."));
  assert.ok(ai.includes("Browser ini belum mendukung rekam suara. Ketik pesanan saja ya."));
  assert.ok(ai.includes("Cek dulu, lalu tekan Isi pesanan.")); // v39 label transkrip terpisah
  assert.ok(css.includes(".voice-btn.listening{"));
  assert.ok(css.includes(".voice-btn.sending{"));
});

test("Gemini 8.9: orphan hilang, badge metode, CSV sekunder, label grafik, frasa periode, helper suara", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // Beranda: grid quick (Pesanan penuh, Tambah+Laporan sebaris), kalimat total tidak berulang
  assert.ok(css.includes(".quick{display:grid;grid-template-columns:1fr 1fr"));
  assert.ok(css.includes(".quick .btn.primary{grid-column:1/-1}"));
  assert.ok(app.includes('$("#dash-tape-sub").textContent="Menampilkan transaksi terakhir, bisa termasuk hari sebelumnya.";'));
  assert.ok(!app.includes("Hari ini (WIB) ${todays.length} pesanan"));
  // titik metode hilang: metode jadi badge sendiri, bukan "· QRIS" menggantung
  assert.ok(app.includes('<span class="method-badge">${escHtml(x.method)}'));
  assert.ok(!app.includes("WIB · ${x.method}"));
  assert.ok(css.includes(".method-badge{"));
  // Laporan: urutan chip Hari ini/7 hari/Bulan ini/Pilih tanggal, grid 2x2 mobile
  assert.ok(html.indexOf('data-preset="today"') < html.indexOf('data-preset="week"'));
  assert.ok(html.indexOf('data-preset="week"') < html.indexOf('data-preset="month"'));
  assert.ok(html.indexOf('data-preset="month"') < html.indexOf('data-preset="custom"'));
  assert.ok(css.includes("#view-report .chips{display:grid;grid-template-columns:1fr 1fr"));
  assert.ok(css.includes(".custom-range{display:grid;grid-template-columns:1fr 1fr"));
  // Unduh CSV sekunder (outline), bukan primary hijau solid
  assert.ok(html.includes('<button class="btn btn-secondary" id="export-csv">Unduh CSV</button>'));
  assert.ok(!html.includes('btn primary" id="export-csv"'));
  assert.ok(css.includes(".btn-secondary{background:var(--surface);color:var(--primary)"));
  // label nilai grafik + tanggal + aria
  assert.ok(app.includes('class="bar-value num">${v&&showLabel?ribu(v):""}'));
  assert.ok(app.includes('class="bar-date">${showLabel?d.slice(8):""}'));
  assert.ok(app.includes('role="img" aria-label="${fmtDateKey(d)} (WIB): ${rp(v)}"'));
  assert.ok(css.includes(".bar-value{"));
  // frasa AI/laporan: periode, bukan waktu
  assert.ok(html.includes("membaca penjualan pada periode ini."));
  assert.ok(app.includes("belum ada penjualan pada periode ini."));
  assert.ok(ai.includes("Belum ada ringkasan untuk periode ini."));
  assert.ok(!html.includes("di waktu ini") && !app.includes("di waktu ini"));
  // Pesanan: chip kategori 2x2 mobile, Makanan Ringan tidak orphan
  assert.ok(css.includes(".freq-filter{display:grid;grid-template-columns:1fr 1fr"));
  // helper suara: ketik atau bicara
  assert.ok(html.includes("Tulis atau ucapkan pesanan, mengecek AI…"));
  assert.ok(html.includes("ketik atau bicara, cek dulu sebelum bayar"));
  assert.ok(html.includes("Ketik atau tekan Suara lalu bicara."));
});

test("Audit Cemong 70: batal kembalikan stok, AI pelanggan, struk, cap qty, state bersih", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  const parser = require("../lib/parser");
  const cat = { products:[
      {code:"BRV-001",name:"Kopi Susu Gula Aren",price:18000,stock:24},
      {code:"SNK-004",name:"Roti Bakar Cokelat Keju",price:16000,stock:13}],
    customers:[{id:"CUST-0042",name:"Ibu Rina",type:"Member"},{id:"CUST-0043",name:"Pak Dedi",type:"Umum"}] };
  // "Bu Rina" ketemu Ibu Rina member; nama tak dikenal tidak dibuang diam-diam
  let d = parser.parseTransaction("2 kopi susu, 1 roti buat Bu Rina", cat);
  assert.equal(d.customer.name,"Ibu Rina"); assert.equal(d.customer.type,"Member");
  assert.ok(d.note.includes("diskon 5% terpasang"));
  d = parser.parseTransaction("1 kopi susu buat Bu Wati", cat);
  assert.equal(d.customer,null); assert.equal(d.customerName,"Bu Wati");
  assert.ok(d.note.includes("belum ada di Data"));
  // qty 999 dibatasi stok, bukan 1001
  d = parser.parseTransaction("999 kopi susu", cat);
  assert.equal(d.items[0].qty,24); assert.ok(d.capped[0].includes("dibatasi stok maks 24"));
  const dBrowser = localParser.parseTransaction("2 kopi susu, 1 roti buat Bu Rina", cat);
  assert.equal(dBrowser.customer.name,"Ibu Rina");
  assert.equal(localParser.parseTransaction("999 kopi susu", cat).items[0].qty,24);
  // batal transaksi: stok dikembalikan sekali, dialog menjanjikan itu
  assert.ok(html.includes("Stok menu akan dikembalikan ke Data."));
  assert.ok(app.includes("${target.customer} · ${target.method} · ${rp(target.total)}"));
  assert.ok(app.includes("if(!tx.stockRestored)"));
  assert.ok(app.includes("prod.stock+=Number(i.qty)||0"));
  assert.ok(app.includes("tx.stockRestored=true"));
  assert.ok(app.includes("stok tidak kembali untuk:"));
  // AI pelanggan diterapkan / ditampilkan, gabung qty cap stok
  assert.ok(ai.includes("TL.S.draft.customer = cust"));
  assert.ok(ai.includes('$ai("#cust-input").value = d.customerName'));
  assert.ok(ai.includes("Math.min(wanted, stock)"));
  assert.ok(!ai.includes("ex.qty += it.qty"));
  // struk: subtotal + baris diskon + lihat lagi/cetak/bagikan
  assert.ok(app.includes('row("Subtotal",rp(sub))'));
  assert.ok(app.includes('row("Diskon member 5%","−"+rp(disc))'));
  assert.ok(html.includes('id="receipt-last-btn"'));
  assert.ok(html.includes('id="receipt-modal"'));
  assert.ok(html.includes('id="receipt-print">Cetak</button>'));
  assert.ok(html.includes('id="receipt-share">Bagikan</button>'));
  assert.ok(app.includes("data-receipt="));
  assert.ok(app.includes("navigator.share"));
  assert.ok(app.includes("window.print()"));
  // state AI bersih setelah bayar, form Data tidak hybrid
  assert.ok(app.includes('aiIn.value=""'));
  assert.ok(app.includes('aiMeta.textContent="ketik atau bicara, cek dulu sebelum bayar"'));
  assert.ok(app.includes('$("#m-type").value=type;$("#m-type").dispatchEvent(new Event("change"));'));
  // Bayar over-stok nonaktif + alasan inline; kembalian besar; saran refresh
  assert.ok(app.includes('$("#pay-btn").disabled=total<=0||over.length>0;'));
  assert.ok(html.includes('id="pay-block-reason"'));
  assert.ok(app.includes("Bayar belum bisa: "));
  assert.ok(css.includes(".change-hint{font-size:20px;font-weight:800"));
  assert.ok(app.includes("function resetInsight()"));
  assert.ok(app.includes("Data penjualan berubah. Tekan Lihat ringkasan"));
  // label fallback jujur, tidak ada istilah samar
  assert.ok(ai.includes("Parse terakhir: lokal"));
  assert.ok(ai.includes("Parse terakhir: lokal"));
  assert.ok(!ai.includes("mode hemat"));
});

test("Grafik Laporan: judul ribu rupiah, label tanpa rb, Bulan ini tidak overflow, Hari ini tanggal tunggal", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // judul grafik eksplisit satuan ribu
  assert.ok(html.includes('<p class="chart-title" id="chart-title">Penjualan harian (ribu rupiah)</p>'));
  assert.ok(css.includes(".chart-title{"));
  // label angka pendek tanpa "rb"/"jt"
  assert.ok(app.includes("const ribu=n=>"));
  assert.ok(!app.includes('+"rb"') && !app.includes('+"jt"') && !app.includes("rpShort"));
  // semua tanggal rentang <=31 hari tampil, batang nol untuk hari kosong
  assert.ok(app.includes("if(spanDays>=1&&spanDays<=31)"));
  assert.ok(app.includes("days.push(addDaysKey(from,i))"));
  // tidak overflow: batang menyusut, bukan geser samping
  assert.ok(css.includes(".chart{overflow:hidden;gap:4px"));
  assert.ok(css.includes(".bar-wrap{flex:1 1 0;min-width:0}"));
  assert.ok(css.includes(".chart.dense{"));
  assert.ok(css.includes(".chart.single .bar-wrap{flex:0 0 84px}"));
  assert.ok(app.includes('days.length===1?" single"'));
  assert.ok(app.includes("return `<div class=\"bar-wrap\"")); // bukan return newline (ASI = batang kosong)
  // Hari ini: tanggal tunggal di ringkasan
  assert.ok(app.includes("const periodLabel=from===to?fmtDateKey(from)"));
  assert.ok(!app.includes("${fmtDateKey(from)} sampai ${fmtDateKey(to)} (WIB)"));
});


test("Gemini 9.1: Struk kiri hijau, Batalkan kanan merah jauh, grafik 31 hari lega, kosong tanpa Belum tersimpan", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // aksi Laporan terpisah jauh, target besar, warna berlawanan
  assert.ok(app.includes('class="report-actions" data-label=""'));
  assert.ok(app.includes('class="report-action receipt-action" data-receipt='));
  assert.ok(app.includes('class="report-action void-action" data-void='));
  assert.ok(css.includes(".report-actions{display:flex;align-items:center;justify-content:space-between;gap:28px"));
  assert.ok(css.includes(".report-action{flex:0 0 auto;min-width:88px;min-height:40px"));
  assert.ok(css.includes(".report-action.receipt-action{margin-right:auto;background:#EAF3ED"));
  assert.ok(css.includes(".report-action.void-action{margin-left:auto;background:transparent"));
  assert.ok(css.includes("color:#B91C1C"));
  assert.ok(css.includes(".report-action{flex:0 0 38%;min-width:96px;min-height:44px"));
  // grafik 25-31 hari: label tiap 5 hari + terakhir, tidak crowding
  assert.ok(app.includes("const labelStep=days.length>24?5:days.length>14?2:1;"));
  assert.ok(app.includes("const showLabel=i%labelStep===0||i===days.length-1;"));
  assert.ok(app.includes('${v&&showLabel?ribu(v):""}'));
  assert.ok(app.includes('${showLabel?d.slice(8):""}'));
  assert.ok(css.includes(".chart.xdense{gap:1px"));
  // pesanan kosong tidak menampilkan Belum tersimpan
  assert.ok(html.includes('id="draft-meta" hidden></small>'));
  assert.ok(!html.includes("Belum tersimpan"));
  assert.ok(app.includes("draftMeta.hidden=S.draft.items.length===0;"));
});


test("Cemong 82: badge stok refresh, cap AI sinkron, Saran tidak clear pindah menu, placeholder contoh, heading jujur", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  // badge Menu favorit refresh sesudah bayar
  assert.ok(app.includes("renderFrequent(); /* badge stok Menu favorit langsung benar sesudah bayar */"));
  // peringatan cap AI: kode tercatat, angka disinkronkan, hilang saat tidak relevan / ketik baru
  assert.ok(ai.includes("note.dataset.capCodes=JSON.stringify(short.map"));
  assert.ok(ai.includes("note.dataset.capCodes=JSON.stringify(d.items.map"));
  assert.ok(app.includes("capNote.dataset.capCodes"));
  assert.ok(app.includes("i.qty>(prod.stock??0)?{i,prod}:null")) // v44 capNote hanya over stok;
  assert.ok(app.includes("delete capNote.dataset.capCodes;"));
  assert.ok(ai.includes('aiTxInput.addEventListener("input"'));
  // panel Saran hanya reset saat periode berubah, bukan pindah menu
  assert.ok(app.includes("let insightRangeKey=null;"));
  assert.ok(app.includes("if(insightRangeKey!==null&&insightRangeKey!==rangeKey)resetInsight();"));
  assert.ok(!app.includes("function renderReport(){\n  resetInsight();"));
  // placeholder jelas contoh
  assert.ok(html.includes('placeholder="Contoh: 2 kopi susu, 1 croissant buat Bu Rina"'));
  assert.ok(html.includes('placeholder="Contoh: Kopi Susu 18000"'));
  assert.ok(html.includes('placeholder="Contoh: 18000"'));
  assert.ok(html.includes('placeholder="Contoh: 20"'));
  // heading jujur parser lokal saat fallback, AI Nebius hanya saat live
  assert.ok(html.includes('id="ai-tx-title">✦ Tulis atau ucapkan pesanan, mengecek AI…'));
  assert.ok(html.includes('id="ai-master-title">✦ Tulis saja, mengecek AI…'));
  assert.ok(html.includes('id="ai-insight-title">Ringkasan otomatis'));
  assert.ok(ai.includes("function setAiHeadings(provider)"));
  assert.ok(ai.includes("setAiHeadings(provider)"));
  // health gagal sesaat tidak menurunkan heading provider yang terbukti
  assert.ok(!ai.includes("setAiHeadings(null)"));
});


test("Gemini 8.4 struk: tunai+kembali selalu, LUNAS, tahun, Kasir kapital, subtotal kondisional, nominal kanan, garis putus, header tunggal, Bagikan utama, tombol rata, print hanya struk", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // tunai lama tanpa nominal dianggap pas: Tunai + Kembali selalu tampil
  assert.ok(app.includes('const cash=tunai?(tx.cash>0?tx.cash:tx.total):0;'));
  assert.ok(app.includes(':tunai?[row("Tunai",rp(cash)),row("Kembali",rp(change))]:[])'));
  assert.ok(app.includes(':tunai?row("Tunai",rp(cash))+row("Kembali",rp(change)):"")'));
  // status LUNAS/DIBATALKAN + tahun + Kasir kapital
  assert.ok(app.includes('status:tx.status==="void"?"DIBATALKAN":"LUNAS"'));
  assert.ok(app.includes('year:"numeric",hour:"2-digit"'));
  assert.ok(app.includes("Kasir: ${kasir}"));
  assert.ok(app.includes("kasirRaw.charAt(0).toUpperCase()"));
  // subtotal hanya kalau ada diskon (teks + HTML)
  assert.ok(app.includes('...(disc>0?[row("Subtotal",rp(sub))'));
  assert.ok(app.includes('+(disc>0?row("Subtotal",rp(sub))'));
  // nominal kanan: baris flex + amount rata kanan tabular; teks share dipad ke kanan
  assert.ok(css.includes(".receipt-row{display:flex;align-items:baseline;justify-content:space-between"));
  assert.ok(css.includes(".receipt-amount{margin-left:auto;text-align:right"));
  assert.ok(app.includes("label+\" \".repeat(W-label.length-a.length)+a"));
  // garis putus di HTML + teks
  assert.ok(css.includes(".receipt-rule{border-top:1.5px dashed"));
  assert.ok(app.includes('const W=36,rule="-".repeat(W);'));
  assert.ok(app.includes('class="receipt-rule"'));
  // header tidak dobel: judul modal cukup Struk, badan satu header Tillora
  assert.ok(app.includes('$("#receipt-modal-title").textContent="Struk";'));
  assert.ok(!app.includes('textContent="Struk "+tx.id'));
  assert.ok(app.includes('receipt.innerHTML=receiptHTML(tx);'));
  assert.ok(!app.includes('"LUNAS · "+receiptText(tx)'));
  // Bagikan hijau utama, Tutup outline + tombol x
  assert.ok(html.includes('<button type="button" class="btn primary" id="receipt-share">Bagikan</button>'));
  assert.ok(html.includes('<button type="button" class="btn" id="receipt-close">Tutup</button>'));
  assert.ok(html.includes('id="receipt-x" aria-label="Tutup struk">×</button>'));
  assert.ok(app.includes('$("#receipt-x").onclick=closeReceipt;'));
  // tombol mobile rata tiga kolom sama lebar
  assert.ok(css.includes(".receipt-actions{display:grid;grid-template-columns:1fr 1fr 1fr"));
  assert.ok(css.includes(".receipt-actions .btn{width:100%;min-height:48px"));
  // print CSS hanya badan struk
  assert.ok(css.includes("body>*:not(#receipt-modal){display:none!important}"));
  assert.ok(css.includes(".receipt-title-row,.receipt-actions,.receipt-x{display:none!important}"));
  assert.ok(css.includes(".receipt-text{background:#fff;border:0"));
  assert.ok(app.includes('$("#receipt-print").onclick=()=>{if(receiptModalId)window.print();};'));
});


test("Gemini Laporan 9.0: Ringkasan otomatis + badge Bantuan lokal + ikon ✦ sama dengan panel bantu lain, Struk/Batalkan ramping ringan jauh target aman", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // judul ringkasan, bukan Saran parser lokal; badge mode jujur
  assert.ok(html.includes('id="ai-insight-title">Ringkasan otomatis</strong>'));
  assert.ok(!html.includes("Saran dari parser lokal"));
  assert.ok(html.includes('<span class="mode-badge" id="ai-insight-mode">Mengecek AI…</span>'));
  assert.ok(ai.includes('mode.textContent=provider?"AI "+provider:"Bantuan lokal"'));
  assert.ok(ai.includes('insight.textContent="Ringkasan otomatis"'));
  assert.ok(css.includes(".mode-badge{"));
  assert.ok(css.includes(".mode-badge.live{"));
  // ikon lampu + batang grafik inline SVG
  assert.ok(html.includes('class="ai-insight-icon"'));
  assert.ok(html.includes('class="ai-insight-icon" aria-hidden="true">✦</span>'));
  assert.ok(css.includes(".ai-insight-icon{"));
  // tombol + hint konsisten ringkasan
  assert.ok(html.includes('id="ai-insight-btn" type="button">Lihat ringkasan</button>'));
  assert.ok(html.includes("Tekan Lihat ringkasan untuk membaca penjualan"));
  assert.ok(app.includes("Tekan Lihat ringkasan untuk ringkasan terbaru"));
  // Struk/Batalkan ramping ringan: outline tint, bukan solid berat
  assert.ok(css.includes(".report-action.receipt-action{margin-right:auto;background:#EAF3ED;border:1px solid #9DBEAA;color:var(--primary)}"));
  assert.ok(css.includes(".report-action.void-action{margin-left:auto;background:transparent;border:1px solid #E7B4B4;color:#B91C1C}"));
  assert.ok(!css.includes(".report-action.receipt-action{margin-right:auto;background:var(--primary)"));
  // tetap jauh + target aman mobile 44px
  assert.ok(css.includes("table.report-table td.report-actions{justify-content:space-between;gap:36px"));
  assert.ok(css.includes(".report-action{flex:0 0 38%;min-width:96px;min-height:44px;padding:9px 12px}"));
});

test("Gemini 9.2 + Batalkan 8.8: Struk soft hijau seragam, Kasir Utama, invoice seed kronologis, popup ringkas + chip + alasan tampil", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // Struk semua baris soft hijau sama; baris void tidak memudarkan tombol
  assert.ok(css.includes(".voided{opacity:1;text-decoration:none}"));
  assert.ok(css.includes('table.report-table tr.voided td:not(.report-actions):not([data-label="Status"]){opacity:.55'));
  assert.ok(css.includes(".report-action.receipt-action{background:#DDF0E3;border:1px solid #8FB89C;color:var(--primary);opacity:1}"));
  // struk tidak dobel Kasir: Kasir; login generik jadi Utama (Gemini 9.4, bukan Shift pagi)
  assert.ok(app.includes('user:"Utama"'));
  assert.ok(app.includes('["kasir","shift pagi"].includes(kasirRaw.toLowerCase())'));
  assert.ok(app.includes('?"Utama":kasirRaw.charAt(0).toUpperCase()'));
  // invoice seed diberi nomor sesudah tanggal diurutkan; data lama dinomori ulang
  assert.ok(app.includes("tx.sort((a,b)=>a.date.localeCompare(b.date));"));
  assert.ok(app.includes('tx.forEach((x,i)=>{x.id="INV-"+String(4100+i);});'));
  assert.ok(app.includes("return num>=4100&&num<=4113;"));
  assert.ok(app.includes("[...seedTx].sort((a,b)=>String(a.date).localeCompare(String(b.date)))"));
  assert.ok(app.includes(".forEach((x,i)=>{x.id=seedIds[i];});"));
  // popup copy tidak dobel + ringkasan pelanggan/bayar/total
  assert.ok(app.includes('$("#void-text").textContent=`${txNo(target)} · ${target.customer} · ${target.method} · ${rp(target.total)}`;'));
  assert.ok(!app.includes("Batalkan pesanan ${target.id} senilai"));
  assert.ok(html.includes('<p class="hint">Stok menu akan dikembalikan ke Data.</p>'));
  assert.ok(!html.includes("Stok menu dikembalikan ke Data setelah pesanan dibatalkan."));
  // Alasan batal wajib bertanda * + chip cepat yang mengisi input
  assert.ok(html.includes('Alasan batal <span class="required" aria-hidden="true">*</span>'));
  assert.ok(html.includes('id="void-reason" placeholder="Contoh: salah input menu" autocomplete="off" required aria-required="true"'));
  for(const reason of ["Salah input","Pelanggan batal"])
    assert.ok(html.includes(`data-void-reason="${reason}"`));
  assert.ok(!html.includes('data-void-reason="Uji coba"'));
  assert.ok(app.includes('$("#void-reason").value=b.dataset.voidReason;'));
  assert.ok(app.includes('b.setAttribute("aria-pressed",on)'));
  // tombol popup 50:50
  assert.ok(css.includes(".void-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}"));
  assert.ok(css.includes(".void-actions .btn{width:100%;min-height:48px"));
  // alasan tampil di kartu Laporan + struk dibatalkan (HTML dan teks bagikan)
  assert.ok(app.includes('<small class="void-reason">Alasan: ${escHtml(x.voidReason)}</small>'));
  assert.ok(app.includes('`Alasan batal: ${tx.voidReason||"tidak dicatat"}`'));
  assert.ok(app.includes('Alasan batal: ${escHtml(tx.voidReason||"tidak dicatat")}'));
  assert.ok(css.includes(".void-reason{display:block;"));
});

test("Cemong 85: label Bantuan lokal, kembalian bersih setelah bayar, Bayar nonaktif seketika saat qty 999", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  // jargon tuntas: header + meta + heading Pesanan/Data + note
  assert.ok(ai.includes('"✦ Bantuan lokal · AI belum tersambung"'));
  assert.ok(ai.includes('"Parse terakhir: lokal')); // v41 meta parse terakhir
  assert.ok(ai.includes('"Parse terakhir: lokal')); // v41 meta parse terakhir
  assert.ok(html.includes('id="ai-tx-title">✦ Tulis atau ucapkan pesanan, mengecek AI…'));
  assert.ok(html.includes('id="ai-master-title">✦ Tulis saja, mengecek AI…'));
  assert.ok(ai.includes('"Bantuan lokal")+" cuma bantu isi'));
  for(const src of [html,ai,app]) assert.ok(!src.includes("Parser lokal") && !src.includes("parser lokal"));
  // kembalian sidebar dibersihkan seketika di pay(), bukan menunggu render 900ms
  assert.ok(app.includes('$("#cash-in").value="";updateChange();'));
  // qty diketik melebihi stok: oninput langsung menonaktifkan Bayar + sticky + alasan
  assert.ok(app.includes("inp.oninput=()=>{"));
  assert.ok(app.includes('if(v>stock){\n        $("#pay-btn").disabled=true;$("#sticky-pay-btn").disabled=true;'));
  assert.ok(app.includes("block.textContent=`Bayar belum bisa: stok ${i.name} cuma ${stock}, pesanan ${v}. Kurangi dulu ya.`"));
  // nilai sah lagi memulihkan tombol tanpa render ulang
  assert.ok(app.includes('$("#pay-btn").disabled=total<=0||over.length>0;'));
});

test("Gemini 9.4: badge DIBATALKAN + alasan, toast batal lebar tipis bawah, Kasir Utama, modal aman keyboard, nominal Beranda dicoret", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // struk batal: badge DIBATALKAN tegas + alasan selalu tampil (data lama kosong = tidak dicatat)
  assert.ok(app.includes('status:tx.status==="void"?"DIBATALKAN":"LUNAS"'));
  assert.ok(app.includes('class="receipt-status ${tx.status==="void"?"void":"lunas"}"'));
  assert.ok(css.includes(".receipt-status.void{background:#FEE2E2;color:#991B1B;border:1.5px solid #FCA5A5}"));
  assert.ok(app.includes('class="receipt-note receipt-void-reason">Alasan batal:'));
  assert.ok(css.includes(".receipt-void-reason{margin-top:8px;"));
  assert.ok(app.includes('`Alasan batal: ${tx.voidReason||"tidak dicatat"}`'));
  // toast batal lebar tipis menempel bawah, varian khusus batal
  assert.ok(app.includes('function toast(msg,undo,variant){'));
  assert.ok(app.includes('t.className="toast"+(variant?" "+variant:"")'));
  assert.ok(app.includes('"stok kembali"'));
  assert.ok(css.includes(".toast.toast-wide{left:12px;right:12px;transform:none;top:auto;bottom:calc(12px + env(safe-area-inset-bottom))"));
  assert.ok(css.includes("border-radius:12px;padding:10px 14px;font-size:13.5px"));
  // Kasir Shift pagi -> Utama di seed, struk (termasuk data lama), dan chip header
  assert.ok(app.includes('user:"Utama"'));
  assert.ok(app.includes('["kasir","shift pagi"].includes(kasirRaw.toLowerCase())'));
  assert.ok(app.includes('?"Utama":kasirRaw.charAt(0).toUpperCase()'));
  assert.ok(html.includes("<small>Utama</small>"));
  assert.ok(!html.includes("Shift pagi"));
  // modal batal aman keyboard: viewport menyusut, modal atas + kartu dvh bisa digeser, fokus tanpa lompat
  assert.ok(html.includes("interactive-widget=resizes-content"));
  assert.ok(css.includes(".void-modal{place-items:start center;padding:12px;overflow-y:auto;overscroll-behavior:contain}"));
  assert.ok(css.includes(".void-card{width:min(420px,100%);max-height:calc(100dvh - 24px);overflow-y:auto;scroll-margin-top:12px}"));
  assert.ok(app.includes("reasonInput.focus({preventScroll:true});"));
  assert.ok(app.includes('$(".void-card")?.scrollIntoView({block:"start"})'));
  // Beranda: nominal transaksi batal dicoret, badge Dibatalkan jelas
  assert.ok(app.includes('class="tape-row ${x.status==="void"?"voided":""}"'));
  assert.ok(app.includes('\${escHtml(x.method)}\${x.status==="void"?" · Dibatalkan":""}'));
  assert.ok(css.includes(".tape-row.voided .tape-total{text-decoration:line-through;text-decoration-thickness:2px;opacity:.55}"));
  assert.ok(css.includes(".tape-row.voided .method-badge{opacity:1;background:#FEF2F2"));
});

test("Gemini struk batal + ringkasan: bukan bukti bayar, alasan merah, tunai dikembalikan, tombol outline, Bantuan lokal tidak dobel, tombol Perbarui", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const ai = fs.readFileSync(path.join(__dirname,"../public/assets/ai.js"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  const parser = fs.readFileSync(path.join(__dirname,"../lib/parser.js"),"utf8");
  const localParserSrc = fs.readFileSync(path.join(__dirname,"../public/assets/local-parser.js"),"utf8");
  // penutup struk batal bukan "Terima kasih" tapi bukan bukti pembayaran (HTML + teks bagikan)
  assert.ok(app.includes('tx.status==="void"?"Struk ini bukan bukti pembayaran.":"Terima kasih."'));
  assert.ok(app.includes('class="receipt-void-footer">Struk ini bukan bukti pembayaran.</div>'));
  assert.ok(css.includes(".receipt-void-footer{text-align:center;color:#991B1B;font-weight:800"));
  // alasan batal merah
  assert.ok(css.includes(".receipt-void-reason{margin-top:8px;padding:8px 10px;border:1px solid #FECACA;border-radius:8px;background:#FEF2F2;color:#991B1B;font-weight:700"));
  // dana dikembalikan sebesar total, menggantikan Tunai/Kembali (HTML + teks)
  assert.ok(app.includes('row(refundLabel,rp(tx.total))'));
  assert.ok(app.includes('row(refundLabel,rp(tx.total),"receipt-refund")'));
  assert.ok(css.includes(".receipt-refund{font-weight:800;color:#991B1B}"));
  // tombol outline saat batal, Bagikan hijau hanya struk lunas
  assert.ok(app.includes('$("#receipt-share").classList.toggle("primary",!voided);'));
  assert.ok(app.includes('document.querySelector(".receipt-actions").classList.toggle("void",voided);'));
  assert.ok(css.includes(".receipt-actions.void .btn{background:var(--surface);border:1.5px solid #D6A3A3;color:#991B1B}"));
  // ringkasan: badge Bantuan lokal tidak diulang meta, tombol jadi Perbarui sesudah dimuat
  const insightHandler = ai.slice(ai.indexOf("const insightBtn"));
  assert.ok(!insightHandler.includes("meta.textContent = aiMetaText(d);"));
  assert.ok(insightHandler.includes('meta.textContent = "berdasarkan periode ini";'));
  assert.ok(insightHandler.includes('insightBtn.textContent = "Perbarui ringkasan";'));
  assert.ok(insightHandler.includes("favorites: TL.FREQUENT || []"));
  assert.ok(app.includes('const btn=$("#ai-insight-btn");if(btn)btn.textContent="Lihat ringkasan";'));
  assert.ok(app.includes("overStockItems,FREQUENT};"));
  // insight lokal server + browser sama: (5 terjual), favorit hanya belum favorit, pendamping konkret stok aman
  for(const src of [parser, localParserSrc]){
    assert.ok(src.includes("(${q} terjual)"));
    assert.ok(src.includes("belum tampil di Menu favorit pada halaman Pesanan."));
    assert.ok(src.includes("sudah tampil di Menu favorit pada halaman Pesanan."));
    assert.ok(src.includes("stok keduanya aman"));
    assert.ok(!src.includes("dengan menu pendamping saat cafe"));
  }
});

test("Gemini 9.6: struk batal QRIS/Transfer dana dikembalikan sesuai cara bayar, jumlah pesanan Laporan tidak wrap aneh", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // label pengembalian mengikuti metode asal, termasuk fallback metode lain
  assert.ok(app.includes('tx.method==="Tunai"?"Tunai dikembalikan"'));
  assert.ok(app.includes('tx.method==="QRIS"?"Dana QRIS dikembalikan"'));
  assert.ok(app.includes('tx.method==="Transfer"?"Dana transfer dikembalikan"'));
  assert.ok(app.includes('`Dana ${tx.method||"pembayaran"} dikembalikan`'));
  // semua struk batal menampilkan refund, bukan hanya Tunai (teks bagikan + HTML)
  assert.ok(app.includes('...(tx.status==="void"?[row(refundLabel,rp(tx.total))]'));
  assert.ok(app.includes('+(tx.status==="void"?row(refundLabel,rp(tx.total),"receipt-refund")'));
  assert.ok(!app.includes('tx.status==="void"&&tunai?row("Tunai dikembalikan"'));
  // ringkasan: angka + satuan pesanan satu potongan nowrap, nominal juga utuh
  assert.ok(app.includes('<span class="summary-part summary-count">${lunas.length}&nbsp;pesanan&nbsp;dibayar</span>'));
  assert.ok(app.includes('<span class="summary-part">penjualan ${rp(omzet)}</span>'));
  assert.ok(app.includes('<span class="summary-part">rata-rata ${rp(lunas.length?omzet/lunas.length:0)}</span>'));
  assert.ok(app.includes('class="summary-sep"'));
  assert.ok(app.includes('<strong class="report-total-count">Total lunas (${lunas.length}&nbsp;pesanan)</strong>'));
  assert.ok(css.includes(".summary-part,.report-total-count{display:inline-block;white-space:nowrap}"));
});
