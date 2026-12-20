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
  for(const t of ["Pilih menu, cek, lalu bayar.","ketik atau bicara, cek dulu sebelum bayar",
    'placeholder="2 kopi susu, 1 roti buat Bu Rina"',
    "Ketik atau tekan Suara lalu bicara. AI cuma bantu isi, cek dulu sebelum tekan Bayar.",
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
  assert.ok(app.includes("Total lunas (${lunas.length} pesanan)"));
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
  assert.ok(app.includes('$("#pay-btn").disabled=total<=0;'));
  assert.ok(app.includes('$("#sticky-pay-btn").disabled=total<=0;'));
  assert.ok(app.includes("`${itemCount} menu`"));
});

test("Gemini ronde 2: palette, stok, badge, diskon, tunai, batalkan, kartu ringkas", ()=>{
  const app = fs.readFileSync(path.join(__dirname,"../public/assets/app.js"),"utf8");
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/assets/styles.css"),"utf8");
  // placeholder pendek Beranda/Data/modal cari
  for(const p of ['placeholder="Cari menu…"','placeholder="Kopi Susu 18000"',
    'placeholder="Ibu Rina / Kopi Susu"','placeholder="Cari nama/kode…"','placeholder="Cari nama menu…"'])
    assert.ok(html.includes(p), p);
  assert.ok(!html.includes("Mau ke mana?"));
  // palette: shortcut sembunyi mobile, Bayar sembunyi cart kosong / di Laporan
  assert.ok(app.includes("c.shortcut&&!isMobile()"));
  assert.ok(app.includes('S.draft.items.length>0&&$("#view-report").hidden'));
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
  assert.ok(html.includes('id="draft-meta">Belum tersimpan<'));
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
  assert.ok(app.includes('<small class="master-meta mono">${x.code} · ${x.type}</small>'));
  assert.ok(app.includes('class="master-detail-cell mono nowrap-cell"'));
  assert.ok(css.includes("table.master-table td.master-detail-cell{display:none}"));
  assert.ok(css.includes("table.master-table .master-meta{display:block}"));
  // harga + stok sejajar dalam satu sel/baris
  assert.ok(app.includes('<td class="price-stock-cell" data-label="Harga · Stok"><span class="price-stock-line">'));
  assert.ok(app.includes('<strong class="num master-price">${rp(x.price)}</strong>'));
  assert.ok(css.includes(".price-stock-line{display:flex;align-items:center;justify-content:space-between"));
  // indikator Tersimpan per kartu, dipasang saat nama/stok/foto/form disimpan
  assert.ok(app.includes('class="saved-indicator" data-saved="${kind}:${x.id}"'));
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
  assert.ok(app.includes('itemCount?`${itemCount} menu`:"Keranjang kosong"'));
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
  assert.ok(app.includes('<small class="freq-sku mono">${p.code}</small>'));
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
  assert.ok(app.includes('badge stock-warn">Stok cuma ${prod.stock??0}'));
  assert.ok(app.includes("Kurangi dulu ya.`);return;"));
  // tunai kembalian di struk
  assert.ok(app.includes("Tunai ${rp(cash)} · Kembali ${rp(cash-total)}"));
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
  assert.ok(ai.includes("Transkrip suara belum aktif: key Nebius belum terpasang di server. Ketik pesanan saja ya."));
  assert.ok(ai.includes("Izin mikrofon ditolak."));
  assert.ok(ai.includes("Browser ini belum mendukung rekam suara. Ketik pesanan saja ya."));
  assert.ok(ai.includes("Ucapan sudah masuk. Cek dulu, lalu tekan Isi pesanan."));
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
  assert.ok(app.includes('<span class="method-badge">${x.method}'));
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
  assert.ok(app.includes('class="bar-value num">${rpShort(byDay[d])}'));
  assert.ok(app.includes('class="bar-date">${d.slice(8)}'));
  assert.ok(app.includes('role="img" aria-label="${fmtDateKey(d)} (WIB): ${rp(byDay[d])}"'));
  assert.ok(css.includes(".bar-value{"));
  // frasa AI/laporan: periode, bukan waktu
  assert.ok(html.includes("membaca penjualan pada periode ini."));
  assert.ok(app.includes("belum ada penjualan pada periode ini."));
  assert.ok(ai.includes("Belum ada saran untuk periode ini."));
  assert.ok(!html.includes("di waktu ini") && !app.includes("di waktu ini"));
  // Pesanan: chip kategori 2x2 mobile, Makanan Ringan tidak orphan
  assert.ok(css.includes(".freq-filter{display:grid;grid-template-columns:1fr 1fr"));
  // helper suara: ketik atau bicara
  assert.ok(html.includes("Tulis atau ucapkan pesanan, AI bantu isi"));
  assert.ok(html.includes("ketik atau bicara, cek dulu sebelum bayar"));
  assert.ok(html.includes("Ketik atau tekan Suara lalu bicara."));
});
