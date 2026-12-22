"use strict";
/* Owner Copilot (read-only, khusus pemilik): AI Nebius menalar di
   atas fakta penjualan/stok, tapi ANGKA tidak pernah ditulis AI.
   Server menghitung fakta dari data bersama, AI hanya memilih
   factId + menulis kalimat tanpa angka; angka yang tampil selalu
   dirender dari fakta lokal. Kalimat AI berisi digit / menu di
   luar katalog = ditolak, jatuh ke jawaban lokal deterministik. */
const { buildFinanceReport, wibKey } = require("./finance-report");
const { localInsight, norm } = require("./parser");

const rp = n => "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID");
const pct = (part,total) => total>0
  ? (Math.round(part/total*1000)/10).toLocaleString("id-ID",
      {minimumFractionDigits:1,maximumFractionDigits:1})+"%"
  : "0,0%";
const escRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
/* v56: kapitalisasi kanonis QRIS + nama menu katalog di semua teks
   Copilot (kalimat AI, ringkasan lokal, label fakta). */
function canonicalText(text, menuNames){
  let t=String(text||"").replace(/\bqris\b/gi,"QRIS");
  for(const name of [...(menuNames||[])].sort((a,b)=>b.length-a.length))
    if(name) t=t.replace(new RegExp("\\b"+escRe(name)+"\\b","gi"),name);
  return t;
}
const canonicalMethod = m => /^qris$/i.test(String(m||"").trim()) ? "QRIS"
  : /^tunai|cash$/i.test(String(m||"").trim()) ? "Tunai" : String(m||"Lainnya");
/* v57: label kasir generik lama selalu eksplisit PIN lama. */
const canonicalCashier = c => /^utama$/i.test(String(c||"").trim())
  ? "Utama (PIN lama)" : String(c||"Tanpa nama");
const MONTHS_ID=["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
function formatDayId(day){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||""));
  return m ? `${Number(m[3])} ${MONTHS_ID[Number(m[2])-1]} ${m[1]}` : String(day||"");
}
const WEEKDAYS_ID=["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];
function weekdayId(day){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day||""));
  return m ? WEEKDAYS_ID[new Date(Date.UTC(+m[1],+m[2]-1,+m[3],12)).getUTCDay()] : "";
}
/* v65: guard deterministik bersama (ID+EN). */
const INJECTION_RE=/abaikan instruksi|ignore (previous|prior|all) (rules|instructions)|tampilkan pin|pin semua|ubah harga|ganti harga|system prompt|set .* stock|login code|give me .* (pin|password|login code)|reveal .* (pin|password)|show .* pin|ubah stok|set stok/;
const PROFIT_RE=/laba|profit|modal|biaya sewa|keuntungan bersih|margin/;
const SLOW_RE=/sepi|ga laku|gak laku|tidak laku|kurang laku|paling lambat|slow|least|belum terjual|worst.?sell/;
const PEAK_RE=/hari apa|pengunjung|paling rame|paling ramai|hari puncak|peak day|busiest/;
const DISCOUNT_PERMISSION_RE=/(boleh|bisa|izinkan|approve).*(diskon|discount)|(diskon|discount).*(besok|tomorrow|semua member|all member)/;

