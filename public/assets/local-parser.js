"use strict";
/* Parser lokal versi browser — fallback static (GitHub Pages) bila
   /api tidak ada. Logika sama dengan lib/parser.js (server).
   Label jujur: ini BUKAN Nebius live. */
/* Parser lokal deterministik — fallback jujur bila Nebius key kosong/gagal.
   Input contoh: "2 kopi 1 croissant untuk Ibu Rina"
   Output draft saja; manusia tetap approve sebelum bayar/simpan final. */

const WORD_NUM = { satu:1, dua:2, tiga:3, empat:4, lima:5, enam:6, tujuh:7, delapan:8, sembilan:9, sepuluh:10, se:1 };
/* Ejaan suara Indonesia: "kroisan" (hasil transkrip) = croissant.
   Tanpa ini parser/AI menandai menu yang sudah masuk keranjang
   sebagai "belum ada di Data" (bug HP Rico 22 Des). */
const WORD_ALIAS = { kroisan:"croissant", kroasan:"croissant",
  croisan:"croissant", kroissant:"croissant", croisant:"croissant", croissants:"croissant" };
const norm = s => String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim()
  .split(" ").map(w=>WORD_ALIAS[w]||w).join(" ");

/* Sapaan pelanggan: "Bu Rina" harus ketemu "Ibu Rina", "Pak Dedi" = "Bapak Dedi".
   Tanpa ini AI membuang nama pelanggan diam-diam dan diskon member hilang. */
