"use strict";
/* Parser lokal versi browser — fallback static (GitHub Pages) bila
   /api tidak ada. Logika sama dengan lib/parser.js (server).
   Label jujur: ini BUKAN Nebius live. */
/* Parser lokal deterministik — fallback jujur bila Nebius key kosong/gagal.
   Input contoh: "2 kopi 1 croissant untuk Ibu Rina"
   Output draft saja; manusia tetap approve sebelum bayar/simpan final. */

const WORD_NUM = { satu:1, dua:2, tiga:3, empat:4, lima:5, enam:6, tujuh:7, delapan:8, sembilan:9, sepuluh:10, se:1 };
const norm = s => String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();

function matchProduct(segment, products){
  const seg = " " + norm(segment) + " ";
  let best = null, bestScore = 0;
  for(const p of products||[]){
    const name = norm(p.name), code = norm(p.code||p.id);
    let score = 0;
    if(code && seg.includes(" "+code+" ")) score += 10;
    for(const w of name.split(" ")){ if(w.length>2 && seg.includes(" "+w+" ")) score += w.length; }
    if(name && seg.includes(name)) score += 20;
    if(score > bestScore){ bestScore = score; best = p; }
  }
  return bestScore >= 3 ? best : null;
}

function parseTransaction(text, catalog){
  const products = (catalog && catalog.products) || [];
  const customers = (catalog && catalog.customers) || [];
  const raw = String(text||"").trim();
  const lower = " " + norm(raw) + " ";
  let customer = null;
  for(const c of customers){
    if(lower.includes(" "+norm(c.name)+" ")){ customer = c; break; }
  }
  // buang frasa pelanggan: "untuk X" / "buat X" / "atas nama X"
  let body = raw.replace(/\b(untuk|buat|atas nama)\s+.+$/i, "").trim();
  if(customer) body = body.replace(new RegExp(customer.name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i")," ");
  // segmen: pisah koma / "dan" / "lalu" / "+"
  const segments = body.split(/,|\+|\bdan\b|\blalu\b/i).map(s=>s.trim()).filter(Boolean);
  const items = [], unknown = [];
  const pushItem = (p, qty) => {
    const ex = items.find(i=>i.code===(p.code||p.id));
    if(ex) ex.qty += qty;
    else items.push({ code:p.code||p.id, name:p.name, qty, price:p.price, masterPrice:p.price, edited:false, source:"ai-draft" });
  };
  for(const seg of segments){
    // pola berulang: [qty] nama...  mis. "2 kopi 1 croissant" tanpa koma
    let rest = " " + norm(seg) + " ";
    let guard = 0, matchedAny = false;
    while(rest.trim() && guard++ < 8){
      const m = rest.match(/^\s*(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)?\s*(x|pcs|buah|gelas|porsi)?\s+(.+)$/);
      if(!m) break;
      const qty = m[1] ? (WORD_NUM[m[1]] ?? parseInt(m[1],10)) : 1;
      const tail = m[3];
      // coba potong tail di angka berikutnya untuk item berikutnya
      const nextQty = tail.search(/\s(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s+[a-z]/);
      const chunk = nextQty > 0 ? tail.slice(0,nextQty) : tail;
      const p = matchProduct(chunk, products);
      if(!p) break;
      pushItem(p, qty); matchedAny = true;
      rest = nextQty > 0 ? " " + tail.slice(nextQty+1) + " " : "";
    }
    if(!matchedAny && seg) unknown.push(seg);
  }
  return {
    customer: customer ? { id:customer.id, name:customer.name, type:customer.type||"Umum" } : null,
    items, unknown,
    needsApproval: true,
    note: unknown.length ? `Tidak dikenali: ${unknown.join("; ")}. Cek manual sebelum bayar.` : "Draft AI — periksa ticket, lalu Bayar F8 bila benar."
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
    note: "Draft master dari AI — periksa 3 field, lalu Simpan bila benar."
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
  const lowStock = products.filter(p=>typeof p.stock==="number" && p.stock<=5)
    .map(p=>({ name:p.name, stock:p.stock }));
  const avg = lunas.length ? Math.round(omzet/lunas.length) : 0;
  const insights = [];
  if(top.length) insights.push({ title:"Produk terlaris", body:`${top.map(([n,q])=>`${n} (${q})`).join(", ")}. Jaga stok & tampilkan di Sering dibeli.` });
  if(lowStock.length) insights.push({ title:"Stok menipis", body:lowStock.map(p=>`${p.name} sisa ${p.stock}`).join(", ")+". Pesan ulang sebelum habis." });
  else insights.push({ title:"Stok", body:"Belum ada data stok menipis di katalog demo. Isi stok master agar peringatan akurat." });
  insights.push({ title:"Saran promo", body: top.length
    ? `Bundel ${top[0][0]} dengan item pelengkap jam sepi; target naikkan rata-rata transaksi dari Rp${avg.toLocaleString("id-ID")}.`
    : "Belum cukup transaksi untuk saran promo yang jujur." });
  return { omzet, transactions:lunas.length, average:avg, topProducts:top.map(([name,qty])=>({name,qty})), lowStock, insights };
}

(function(g){ const api={ parseTransaction, parseMaster, localInsight, norm };
  if(typeof module!=="undefined" && module.exports) module.exports=api;
  g.TilloraLocalParser=api; })(typeof window!=="undefined"?window:globalThis);