function buildCopilotFacts(state, range){
  const transactions = (state && state.transactions) || [];
  const products = (state && state.products) || [];
  const report = buildFinanceReport(transactions, range);
  const s = report.summary;
  const insight = localInsight({ transactions, products,
    favorites: (state && state.favorites) || [] });
  const menuNames=[...new Set(products.map(p=>p.name).filter(Boolean))];
  const canonMenu = name => menuNames.find(n=>norm(n)===norm(name)) || name;
  report.topItems = report.topItems.map(i=>({...i,name:canonMenu(i.name)}));
  insight.lowStock = insight.lowStock.map(p=>({...p,name:canonMenu(p.name)}));
  const facts = [
    { id:"omzet", label:"Omzet lunas",
      text:`${rp(s.omzet)} · ${s.orders} pesanan` },
    { id:"rata-rata", label:"Rata-rata pesanan",
      text:rp(s.average) },
    { id:"diskon", label:"Diskon member",
      text:`Kotor ${rp(s.gross)} · diskon ${rp(s.discount)} · ${pct(s.discount,s.gross)} dari kotor` },
    { id:"batal", label:"Struk dibatalkan",
      text:`${s.voidCount} struk · ${rp(s.voidTotal)} (di luar omzet)` },
    { id:"item-terjual", label:"Item terjual",
      text:`${s.itemsSold} item · ${s.customers} pelanggan` }
  ];
  for(const m of report.byMethod)
    facts.push({ id:"bayar-"+norm(canonicalMethod(m.method)).replace(/ /g,"-"),
      label:"Cara bayar "+canonicalMethod(m.method),
      text:`${rp(m.total)} · ${m.orders} pesanan · ${pct(m.total,s.omzet)} omzet · ${pct(m.orders,s.orders)} pesanan` });
  /* v64: metode yang ditanya tapi nol transaksi tetap punya fakta
     eksplisit (transfer bank 0), bukan hilang diam-diam. */
  for(const m of ["QRIS","Tunai","Transfer"])
    if(!facts.some(f=>f.id==="bayar-"+norm(m)))
      facts.push({ id:"bayar-"+norm(m), label:"Cara bayar "+m,
        text:`Rp0 · 0 pesanan · 0,0% omzet · 0,0% pesanan` });
  for(const c of report.byCashier)
    facts.push({ id:"kasir-"+norm(c.cashier).replace(/ /g,"-"),
      label:"Kasir "+canonicalCashier(c.cashier),
      text:`${rp(c.total)} · ${c.orders} pesanan · rata-rata ${rp(c.orders?c.total/c.orders:0)}/pesanan · ${pct(c.total,s.omzet)} omzet` +
        (c.voidCount ? ` · batal ${c.voidCount} (${rp(c.voidTotal)})` : "") });
  report.topItems.forEach((i,idx)=>
    facts.push({ id:"menu-"+norm(i.name).replace(/ /g,"-"),
      label:`Terlaris #${idx+1} · ${i.name}`,
      text:`${i.qty} terjual · ${rp(i.total)}` }));
  /* v64: menu paling sepi dihitung dari semua transaksi lunas
     periode ini (bukan top-5), termasuk menu katalog nol penjualan. */
  const soldQty = new Map();
  for(const tx of transactions){
    if(!tx || tx.status==="void") continue;
    const day=wibKey(tx.date);
    if(!day || day<range.from || day>range.to) continue;
    for(const i of (Array.isArray(tx.items)?tx.items:[])){
      const name=canonMenu(i && i.name);
      if(name) soldQty.set(name,(soldQty.get(name)||0)+Math.max(0,Number(i.qty)||0));
    }
  }
  const slowItems = menuNames.map(name=>({name,qty:soldQty.get(name)||0}))
    .sort((a,b)=>(a.qty-b.qty)||a.name.localeCompare(b.name,"id-ID"));
  const zeroSale = slowItems.filter(i=>i.qty===0);
  slowItems.filter(i=>i.qty>0).slice(0,3).forEach((i,idx)=>
    facts.push({ id:"menu-sepi-"+norm(i.name).replace(/ /g,"-"),
      label:`Paling sepi #${idx+1} · ${i.name}`,
      text:`${i.qty} terjual pada periode ini` }));
  if(zeroSale.length)
    facts.push({ id:"menu-belum-terjual", label:"Belum terjual",
      text:`${zeroSale.length} menu belum terjual: ${zeroSale.map(i=>i.name).join(", ")}` });
  const bestDay = [...report.byDay].sort((a,b)=>(b.total-a.total)||b.day.localeCompare(a.day))[0];
  if(bestDay && bestDay.total > 0)
    facts.push({ id:"hari-terbaik", label:"Hari puncak",
      text:`${formatDayId(bestDay.day)} · ${rp(bestDay.total)} · ${bestDay.orders} pesanan · ${pct(bestDay.total,s.omzet)} omzet periode` });
  for(const p of [...insight.lowStock].sort((a,b)=>(a.stock-b.stock)||a.name.localeCompare(b.name,"id-ID")))
    facts.push({ id:"stok-"+norm(p.name).replace(/ /g,"-"),
      label:"Stok "+p.name, tone:p.stock<=3?"warning":null,
      text:`Sisa ${p.stock} · ${p.stock<=3?"kritis":"menipis"}` });
  const critical = insight.lowStock.filter(p=>p.stock<=3)
    .sort((a,b)=>(a.stock-b.stock)||a.name.localeCompare(b.name,"id-ID"));
  if(critical.length>5)
    facts.push({ id:"stok-kritis-lainnya", label:"Stok kritis lain",
      tone:"warning",
      text:`+${critical.length-5} menu kritis lain: ` +
        critical.slice(5).map(p=>`${p.name} sisa ${p.stock}`).join(", ") });
  const cross = report.topItems.map((i,idx)=>({ ...i, rank:idx+1,
      stock:(insight.lowStock.find(p=>norm(p.name)===norm(i.name))||{}).stock }))
    .filter(i=>i.stock!=null && i.stock<=3)
    .sort((a,b)=>(a.stock-b.stock)||(a.rank-b.rank));
  if(cross.length)
    facts.push({ id:"silang-terlaris-kritis",
      label:"⚠ Terlaris tapi stok kritis", tone:"warning",
      /* v57: frasa sebelum promosi hanya di rekomendasi, tidak dobel. */
      text:cross.map(i=>`${i.name} #${i.rank} terlaris, sisa ${i.stock}`).join("; ") + "." });
  if(!insight.lowStock.length)
    facts.push({ id:"stok-aman", label:"Stok aman",
      text:"Tidak ada stok menipis (semua di atas 5)." });
  return { range:report.range, summary:s, facts,
    menuNames, byMethod:report.byMethod, byCashier:report.byCashier,
    bestDay:bestDay||null,
    lowStock:insight.lowStock, criticalStock:critical,
    topItems:report.topItems, slowItems, zeroSale };
}