const HONORIFIC = { bu:"ibu", ibu:"ibu", pak:"bapak", bapak:"bapak", mbak:"mbak", mas:"mas", kak:"kak", bang:"bang", om:"om", tante:"tante" };
function canonName(s){
  return norm(s).split(" ").filter(Boolean).map(w=>HONORIFIC[w]||w).join(" ");
}
function coreName(s){
  return canonName(s).split(" ").filter(w=>!Object.values(HONORIFIC).includes(w)).join(" ");
}
function matchCustomer(raw, customers){
  const target = extractCustomerName(raw) || raw;
  const text = " " + canonName(target) + " ";
  for(const c of customers||[]){
    const full = canonName(c.name), core = coreName(c.name);
    if(full && text.includes(" "+full+" ")) return c;
    // nama inti unik (mis. "Rina" dari "Ibu Rina") juga diterima
    if(core && core.length>2 && text.includes(" "+core+" ") &&
       (customers||[]).filter(x=>coreName(x.name)===core).length===1) return c;
  }
  return null;
}
function extractCustomerName(raw){
  const m = String(raw||"").match(/\b(?:untuk|buat|atas nama)\s+(.+?)(?=\s+(?:\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+[a-z]|\s*$)/i);
  if(!m) return null;
  const name = m[1].replace(/[.!?,;]+$/,"").trim();
  return name || null;
}

/* Kata pengisi pesanan yang boleh menyertai nama menu tanpa
   mengubah menu yang dimaksud. Kata benda asing (donat, nasi)
   TIDAK di sini: "donat cokelat" bukan Cokelat Panas. */
const FILLER_WORDS = new Set(["es","hangat","manis","extra","tambah",
  "lagi","ya","dong","tolong","minta","pesan","order","beli","x",
  "pcs","buah","gelas","porsi","panas","dingin","gula","less","sugar",
  "ice","normal","large","regular"]);
function matchProduct(segment, products){
  const seg = " " + norm(segment) + " ";
  const segWords = norm(segment).split(" ").filter(w=>w.length>2);
  let best = null, bestScore = 0;
  for(const p of products||[]){
    const name = norm(p.name), code = norm(p.code||p.id);
    /* Semua kata bermakna di kalimat harus bagian nama menu/kode
       atau kata pengisi; satu kata benda asing = menu lain yang
       belum ada di Data, jangan ditebak ke menu mirip sebagian. */
    const nameWords = new Set([...name.split(" "), ...code.split(" ")]);
    if(segWords.some(w=>!nameWords.has(w) && !FILLER_WORDS.has(w)))
      continue;
    let score = 0;
    if(code && seg.includes(" "+code+" ")) score += 10;
    for(const w of name.split(" ")){ if(w.length>2 && seg.includes(" "+w+" ")) score += w.length; }
    if(name && seg.includes(name)) score += 20;
    if(score > bestScore){ bestScore = score; best = p; }
  }
  return bestScore >= 3 ? best : null;
}

/* Kata generik ambigu jangan ditebak acak: "susu" saja memang Kopi Susu,
   tapi "roti" saja bisa banyak menu bakery — tanya kasir, jangan masuk draft. */
const ROTI_WORDS = ["roti","croissant","roll","bread","danish","pain","banana"];
function rotiOptions(products){
  return (products||[]).filter(p=>{
    const type = norm(p.type||p.category||"");
    const name = norm(p.name);
    return type==="bakery" || ROTI_WORDS.some(w=>(" "+name+" ").includes(" "+w+" "));
  }).map(p=>({ code:p.code||p.id, name:p.name, price:p.price,
    stock: typeof p.stock==="number" ? p.stock : null }));
}
function susuProduct(products){
  return (products||[]).find(p=>{
    const n = " "+norm(p.name)+" ";
    return n.includes(" kopi ") && n.includes(" susu ");
  }) || null;
}

function parseTransaction(text, catalog){
  const products = (catalog && catalog.products) || [];
  const customers = (catalog && catalog.customers) || [];
  const raw = String(text||"").trim();
  const lower = " " + norm(raw) + " ";
  const customerName = extractCustomerName(raw);
  const customer = matchCustomer(raw, customers);
  // buang frasa pelanggan: "untuk X" / "buat X" / "atas nama X"
  let body = customerName
    ? raw.replace(new RegExp("\\b(?:untuk|buat|atas nama)\\s+" +
        customerName.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i")," ").trim()
    : raw;
  if(customer) body = body.replace(new RegExp(customer.name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i")," ");
  // segmen: pisah koma / "dan" / "lalu" / "+"
  const segments = body.split(/,|\+|\bdan\b|\blalu\b/i).map(s=>s.trim()).filter(Boolean);
  const items = [], unknown = [], ambiguities = [];
  const capped = [], outOfStock = [];
  const pushItem = (p, qty) => {
    /* Jumlah tidak pernah melebihi stok: "999 kopi" berhenti di stok,
       bukan jadi 1001 saat digabung keranjang lama. */
    const stock = typeof p.stock==="number" ? Math.max(0,p.stock) : null;
    const ex = items.find(i=>i.code===(p.code||p.id));
    const wanted = (ex?ex.qty:0) + qty;
    const finalQty = stock==null ? wanted : Math.min(wanted, stock);
    if(stock===0){ const m=`Stok ${p.name} habis, tidak masuk pesanan`; if(!outOfStock.includes(m)) outOfStock.push(m); }
    else if(stock!=null && wanted>stock) capped.push(`Qty ${p.name} disesuaikan stok, dibatasi stok maks ${stock}`);
    if(finalQty<=0) return;
    if(ex) ex.qty = finalQty;
    else items.push({ code:p.code||p.id, name:p.name, qty:finalQty, price:p.price, masterPrice:p.price, edited:false, source:"ai-draft" });
  };
  for(const seg of segments){
    // pola berulang: [qty] nama...  mis. "2 kopi 1 croissant" tanpa koma
    let rest = " " + norm(seg) + " ";
    let guard = 0, matchedAny = false;
    while(rest.trim() && guard++ < 8){
      const m = rest.match(/^\s*(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)?\s*(x|pcs|buah|gelas|porsi)?\s+(.+)$/);
      if(!m) break;
      let qty = m[1] ? (WORD_NUM[m[1]] ?? parseInt(m[1],10)) : 1;
      const tail = m[3];
      // coba potong tail di angka berikutnya untuk item berikutnya
      let nextQty = tail.search(/\s(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+[a-z]/);
      /* "kopi susu dua gelas": qty+satuan di belakang adalah qty
         item ini, bukan awal item berikutnya. */
      if(nextQty > 0 && /^\s*(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+(x|pcs|buah|gelas|porsi)\s*$/.test(tail.slice(nextQty)))
        nextQty = -1;
      let chunk = nextQty > 0 ? tail.slice(0,nextQty) : tail;
      /* Qty di belakang nama juga sah: "kopi susu 2 maya",
         "cinnamon roll 3" — jangan diam-diam jadi qty 1. */
      if(!m[1]){
        const tq = norm(chunk).match(/^(.+?)\s+(?:x\s*)?(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)(?:\s+(?:x|pcs|buah|gelas|porsi))?$/);
        if(tq){ chunk = tq[1]; qty = WORD_NUM[tq[2]] ?? parseInt(tq[2],10); }
      }
      if(norm(chunk)==="roti"){
        const options = rotiOptions(products);
        const exAmb = ambiguities.find(a=>a.term==="roti");
        if(exAmb) exAmb.qty += qty;
        else ambiguities.push({ term:"roti", qty,
          question:"Menu roti yang mana? Pilih dulu ya, belum masuk pesanan.", options });
        matchedAny = true;
        rest = nextQty > 0 ? " " + tail.slice(nextQty+1) + " " : "";
        continue;
      }
      const p = norm(chunk)==="susu" ? (susuProduct(products) || matchProduct(chunk, products))
        : matchProduct(chunk, products);
      if(!p){
        if(norm(chunk)) unknown.push(chunk.trim() + (qty > 1 ? " " + qty : ""));
        matchedAny = true;
        rest = nextQty > 0 ? " " + tail.slice(nextQty+1) + " " : "";
        continue;
      }
      pushItem(p, qty); matchedAny = true;
      rest = nextQty > 0 ? " " + tail.slice(nextQty+1) + " " : "";
    }
    if(guard >= 8 && rest.trim()) unknown.push(rest.trim());
    if(!matchedAny && seg) unknown.push(seg);
  }
  const notes = [];
  if(customer) notes.push(`Pelanggan ${customer.name}${customer.type==="Member"?" (member, diskon 5% terpasang)":""} dipilih.`);
  else if(customerName) notes.push(`Pelanggan "${customerName}" belum ada di Data, jadi pesanan masih pelanggan umum. Tambah dulu kalau mau diskon member.`);
  if(outOfStock.length) notes.push(outOfStock.join("; ")+".");
  if(capped.length) notes.push(`Jumlah ${[...new Set(capped)].join(", ")}.`);
  if(unknown.length) notes.push(`Menu ini belum ada di Data: ${unknown.map(s=>`\u201C${s}\u201D`).join("; ")}.`);
  for(const a of ambiguities) notes.push(a.question);
  /* Keranjang kosong jangan disuruh Bayar: bedakan habis vs tak dikenal,
     arahkan pilih menu lain. */
  notes.push(items.length ? "Cek lagi, kalau sudah pas tekan Bayar."
    : ambiguities.length ? "Pesanan masih kosong, pilih dulu ya."
    : "Pesanan masih kosong, pilih menu lain yang stoknya ada ya.");
  return {
    customer: customer ? { id:customer.id, name:customer.name, type:customer.type||"Umum" } : null,
    customerName: customer ? customer.name : customerName,
    items, unknown, ambiguities, capped:[...new Set(capped)], outOfStock,
    needsApproval: true,
    note: notes.join(" ")
  };
}

function parseMaster(text){
  const raw = String(text||"").trim();
  // "produk Kopi Susu harga 18000 kategori Minuman" / "pelanggan Ibu Rina 0812 member"
  const priceM = raw.match(/(?:harga|rp\.?)\s*([\d.]+)/i);
  const phoneM = raw.match(/(08\d[\d\- ]{6,})/);
  const isProduct = /\b(produk|barang|menu)\b/i.test(raw) || !!priceM;
  let name = raw
    .replace(/\b(produk|barang|menu|pelanggan|customer|tambah|baru)\b/gi," ")
    .replace(/(?:harga|rp\.?)\s*[\d.]+/i," ")
    .replace(/(?:kategori|tipe)\s+\w+/i," ")
    .replace(/(08\d[\d\- ]{6,})/," ")
    .replace(/\b(member|umum)\b/gi," ")
    .replace(/\s+/g," ").trim();
  name = name.replace(/\b\w/g, c=>c.toUpperCase());
  const catM = raw.match(/(?:kategori|tipe)\s+(\w+)/i);
  return {
    kind: isProduct ? "product" : "customer",
    name,
    code: phoneM ? phoneM[1].trim() : "",
    type: catM ? catM[1].replace(/\b\w/g,c=>c.toUpperCase()) : (/\bmember\b/i.test(raw) ? "Member" : "Umum"),
    price: priceM ? parseInt(priceM[1].replace(/\./g,""),10) : 0,
    needsApproval: true,
    note: "Data sudah diisi AI. Cek lagi, kalau sudah pas tekan Simpan data."
  };
}

function localInsight(data){
  const tx = (data && data.transactions) || [];
  const products = (data && data.products) || [];
  const lunas = tx.filter(t=>t.status==="lunas");
  const omzet = lunas.reduce((a,t)=>a+(t.total||0),0);
  const sold = {};
  for(const t of lunas) for(const i of t.items||[]) sold[i.name]=(sold[i.name]||0)+(i.qty||0);
  const top = Object.entries(sold).sort((a,b)=>b[1]-a[1]).slice(0,3);
  /* Stok menipis urut naik (paling kritis duluan), nama sama tidak dobel:
     yang tampil sisa terkecilnya. */
  const lowByName = new Map();
  for(const p of products){
    if(typeof p.stock!=="number" || p.stock>5) continue;
    const key = norm(p.name);
    if(!lowByName.has(key) || p.stock<lowByName.get(key).stock)
      lowByName.set(key,{ name:p.name, stock:p.stock });
  }
  const lowStock = [...lowByName.values()]
    .sort((a,b)=>(a.stock-b.stock) || a.name.localeCompare(b.name,"id-ID"));
  const avg = lunas.length ? Math.round(omzet/lunas.length) : 0;
  const insights = [];
  /* Gemini: angka laris ditulis "(5 terjual)", saran Menu favorit hanya
     untuk menu yang BELUM favorit, promo menyebut pendamping konkret
     yang stoknya aman (bukan "menu pendamping" generik). */
  const byName = new Map(products.map(p=>[p.name,p]));
  const favoriteCodes = new Set((data && data.favorites) || []);
  const isFavorite = name => { const p = byName.get(name); return !!(p && favoriteCodes.has(p.code)); };
  if(!top.length) insights.push({ title:"Menu paling laris",
      body:"Belum ada penjualan lunas pada periode ini." });
  if(top.length){
    const belumFavorit = top.filter(([n])=>!isFavorite(n)).map(([n])=>n);
    const favNote = !favoriteCodes.size
      ? "Jaga stoknya."
      : belumFavorit.length
        ? `Jaga stoknya. Catatan: ${belumFavorit.join(", ")} belum tampil di Menu favorit pada halaman Pesanan.`
        : "Jaga stoknya. Semua menu terlaris ini sudah tampil di Menu favorit pada halaman Pesanan.";
    insights.push({ title:"Menu paling laris",
      body:`${top.map(([n,q])=>`${n} (${q} terjual)`).join(", ")}. ${favNote}` });
  }
  if(lowStock.length) insights.push({
    title:"Stok mulai habis",
    body: lowStock.map(p=>`${p.name} sisa ${p.stock}${p.stock<=3?" (kritis)":" (menipis)"}`).join(", ")
      +(lowStock.some(p=>p.stock===0)
        ? ". Ada yang sudah habis \u2014 restok sekarang, menu itu tidak bisa dijual."
        : ". Siapkan stok lagi sebelum kehabisan.")});
  else insights.push({ title:"Stok mulai habis", body:"Di data contoh ini belum ada stok yang menipis." });
  /* Jangkar promo: menu laris yang stoknya masih aman (>5) kalau ada;
     pendamping: menu lain yang juga laku dan stoknya aman (>=10),
     supaya promo tidak mendorong menu yang hampir habis. */
  const stockOf = name => { const p = byName.get(name); return p && typeof p.stock==="number" ? p.stock : null; };
  /* Jangkar promo WAJIB stok aman >5: menu laris stok 0/tipis tidak
     boleh dipromosikan, walau dia yang paling laku. */
  const anchor = (top.find(([n])=>(stockOf(n) ?? 0) > 5) || [])[0];
  /* Promo tidak dobel: pendamping wajib menu BERBEDA dari jangkar
     (nama dinormalisasi, jadi "Kopi Susu" vs "kopi  susu" tetap sama)
     dan pool didedupe per nama supaya paket A + A tidak pernah muncul. */
  const anchorKey = anchor ? norm(anchor) : "";
  const companionByName = new Map();
  for(const p of products){
    if(typeof p.stock!=="number" || p.stock<10) continue;
    const key = norm(p.name);
    if(key===anchorKey || companionByName.has(key)) continue;
    companionByName.set(key,p);
  }
  const companionPool = [...companionByName.values()];
  /* Pendamping jangan menu receh (air mineral): utamakan harga >= Rp10rb
     kalau ada, lalu yang juga laku, lalu stok terbesar. */
  const companion = (companionPool.filter(p=>(p.price||0)>=10000).length
      ? companionPool.filter(p=>(p.price||0)>=10000) : companionPool)
    .sort((a,b)=>((sold[b.name]||0)-(sold[a.name]||0)) || (b.stock-a.stock))[0]
    || products.filter(p=>norm(p.name)!==anchorKey && typeof p.stock==="number" && p.stock>5)
      .sort((a,b)=>b.stock-a.stock)[0];
  insights.push({ title:"Ide promo", body: anchor && companion
    ? `Coba paket ${anchor} + ${companion.name} saat cafe lagi sepi, stok keduanya aman (${anchor} sisa ${stockOf(anchor)}, ${companion.name} sisa ${companion.stock}). Rata-rata belanja sekarang Rp${avg.toLocaleString("id-ID")}.`
    : top.length
      ? `Tahan dulu promo paket: stok menu terlaris lagi tipis atau habis. Isi stok dulu, baru buat paket dari menu yang sisanya di atas 5. Rata-rata belanja sekarang Rp${avg.toLocaleString("id-ID")}.`
      : "Penjualan masih terlalu sedikit untuk memberi saran promo." });
  return { omzet, transactions:lunas.length, average:avg, topProducts:top.map(([name,qty])=>({name,qty})), lowStock,
    favoriteNames: products.filter(p=>favoriteCodes.has(p.code)).map(p=>p.name),
    nonFavoriteTop: top.filter(([n])=>!isFavorite(n)).map(([name,qty])=>({name,qty})),
    menuNames: [...new Set(products.map(p=>p.name).filter(Boolean))],
    /* Promo hanya boleh menyebut menu stok aman >5; stok 0/tipis dilarang. */
    promoSafeNames: [...new Set(products.filter(p=>typeof p.stock==="number"&&p.stock>5).map(p=>p.name))],
    promoUnsafeNames: [...new Set(products.filter(p=>typeof p.stock!=="number"||p.stock<=5).map(p=>p.name).filter(Boolean))],
    /* Angka sisa resmi per nama (terkecil bila nama dobel): backend
       menolak kartu AI yang menulis sisa stok tidak cocok data. */
    stockByName: Object.fromEntries([...products.reduce((m,p)=>{ if(p.name&&typeof p.stock==="number"&&(!m.has(p.name)||p.stock<m.get(p.name))) m.set(p.name,p.stock); return m; },new Map())]),
    insights };
}

(function(g){ const api={ parseTransaction, parseMaster, localInsight, norm, matchProduct };
  if(typeof module!=="undefined" && module.exports) module.exports=api;
  g.TilloraLocalParser=api; })(typeof window!=="undefined"?window:globalThis);
