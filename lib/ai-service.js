"use strict";
/* Layanan AI bersama: dipakai server.js (Node lokal/Render) dan
   Vercel serverless functions (api/*). AI hanya DRAFT/insight. */
const { parseTransaction, parseMaster, localInsight } = require("./parser");
const nebius = require("./nebius");
const gemini = require("./gemini");
const { dbHealth } = require("./turso");
const { authHealth } = require("./auth");

const meta = (mode, extra) => Object.assign({ mode, needsApproval:true }, extra||{});

/* Prioritas AI: Nebius (wajib submit) > Gemini (cadangan demo) > lokal.
   Provider tanpa key dilewati; provider gagal -> coba berikutnya;
   semua gagal -> parser lokal, label jujur. */
function providers(env){
  return [
    { name:"Nebius", mode:"nebius-live", lib:nebius, cfg:nebius.config(env) },
    { name:"Gemini", mode:"gemini-live", lib:gemini, cfg:gemini.config(env) }
  ].filter(p=>p.cfg.apiKey);
}
async function chatChain(args, opts){
  opts = opts||{};
  let last = { ok:false, reason:"no-key", model:nebius.config(opts.env).model };
  for(const p of providers(opts.env)){
    const r = await p.lib.chatJSON({ ...args, env:opts.env, fetchImpl:opts.fetchImpl });
    if(r.ok) return { ...r, provider:p.name, mode:p.mode };
    last = { ...r, provider:p.name };
  }
  return last;
}