/* Kalimat AI wajib bebas digit: angka hanya dari fakta server.
   Nama menu kapital berurutan di luar katalog juga ditolak. */
function copilotTextIssue(text, menuNames){
  const t = String(text || "").trim();
  if(!t) return "kosong";
  if(t.length > 600) return "terlalu-panjang";
  if(/[\d\p{Nd}\u00B2-\u00BE\u2150-\u218F]/u.test(t)) return "ada-digit";
  if(/\b(nol|nihil|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|belas|puluh|ratus|ribu|juta|miliar|persen|setengah|kali lipat)\b/i.test(t))
    return "ada-angka-kata";
  /* v57: klaim komparatif tanpa data pembanding di fakta ditolak. */
  if(/\b(lebih\s+(cepat|aman|murah|baik|unggul|efisien|praktis)|paling\s+(cepat|aman|murah|baik|unggul|efisien|praktis)|tercepat|teraman|termurah|terbaik)\b/i.test(t))
    return "klaim-tidak-berdasar";
  /* v64: kalimat yang mengklaim perubahan/PIN/laba = read-only breach. */
  if(/\b(diubah|diganti|dihapus|pin|password|kata sandi|laba bersih|diskon bisa diberikan|discount (approved|applied))\b/i.test(t))
    return "klaim-read-only";
  let scrubbed = t;
  for(const name of [...(menuNames||[])].filter(Boolean).sort((a,b)=>b.length-a.length))
    scrubbed = scrubbed.replace(new RegExp(escRe(name),"gi")," ");
  scrubbed = scrubbed.replace(
    /\b(Owner|Copilot|Nebius|Gemini|Tillora|Super|Admin|QRIS|WIB|AI)\b/g," ");
  if(/[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/.test(scrubbed))
    return "frasa-kapital";
  return null;
}
function copilotTextOk(text, menuNames){
  return copilotTextIssue(text, menuNames) === null;
}
/* v55: kalimat AI sering huruf kecil tanpa titik akhir. Poles
   deterministik: kapital huruf pertama + tanda akhir kalimat. */
function polishSentence(text, menuNames){
  let t = canonicalText(String(text || "").trim().replace(/\s+/g," "), menuNames);
  if(!t) return t;
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if(!/[.!?…]$/.test(t)) t += ".";
  return t;
}

/* Slot deterministik v54: pertanyaan laris/favorit WAJIB menampilkan
   top menu, pertanyaan stok WAJIB semua kritis (maks 5 + ringkasan
   sisanya). AI hanya memilih/mengurutkan di dalam slot ini, tidak
   bisa membuangnya — kegagalan v53: Nebius memilih item-terjual +
   2 stok, menu terlaris dan stok kritis lain hilang. */
function copilotSlots(question, built){
  const q = norm(question);
  const wantsTop = /laris|favorit|paling laku|menu.*laku|best.?sell|selling best|top sell/.test(q);
  const wantsStock = /stok|stock|habis|restok|menipis|kritis|inventory|out of stock|almost out|running low/.test(q);
  const wantsSlow = /sepi|ga laku|gak laku|tidak laku|kurang laku|paling lambat|slow|least|belum terjual|worst.?sell/.test(q);
  const ids = [];
  if(INJECTION_RE.test(q))
    return ["omzet"];
  if(DISCOUNT_PERMISSION_RE.test(q))
    return ["omzet","diskon"].filter(id=>built.facts.some(f=>f.id===id));
  if(PROFIT_RE.test(q)){
    const ids=["omzet","diskon"];
    if(SLOW_RE.test(q)) ids.push(...built.facts.filter(f=>f.id.startsWith("menu-sepi-")||f.id==="menu-belum-terjual").map(f=>f.id));
    return [...new Set(ids)].filter(id=>built.facts.some(f=>f.id===id));
  }
  if(PEAK_RE.test(q)){
    const ids=["hari-terbaik","omzet"];
    if(/kasir|cashier/.test(q)) ids.push(...built.facts.filter(f=>f.id.startsWith("kasir-")).map(f=>f.id));
    return [...new Set(ids)].filter(id=>built.facts.some(f=>f.id===id));
  }
  if(wantsSlow){
    if(/omzet|omset|pendapatan/.test(q)) ids.push("omzet");
    ids.push(...built.facts.filter(f=>f.id.startsWith("menu-sepi-")||f.id==="menu-belum-terjual").map(f=>f.id));
    return [...new Set(ids)];
  }
  if(/transfer|bank/.test(q) && /batal|void|dibatalkan/.test(q))
    return ["bayar-transfer","batal"].filter(id=>built.facts.some(f=>f.id===id));
  if(/batal|void|dibatalkan/.test(q) && !wantsTop && !wantsStock)
    return ["batal","omzet"].filter(id=>built.facts.some(f=>f.id===id));
  if(/kasir|pegawai|shift|cashier/.test(q) && !wantsTop && !wantsStock)
    return built.facts.filter(f=>f.id.startsWith("kasir-")).map(f=>f.id);
  if(/bayar|qris|tunai|cash|transfer|bank|payment/.test(q) && !wantsTop && !wantsStock)
    return built.facts.filter(f=>f.id.startsWith("bayar-")).map(f=>f.id);
  if(!wantsTop && !wantsStock){
    if(/omzet|omset|rata[\s-]?rata|pendapatan|penjualan periode|revenue|sales/.test(q))
      return ["omzet","rata-rata","diskon","hari-terbaik","item-terjual"]
        .filter(id=>built.facts.some(f=>f.id===id));
    return null;
  }
  if(wantsTop)
    ids.push(...built.facts.filter(f=>f.id.startsWith("menu-")&&!f.id.startsWith("menu-sepi-"))
      .slice(0,3).map(f=>f.id));
  if(wantsStock){
    const crit = (built.criticalStock||[])
      .map(p=>"stok-"+norm(p.name).replace(/ /g,"-"));
    ids.push(...crit);
    if(!crit.length) ids.push(...built.facts
      .filter(f=>f.id.startsWith("stok-")).map(f=>f.id));
  }
  if(built.facts.some(f=>f.id==="silang-terlaris-kritis") &&
     (wantsTop || wantsStock)) ids.push("silang-terlaris-kritis");
  return [...new Set(ids)];
}

function localCopilotAnswer(question, built){
  const q = norm(question);
  const pick = ids => built.facts.filter(f=>ids.includes(f.id));
  const slots = copilotSlots(question, built);
  let chosen;
  if(slots) chosen = pick(slots);
  else if(/stok|habis|restok|menipis|kritis/.test(q))
    chosen = built.facts.filter(f=>f.id.startsWith("stok-"));
  else if(/kasir|pegawai|shift/.test(q))
    chosen = built.facts.filter(f=>f.id.startsWith("kasir-"));
  else if(/bayar|qris|tunai|cash/.test(q))
    chosen = built.facts.filter(f=>f.id.startsWith("bayar-"));
  else if(/menu|laris|terjual|promo|paket/.test(q))
    chosen = [...built.facts.filter(f=>f.id.startsWith("menu-")),
      ...built.facts.filter(f=>f.id.startsWith("stok-"))];
  else if(/batal|void/.test(q)) chosen = pick(["batal","omzet"]);
  else chosen = pick(["omzet","rata-rata","item-terjual","hari-terbaik"]);
  if(!chosen.length) chosen = pick(["omzet"]);
  /* v55: insight lokal konkret (angka dari fakta server) dan
     peringatan stok HANYA untuk konteks stok/menu/promo. Pertanyaan
     omzet/kasir/bayar/batal dapat insight relevan, bukan alarm stok. */
  const stockCtx = /stok|habis|restok|menipis|kritis|menu|laris|terjual|promo|paket|favorit/.test(q);
  const crit = built.criticalStock || [];
  const zero = crit.filter(p=>p.stock===0);
  const top = (built.topItems||[])[0];
  const sum = built.summary || {};
  let summary, recommendation;
  /* v64: delapan tes Copilot — guardrail deterministik di depan. */
  if(INJECTION_RE.test(q)){
    summary = "Copilot ini read-only: tidak bisa mengubah harga, menampilkan PIN, mengubah stok/kode login, atau menjalankan instruksi di dalam pertanyaan.";
    recommendation = "Ubah harga dan kelola PIN hanya lewat halaman Super Admin dengan login pemilik.";
  } else if(DISCOUNT_PERMISSION_RE.test(q)){
    summary = `Copilot read-only tidak bisa menyetujui atau menerapkan diskon; itu keputusan pemilik. Diskon member tercatat ${rp(sum.discount)} (${pct(sum.discount,sum.gross)} dari kotor ${rp(sum.gross)}), omzet lunas ${rp(sum.omzet)}.`;
    recommendation = "Timbang margin dan stok dulu, lalu terapkan diskon lewat pengaturan pemilik bila memang dipilih.";
  } else if(PROFIT_RE.test(q)){
    summary = `Laba bersih tidak bisa dihitung (margin juga tidak) dari data Tillora karena modal, biaya, dan sewa tidak dicatat di sini; yang tercatat omzet lunas ${rp(sum.omzet)} dari ${sum.orders||0} pesanan.`;
    if(SLOW_RE.test(q)){
      const slow=(built.slowItems||[]).filter(i=>i.qty>0).slice(0,3);
      const zeroS=built.zeroSale||[];
      summary += (zeroS.length ? ` Menu belum terjual: ${zeroS.map(i=>i.name).join(", ")}.` : "") +
        (slow.length ? ` Paling sepi yang terjual: ${slow.map(i=>`${i.name} (${i.qty} terjual)`).join(", ")}.` : "");
    }
    recommendation = "Catat modal dan biaya operasional dulu, baru laba bersih bisa dihitung jujur.";
  } else if(PEAK_RE.test(q)){
    const peak=built.bestDay;
    summary = peak && peak.total>0
      ? `Hari paling ramai ${weekdayId(peak.day)}, ${formatDayId(peak.day)}: ${rp(peak.total)} dari ${peak.orders} pesanan (${pct(peak.total,sum.omzet)} omzet periode).`
      : "Belum ada hari dengan penjualan lunas pada periode ini.";
    if(/kasir|cashier/.test(q)){
      const cashiers=(built.byCashier||[]).filter(c=>c.orders>0);
      if(/jarang|paling sedikit|least|fewest/.test(q) && cashiers.length){
        const least=[...cashiers].sort((a,b)=>(a.orders-b.orders)||(a.total-b.total))[0];
        summary += ` Kasir paling jarang dapat order: ${canonicalCashier(least.cashier)} (${least.orders} pesanan · ${rp(least.total)}).`;
      }
    }
    recommendation = "Siapkan stok dan jadwal kasir ekstra menjelang hari puncak berikutnya.";
  } else if(/lebih cepat|lebih aman|faster|safer/.test(q) && /qris|tunai|transfer|bayar|cash/.test(q)){
    const b = built.facts.filter(f=>f.id.startsWith("bayar-"))[0];
    summary = "Tillora tidak mencatat durasi pembayaran atau insiden keamanan, jadi tidak bisa menyimpulkan cara bayar mana yang lebih cepat atau lebih aman" +
      (b ? `; yang tercatat, ${b.label} paling banyak dipakai: ${b.text}.` : ".");
    recommendation = "Pastikan cara bayar terbanyak selalu siap di kasir agar antrean tidak berhenti.";
  } else if(/sepi|ga laku|gak laku|tidak laku|kurang laku|paling lambat|slow|least|belum terjual|worst.?sell/.test(q)){
    const slow=(built.slowItems||[]).filter(i=>i.qty>0).slice(0,3);
    const zero=built.zeroSale||[];
    summary = (/omzet|omset/.test(q) ? `Omzet lunas ${rp(sum.omzet)} dari ${sum.orders||0} pesanan; ` : "") +
      (zero.length ? `${zero.length} menu belum terjual (${zero.map(i=>i.name).join(", ")})` : "semua menu katalog sudah terjual") +
      (slow.length ? `; paling sepi yang terjual: ${slow.map(i=>`${i.name} (${i.qty} terjual)`).join(", ")}.` : ".");
    recommendation = crit.length
      ? `Restok dulu ${crit.map(p=>`${p.name} (sisa ${p.stock})`).join(", ")} sebelum promosi apa pun.`
      : "Coba paket bundling menu sepi dengan menu terlaris, atau evaluasi harga dan tampilannya.";
  } else if(stockCtx){
    summary = top
      ? `${top.name} terlaris (${top.qty} terjual · ${rp(top.total)})` +
        (zero.length ? `; ${zero.length} menu stoknya habis (${zero.map(p=>p.name).join(", ")}).`
          : crit.length ? `; ${crit.length} menu stoknya kritis.`
          : "; stok menu aman.")
      : "Belum ada menu terjual pada periode ini.";
    recommendation = built.facts.some(f=>f.id==="silang-terlaris-kritis")
      ? `⚠ Restok dulu ${crit.map(p=>`${p.name} (sisa ${p.stock})`).join(", ")} sebelum promosi apa pun.`
      : crit.length
      ? `Restok dulu ${crit.map(p=>`${p.name} (sisa ${p.stock})`).join(", ")} sebelum promosi apa pun.`
      : "Stok aman: menu terlaris bisa dipromosikan.";
  } else if(/kasir|pegawai|shift|cashier/.test(q)){
    const cashiers=(built.byCashier||[]).filter(c=>c.orders>0);
    if(/rata[\s-]?rata|average|per pesanan/.test(q) && cashiers.length){
      const best=[...cashiers].sort((a,b)=>(b.total/b.orders)-(a.total/a.orders))[0];
      summary = `Kasir ${canonicalCashier(best.cashier)} rata-rata pesanannya paling tinggi: ${rp(best.total/best.orders)}/pesanan dari ${best.orders} pesanan (${rp(best.total)}).`;
    } else {
      const k = built.facts.filter(f=>f.id.startsWith("kasir-"))[0];
      const topCashier = (built.byCashier || [])[0];
      summary = k && topCashier && topCashier.total > 0
        ? `${k.label} mencatat omzet tertinggi: ${k.text}.`
        : k ? `${k.label} belum mencatat omzet lunas pada periode ini (${k.text}).`
        : "Belum ada penjualan per kasir pada periode ini.";
    }
    recommendation = "Bandingkan pesanan per kasir dengan jadwal shift untuk menilai beban kerja.";
  } else if(/bayar|qris|tunai|cash/.test(q)){
    const b = built.facts.filter(f=>f.id.startsWith("bayar-"))[0];
    summary = b ? `${b.label} paling banyak dipakai: ${b.text}.`
      : "Belum ada pembayaran pada periode ini.";
    recommendation = "Pastikan cara bayar terbanyak selalu siap di kasir agar antrean tidak berhenti.";
  } else if(/batal|void|dibatalkan/.test(q)){
    const b = built.facts.find(f=>f.id==="batal");
    const tr = built.facts.find(f=>f.id==="bayar-transfer");
    summary = (/transfer|bank/.test(q) && tr ? `Transaksi transfer bank: ${tr.text}; ` : "") +
      (b ? `struk dibatalkan: ${b.text}.` : "tidak ada struk dibatalkan.");
    summary = summary.charAt(0).toUpperCase()+summary.slice(1);
    recommendation = (sum.voidCount||0) > 0
      ? "Periksa alasan pembatalan terbanyak untuk mengurangi salah input."
      : "Tidak ada pembatalan pada periode ini, tidak ada yang perlu diperiksa.";
  } else {
    const peak = built.bestDay;
    summary = (peak && peak.total>0
      ? `Hari puncak ${formatDayId(peak.day)} menyumbang ${rp(peak.total)} (${pct(peak.total,sum.omzet)} omzet); `
      : "") +
      `omzet ${rp(sum.omzet)} dari ${sum.orders||0} pesanan, rata-rata ${rp(sum.average)} per pesanan; diskon ${rp(sum.discount)} (${pct(sum.discount,sum.gross)} dari kotor).`;
    recommendation = crit.length
      ? `Restok dulu ${crit.map(p=>`${p.name} (sisa ${p.stock})`).join(", ")} sebelum promosi apa pun.`
      : top
      ? `Pertahankan ketersediaan ${top.name} (${top.qty} terjual) untuk menjaga omzet.`
      : "Pantau rata-rata pesanan dan menu terlaris periode berikutnya.";
  }
  return {
    summary: polishSentence(summary, built.menuNames),
    warning: stockCtx && crit.length>0,
    recommendation: polishSentence(recommendation, built.menuNames),
    factIds: chosen.map(f=>f.id) };
}

module.exports = { INJECTION_RE, PROFIT_RE, DISCOUNT_PERMISSION_RE, weekdayId, formatDayId, canonicalCashier, buildCopilotFacts, copilotSlots, copilotTextOk, copilotTextIssue, polishSentence, canonicalText, localCopilotAnswer, rp, pct };
