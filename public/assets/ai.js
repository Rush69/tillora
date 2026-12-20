"use strict";
/* AI Copilot — draft & insight saja. Bayar/simpan final = manusia. */
const $ai = s => document.querySelector(s);
function aiMetaText(d){
  const mode = d.mode === "nebius-live" ? "Nebius tersambung"
    : d.mode === "static-fallback" ? "mode hemat di browser, Nebius belum tersambung"
    : "mode hemat di browser";
  const tok = d.usage && d.usage.total_tokens ? ` · ${d.usage.total_tokens} token` : "";
  return `AI: ${mode}`;
}
/* Path relatif: jalan di root Vercel maupun subpath GitHub Pages (/tillora/). */
function apiUrl(path){ return path.replace(/^\//,""); }
function staticFallback(path, body){
  const P = window.TilloraLocalParser;
  if(!P) throw new Error("bantuan AI di browser belum siap");
  const started = performance.now();
  let d;
  if(path.endsWith("parse-transaction"))
    d = P.parseTransaction(body.text, { products: body.products||[], customers: body.customers||[] });
  else if(path.endsWith("parse-master")) d = P.parseMaster(body.text);
  else if(path.endsWith("insight")) d = P.localInsight(body);
  else throw new Error("layanan AI tidak ditemukan");
  return Object.assign(d, { mode:"static-fallback", model:"AI di browser",
    latencyMs: Math.max(1, Math.round(performance.now()-started)), needsApproval:true });
}
async function aiPost(path, body){
  try{
    const res = await fetch(apiUrl(path), { method:"POST", headers:{"content-type":"application/json"},
      body: JSON.stringify(body) });
    if(!res.ok) throw new Error("layanan AI lagi bermasalah");
    const d = await res.json();
    if(!d || typeof d !== "object" || !("mode" in d)) throw new Error("jawaban AI tidak bisa dibaca");
    return d;
  }catch(e){
    /* GitHub Pages/static: tidak ada /api — fallback parser browser, label jujur. */
    return staticFallback(path, body);
  }
}
async function refreshAiMode(){
  const el = $ai("#ai-mode"); if(!el) return;
  try{
    const res = await fetch(apiUrl("/api/health"));
    if(!res.ok) throw new Error("status AI tidak bisa dicek");
    const h = await res.json();
    if(!h || h.app !== "tillora") throw new Error("status AI tidak bisa dibaca");
    el.textContent = h.aiMode === "nebius-live" ? "✦ AI Nebius tersambung" : "✦ AI mode hemat";
    el.classList.toggle("live", h.aiMode === "nebius-live");
  }catch{ el.textContent = "✦ AI mode hemat · Nebius belum tersambung"; el.classList.remove("live"); }
}
refreshAiMode();

/* Input suara pesanan: Web Speech API bahasa Indonesia.
   Hasil ucapan masuk kolom AI; kasir cek dulu, lalu tekan Isi pesanan. */
const voiceBtn = $ai("#ai-voice-btn");
if(voiceBtn) voiceBtn.onclick = () => {
  const note = $ai("#ai-tx-note"), input = $ai("#ai-tx-input"), label = $ai("#ai-voice-label");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!Recognition){
    note.textContent = "Browser ini belum mendukung input suara. Ketik pesanan saja ya.";
    if(window.TL) TL.toast("Input suara belum didukung browser ini. Ketik saja ya.");
    input.focus(); return;
  }
  const rec = new Recognition();
  rec.lang = "id-ID"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  const reset = () => { voiceBtn.setAttribute("aria-pressed","false"); voiceBtn.classList.remove("listening"); label.textContent = "Suara"; };
  rec.onstart = () => {
    voiceBtn.setAttribute("aria-pressed","true"); voiceBtn.classList.add("listening");
    label.textContent = "Mendengarkan…";
    note.textContent = "Mendengarkan… bicara pesananmu, contoh: dua kopi susu, satu roti.";
  };
  rec.onresult = e => {
    let text = "";
    for(const r of e.results) text += r[0].transcript;
    input.value = text.trim();
    note.textContent = "Ucapan sudah masuk. Cek dulu, lalu tekan Isi pesanan.";
  };
  rec.onerror = e => {
    reset();
    note.textContent = e.error === "not-allowed" || e.error === "service-not-allowed"
      ? "Izin mikrofon ditolak. Izinkan mikrofon, atau ketik pesanan saja ya."
      : e.error === "no-speech"
      ? "Suara belum terdengar. Coba lagi lebih dekat, atau ketik saja ya."
      : "Input suara lagi bermasalah. Ketik pesanan saja ya.";
  };
  rec.onend = reset;
  try{ rec.start(); }catch{ reset(); note.textContent = "Input suara lagi bermasalah. Ketik pesanan saja ya."; }
};

const txForm = $ai("#ai-tx-form");
if(txForm) txForm.onsubmit = async e => {
  e.preventDefault();
  const text = $ai("#ai-tx-input").value.trim(); if(!text) return;
  const meta = $ai("#ai-tx-meta"), note = $ai("#ai-tx-note");
  meta.textContent = "AI lagi membaca pesanan…";
  try{
    const d = await aiPost("/api/ai/parse-transaction",
      { text, products: TL.S.products, customers: TL.S.customers });
    meta.textContent = aiMetaText(d);
    note.textContent = d.note || "";
    if(!d.items || !d.items.length){ TL.toast("AI belum menemukan menu itu. Cek lagi nama menunya ya."); return; }
    if(d.customer){
      const cust = TL.S.customers.find(c=>c.id===d.customer.id) || d.customer;
      TL.S.draft.customer = cust; $ai("#cust-input").value = cust.name;
    }
    for(const it of d.items){
      const ex = TL.S.draft.items.find(i=>i.code===it.code && i.price===it.price);
      if(ex) ex.qty += it.qty; else TL.S.draft.items.push(it);
    }
    TL.autosave(); TL.renderTicket(d.items[0].code);
    const short = TL.S.draft.items
      .map(i=>({i,p:TL.S.products.find(x=>x.code===i.code)}))
      .filter(({i,p})=>p && i.qty>(p.stock??0));
    if(short.length){
      const msg = short.map(({i,p})=>`Stok ${i.name} cuma ${p.stock??0}, pesanan ${i.qty}`).join("; ")
        + ". Kurangi dulu sebelum bayar ya.";
      note.textContent = msg;
      TL.toast(msg);
    } else {
      TL.toast(`Pesanan sudah diisi AI (${d.items.length} menu). Cek dulu, lalu tekan Bayar.`);
    }
    $ai("#pay-btn").focus();
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; }
};

const masterForm = $ai("#ai-master-form");
if(masterForm) masterForm.onsubmit = async e => {
  e.preventDefault();
  const text = $ai("#ai-master-input").value.trim(); if(!text) return;
  const meta = $ai("#ai-master-meta"); meta.textContent = "AI lagi membaca…";
  try{
    const d = await aiPost("/api/ai/parse-master", { text });
    meta.textContent = aiMetaText(d) + " — periksa, lalu Simpan data.";
    $ai("#m-type").value = d.kind;
    $ai("#m-type").dispatchEvent(new Event("change"));
    $ai("#m-name").value = d.name || "";
    $ai("#m-code").value = d.code || "";
    $ai("#m-cat").value = d.type || "Umum";
    if(window.TL&&TL.renderCatSeg) TL.renderCatSeg();
    if(d.kind === "product") $ai("#m-price").value = d.price || "";
    $ai("#m-name").focus();
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; }
};

const insightBtn = $ai("#ai-insight-btn");
if(insightBtn) insightBtn.onclick = async () => {
  const meta = $ai("#ai-insight-meta"), list = $ai("#ai-insight-list");
  meta.textContent = "AI lagi melihat penjualan…";
  list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
  try{
    const d = await aiPost("/api/ai/insight",
      { transactions: TL.reportRows(), products: TL.S.products });
    meta.textContent = aiMetaText(d);
    list.innerHTML = (d.insights||[]).map(i =>
      `<article class="insight"><strong>${i.title}</strong><p>${i.body}</p></article>`).join("")
      || '<p class="hint">Belum ada saran untuk waktu ini.</p>';
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; list.innerHTML='<p class="hint">Saran AI belum bisa dimuat. Coba lagi sebentar ya.</p>'; }
};