async function aiParseTransaction(body, opts){
  const started = Date.now();
  const catalog = { products: body.products||[], customers: body.customers||[] };
  const local = parseTransaction(body.text, catalog);
  const names = catalog.products.map(p=>`${p.code||p.id}|${p.name}|${p.price}`).join("\n");
  const custs = catalog.customers.map(c=>`${c.id}|${c.name}|${c.type||"Umum"}`).join("\n");
  const r = await chatChain({
    system:"Kamu parser transaksi kasir Indonesia. Balas HANYA JSON valid: {\"customerName\":string|null,\"items\":[{\"code\":string,\"qty\":number}],\"unknown\":[string]}. Hanya pakai code dari katalog. Jangan mengarang produk/harga. Draft saja, manusia approve. Kata \"susu\" saja = Kopi Susu Gula Aren bila ada di katalog. Kata \"roti\" saja AMBIGU: jangan pilih menu roti/bakery apa pun, masukkan \"roti\" ke unknown; kasir akan ditanya pilihannya. Menu spesifik seperti croissant/roti bakar tetap dipilih seperti biasa.",
    user:`Katalog produk (code|nama|harga):\n${names}\nPelanggan (id|nama|tipe):\n${custs}\nKalimat: ${body.text}`
  }, opts);
  if(r.ok && Array.isArray(r.data.items)){
    const byCode = new Map(catalog.products.map(p=>[String(p.code||p.id),p]));
    const items = [];
    for(const it of r.data.items){
      const p = byCode.get(String(it.code));
      const stockCap = typeof p?.stock==="number" ? Math.max(0,p.stock) : 999;
      const qty = Math.min(stockCap, Math.max(1, parseInt(it.qty,10)||1));
      if(p && qty>0){
        const ex = items.find(i=>i.code===(p.code||p.id));
        if(ex) ex.qty = Math.min(stockCap, ex.qty+qty);
        else items.push({ code:p.code||p.id, name:p.name, qty, price:p.price, masterPrice:p.price, edited:false, source:"ai-draft" });
      }
    }
    /* Guard deterministik: AI tidak boleh menebak "roti" jadi menu acak.
       Item bakery/roti dari AI hanya boleh sebanyak yang disebut spesifik
       (parser lokal); sisanya dibuang dan kasir ditanya pilihannya. */
    const ambiguities = local.ambiguities || [];
    if(ambiguities.length){
      const optionCodes = new Set(ambiguities.flatMap(a=>a.options.map(o=>String(o.code))));
      const explicitQty = new Map((local.items||[]).map(i=>[String(i.code),i.qty]));
      for(let i=items.length-1;i>=0;i--){
        if(!optionCodes.has(String(items[i].code))) continue;
        const allowed = explicitQty.get(String(items[i].code)) || 0;
        if(allowed<=0) items.splice(i,1);
        else items[i].qty = Math.min(items[i].qty, allowed);
      }
    }
    /* Qty eksplisit dari kalimat kasir adalah otoritas: Gemini yang
       salah baca "kopi susu 2" jadi 1 (atau melewatkan item) dikoreksi
       parser deterministik yang sama-sama terikat katalog+stok. */
    for(const li of local.items||[]){
      const ex = items.find(i=>String(i.code)===String(li.code));
      if(ex) ex.qty = li.qty; else items.push({...li});
    }
    const cust = catalog.customers.find(c=>c.name===r.data.customerName) || local.customer;
    const customerName = cust ? cust.name : (r.data.customerName || local.customerName || null);
    /* Hasil AI live yang kosong (stok habis / menu tak dikenal) tetap
       hasil AI live — jangan jatuh ke fallback lokal yang membuat label
       bertabrakan dengan heading Gemini/Nebius. */
    const unknown=[...new Set([...(Array.isArray(r.data.unknown)?r.data.unknown:[]),
      ...(local.unknown||[])].map(x=>String(x).trim()).filter(x=>x && x.toLowerCase()!=="roti"))];
    const outOfStock=local.outOfStock||[], capped=local.capped||[];
    const parts=[];
    if(cust) parts.push(`Pelanggan ${cust.name}${cust.type==="Member"?" (member, diskon 5% terpasang)":""} dipilih.`);
    else if(customerName) parts.push(`Pelanggan "${customerName}" belum ada di Data, jadi pesanan masih pelanggan umum.`);
    if(outOfStock.length) parts.push(outOfStock.join("; ")+".");
    if(capped.length) parts.push(`Jumlah ${capped.join(", ")}.`);
    if(unknown.length) parts.push(`Menu ini belum ada di Data: ${unknown.map(s=>`\u201C${s}\u201D`).join("; ")}.`);
    for(const a of ambiguities) parts.push(a.question);
    parts.push(items.length ? "Pesanan diisi AI "+r.provider+". Cek lagi, kalau sudah pas tekan Bayar."
      : ambiguities.length ? "Pesanan masih kosong, pilih dulu ya."
      : "Pesanan masih kosong, pilih menu lain yang stoknya ada ya.");
    return Object.assign(
      { customer: cust?{id:cust.id,name:cust.name,type:cust.type||"Umum"}:null, customerName, items,
        unknown, ambiguities, capped, outOfStock, note:parts.join(" ") },
      meta(r.mode,{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:r.model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}

const INSIGHT_TITLES = ["Menu paling laris","Stok mulai habis","Ide promo"];
function insightSlot(x, fallback){
  const t = String((x&&x.title)||"").toLowerCase();
  if(/stok/.test(t)) return 1;
  if(/promo|paket|bundling/.test(t)) return 2;
  if(/laris|penjualan|terlaris|favorit/.test(t)) return 0;
  return fallback;
}
function insightBodyOk(body, local, slot){
  const text = String(body||"").trim();
  if(!text) return false;
  /* Klaim favorit dicek backend: menu yang sudah favorit tidak boleh
     disebut belum favorit (Gemini pernah salah soal Kentang Goreng). */
  for(const name of local.favoriteNames||[]){
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    if(new RegExp(esc+"[^.]{0,80}belum[^.]{0,40}favorit","i").test(text)) return false;
    if(new RegExp("belum[^.]{0,40}favorit[^.]{0,80}"+esc,"i").test(text)) return false;
  }
  /* Kartu promo: menu stok 0/tipis (<=5) tidak boleh disebut sama
     sekali, termasuk sebagai jangkar paket. */
  if(slot===2) for(const name of local.promoUnsafeNames||[])
    if(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i").test(text)) return false;
  /* Kalimat favorit harus jelas dan persis maknanya; frasa kabur
     ("belum masuk daftar favorit") diganti kartu lokal. */
  /* Angka sisa stok kartu wajib cocok data: "Nama sisa N" yang salah
     (atau label kritis/menipis terbalik) menolak kartu -> lokal. */
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  for(const [name,stock] of Object.entries(local.stockByName||{})){
    const m = text.match(new RegExp(escRe(name)+"\\s+sisa\\s+(\\d+)\\s*(\\((kritis|menipis)\\))?","i"));
    if(m && Number(m[1])!==stock) return false;
    if(m && m[3] && ((stock<=3) !== (m[3].toLowerCase()==="kritis"))) return false;
    const sold = text.match(new RegExp(escRe(name)+"\\s*\\((\\d+)\\s+terjual\\)","i"));
    const top = (local.topProducts||[]).find(x=>x.name===name);
    if(sold && (!top || Number(sold[1])!==top.qty)) return false;
  }
  /* Kartu stok wajib menyebut SEMUA stok menipis dengan sisa persis,
     urut sisa terkecil; kurang/beda angka -> kartu lokal. */
  if(slot===1 && (local.lowStock||[]).length){
    let pos = -1;
    for(const p of local.lowStock){
      const idx = text.search(new RegExp(escRe(p.name)+"\\s+sisa\\s+"+p.stock+"\\b","i"));
      if(idx<0 || idx<pos) return false;
      pos = idx;
    }
  }
  if(slot===0 && /belum[^.]{0,40}favorit/i.test(text)
     && !/belum tampil di Menu favorit pada halaman Pesanan/i.test(text)) return false;
  /* Whitelist nama menu: frasa kapital berurutan di luar katalog
     (mis. menu karangan "Es Espresso") menolak kartu itu. */
  let scrubbed = text;
  const allowed = [...(local.menuNames||[]),
    ...(local.topProducts||[]).map(x=>x.name),
    ...(local.lowStock||[]).map(x=>x.name)]
    .filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const name of allowed)
    scrubbed = scrubbed.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"gi")," ");
  scrubbed = scrubbed.replace(/\b(Menu|Ide|Promo|Stok|Omzet|Produk|Performa|Penjualan|Status|Saran|Rata-rata|Belanja|Siapkan|Jaga|Coba|Paket|Bundling|AI|Gemini|Nebius|WIB|Rp)\b/g," ");
  if(/[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/.test(scrubbed)) return false;
  if(/(?:dengan|\+)\s+[A-Z][a-z]+/.test(scrubbed)) return false;
  return true;
}
async function aiInsight(body, opts){
  const started = Date.now();
  const local = localInsight(body);
  const r = await chatChain({
    system:"Kamu analis UMKM Indonesia. Balas HANYA JSON valid: {\"insights\":[{\"title\":string,\"body\":string}]} tepat 3 kartu berurutan dengan judul PERSIS: \"Menu paling laris\", \"Stok mulai habis\", \"Ide promo\". Spesifik dari angka yang diberi, jangan mengarang data. Tulis jumlah laris sebagai (N terjual). HANYA sebut nama menu dari whitelist menuNames; menu di luar whitelist dilarang. Klaim belum favorit HANYA untuk nama di nonFavoriteTop dan tulis persis kalimat: Catatan: <nama> belum tampil di Menu favorit pada halaman Pesanan. Bila nonFavoriteTop kosong, tulis: Semua menu terlaris ini sudah tampil di Menu favorit pada halaman Pesanan. Stok menipis: sebut SEMUA dari stok menipis persis format Nama sisa N (kritis) bila sisa <=3 atau Nama sisa N (menipis) bila 4-5, urut sisa paling kecil, angka JANGAN diubah dari data. Ide promo: tulis kata paket huruf kecil (bukan Bundling). HANYA sebut menu dari promoSafeNames (stok sisa >5), pendamping BERBEDA dari menu jangkarnya; DILARANG menyebut menu stok 0 atau tipis (promoUnsafeNames) di kartu promo, walau menu itu paling laris. Bila promoSafeNames kurang dari 2, sarankan tahan promo dan isi stok dulu tanpa menyebut nama menu stok tipis/habis.",
    user:`Ringkasan: omzet Rp${local.omzet}, transaksi ${local.transactions}, rata-rata Rp${local.average}, terlaris ${JSON.stringify(local.topProducts)}, stok menipis ${JSON.stringify(local.lowStock)}, menuNames (whitelist) ${JSON.stringify(local.menuNames)}, favoriteNames ${JSON.stringify(local.favoriteNames)}, nonFavoriteTop ${JSON.stringify(local.nonFavoriteTop)}, promoSafeNames ${JSON.stringify(local.promoSafeNames)}, promoUnsafeNames ${JSON.stringify(local.promoUnsafeNames)}, stok produk ${JSON.stringify((body.products||[]).map(p=>({code:p.code,name:p.name,stock:p.stock})))}.`
  }, opts);
  if(r.ok && Array.isArray(r.data.insights) && r.data.insights.length){
    /* Judul dikunci backend; kartu AI yang melanggar whitelist/favorit
       diganti kartu lokal sejenis, kartu lain tetap dari AI. */
    const slots = [null,null,null];
    r.data.insights.slice(0,3).forEach((x,i)=>{
      const slot = insightSlot(x,i);
      if(slots[slot]) return;
      const bodyText = String(x.body||"").replace(/\b[Bb]undling\b/g,"paket").trim();
      slots[slot] = insightBodyOk(bodyText, local, slot)
        ? { title:INSIGHT_TITLES[slot], body:bodyText }
        : local.insights[slot];
    });
    const insights = INSIGHT_TITLES.map((title,i)=>slots[i] || local.insights[i] || {title,body:""});
    return Object.assign({}, local, { insights },
      meta(r.mode,{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:r.model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}

async function aiParseMaster(body, opts){
  const started = Date.now();
  const local = parseMaster(body.text);
  const r = await chatChain({
    system:"Parser master kasir Indonesia. Balas HANYA JSON valid: {\"kind\":\"customer\"|\"product\",\"name\":string,\"code\":string,\"type\":string,\"price\":number}. Draft saja.",
    user:String(body.text||"")
  }, opts);
  if(r.ok && r.data && r.data.name){
    const kind = r.data.kind==="product"?"product":"customer";
    /* AI bisa balas "member" huruf kecil / tipe kosong: samakan ke opsi
       resmi, jangan sampai pelanggan member berubah jadi Umum. */
    const catOpts = kind==="product" ? ["Minuman","Bakery","Makanan Ringan"] : ["Umum","Member"];
    const type = catOpts.find(o=>o.toLowerCase()===String(r.data.type||"").trim().toLowerCase())
      || (catOpts.includes(local.type) ? local.type : catOpts[0]);
    return Object.assign({ kind,
      name:String(r.data.name), code:String(r.data.code||""), type,
      price:Math.max(0,parseInt(r.data.price,10)||0),
      note:"Data diisi AI "+r.provider+". Cek lagi, kalau sudah pas tekan Simpan data." },
      meta(r.mode,{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:r.model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}


/* Suara: rekaman -> transkrip server. Hasil hanya teks untuk kolom AI;
   kasir cek lalu tekan Isi pesanan. Tanpa key / endpoint gagal = fallback
   jujur, kasir tetap bisa ketik. Tidak pernah mengklaim live tanpa key. */
async function aiTranscribe(body, opts){
  opts = opts||{};
  let last = { ok:false, reason:"no-key", model:nebius.config(opts.env).whisperModel };
  for(const p of providers(opts.env)){
    const r = await p.lib.transcribeAudio({ audioBase64: body && body.audioBase64,
      mimeType: body && body.mimeType, env:opts.env, fetchImpl:opts.fetchImpl });
    if(r.ok) return { ok:true, text:r.text,
      note:"Ucapan sudah masuk. Cek dulu, lalu tekan Isi pesanan.",
      ...meta(p.mode, { model:r.model, latencyMs:r.latencyMs }) };
    last = { ...r, provider:p.name };
  }
  const note = last.reason === "no-key"
    ? "Transkrip suara belum aktif: key AI (Nebius/Gemini) belum terpasang di server, jadi rekaman tidak diteruskan. Ketik pesanan saja ya."
    : "Transkrip suara server belum bisa dipakai ("+last.reason+"). Ketik pesanan saja ya.";
  return { ok:false, text:"", note,
    ...meta("fallback-lokal", { model:last.model, latencyMs:last.latencyMs||0, reason:last.reason }) };
}

function health(env){
  const n = nebius.config(env), g = gemini.config(env);
  const active = n.apiKey ? { mode:"nebius-live", model:n.model, provider:"Nebius" }
    : g.apiKey ? { mode:"gemini-live", model:g.model, provider:"Gemini" }
    : { mode:"fallback-lokal", model:n.model, provider:null };
  return { ok:true, app:"tillora",
    aiMode: active.mode, aiProvider: active.provider,
    model: active.model, baseUrl: n.baseUrl,
    nebiusConfigured: !!n.apiKey, geminiConfigured: !!g.apiKey,
    geminiModel: g.model,
    voiceConfigured: !!(n.apiKey || g.apiKey),
    voiceProvider: active.provider, whisperModel: n.whisperModel,
    ...dbHealth(), ...authHealth() };
}
module.exports = { aiParseTransaction, aiInsight, aiParseMaster, aiTranscribe, health };
