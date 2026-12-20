"use strict";
/* AI Copilot — draft & insight saja. Bayar/simpan final = manusia. */
const $ai = s => document.querySelector(s);
function aiMetaText(d){
  const mode = d.mode === "nebius-live" ? "Nebius live"
    : d.mode === "static-fallback" ? "fallback lokal (static, parser browser — Nebius tidak terhubung)"
    : "fallback lokal";
  const tok = d.usage && d.usage.total_tokens ? ` · ${d.usage.total_tokens} token` : "";
  return `AI: ${mode} · ${d.model||""} · ${d.latencyMs??"—"}ms${tok}`;
}
/* Path relatif: jalan di root Vercel maupun subpath GitHub Pages (/tillora/). */
function apiUrl(path){ return path.replace(/^\//,""); }
function staticFallback(path, body){
  const P = window.TilloraLocalParser;
  if(!P) throw new Error("parser lokal tidak termuat");
  const started = performance.now();
  let d;
  if(path.endsWith("parse-transaction"))
    d = P.parseTransaction(body.text, { products: body.products||[], customers: body.customers||[] });
  else if(path.endsWith("parse-master")) d = P.parseMaster(body.text);
  else if(path.endsWith("insight")) d = P.localInsight(body);
  else throw new Error("endpoint tidak dikenal");
  return Object.assign(d, { mode:"static-fallback", model:"parser-lokal-browser",
    latencyMs: Math.max(1, Math.round(performance.now()-started)), needsApproval:true });
}
async function aiPost(path, body){
  try{
    const res = await fetch(apiUrl(path), { method:"POST", headers:{"content-type":"application/json"},
      body: JSON.stringify(body) });
    if(!res.ok) throw new Error("AI endpoint "+res.status);
    const d = await res.json();
    if(!d || typeof d !== "object" || !("mode" in d)) throw new Error("respons API tidak valid");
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
    if(!res.ok) throw new Error("health "+res.status);
    const h = await res.json();
    if(!h || h.app !== "tillora") throw new Error("health tidak valid");
    el.textContent = h.aiMode === "nebius-live" ? `✦ Nebius live · ${h.model}` : `✦ Fallback lokal · ${h.model}`;
    el.classList.toggle("live", h.aiMode === "nebius-live");
  }catch{ el.textContent = "✦ Fallback lokal (static) · parser browser — Nebius tidak terhubung"; el.classList.remove("live"); }
}
refreshAiMode();

const txForm = $ai("#ai-tx-form");
if(txForm) txForm.onsubmit = async e => {
  e.preventDefault();
  const text = $ai("#ai-tx-input").value.trim(); if(!text) return;
  const meta = $ai("#ai-tx-meta"), note = $ai("#ai-tx-note");
  meta.textContent = "AI membaca kalimat…";
  try{
    const d = await aiPost("/api/ai/parse-transaction",
      { text, products: TL.S.products, customers: TL.S.customers });
    meta.textContent = aiMetaText(d);
    note.textContent = d.note || "";
    if(!d.items || !d.items.length){ TL.toast("AI tidak menemukan item dikenal. Cek nama produk."); return; }
    if(d.customer){
      const cust = TL.S.customers.find(c=>c.id===d.customer.id) || d.customer;
      TL.S.draft.customer = cust; $ai("#cust-input").value = cust.name;
    }
    for(const it of d.items){
      const ex = TL.S.draft.items.find(i=>i.code===it.code && i.price===it.price);
      if(ex) ex.qty += it.qty; else TL.S.draft.items.push(it);
    }
    TL.autosave(); TL.renderTicket(d.items[0].code);
    TL.toast(`Draft AI masuk ticket (${d.items.length} item). Periksa, lalu Bayar F8.`);
    $ai("#pay-btn").focus();
  }catch(err){ meta.textContent = "AI gagal: "+err.message; }
};

const masterForm = $ai("#ai-master-form");
if(masterForm) masterForm.onsubmit = async e => {
  e.preventDefault();
  const text = $ai("#ai-master-input").value.trim(); if(!text) return;
  const meta = $ai("#ai-master-meta"); meta.textContent = "AI membaca…";
  try{
    const d = await aiPost("/api/ai/parse-master", { text });
    meta.textContent = aiMetaText(d) + " — periksa, lalu Simpan master.";
    $ai("#m-type").value = d.kind;
    $ai("#m-type").dispatchEvent(new Event("change"));
    $ai("#m-name").value = d.name || "";
    $ai("#m-code").value = d.code || "";
    $ai("#m-cat").value = d.type || "Umum";
    if(window.TL&&TL.renderCatSeg) TL.renderCatSeg();
    if(d.kind === "product") $ai("#m-price").value = d.price || "";
    $ai("#m-name").focus();
  }catch(err){ meta.textContent = "AI gagal: "+err.message; }
};

const insightBtn = $ai("#ai-insight-btn");
if(insightBtn) insightBtn.onclick = async () => {
  const meta = $ai("#ai-insight-meta"), list = $ai("#ai-insight-list");
  meta.textContent = "AI menghitung…";
  list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
  try{
    const d = await aiPost("/api/ai/insight",
      { transactions: TL.reportRows(), products: TL.S.products });
    meta.textContent = aiMetaText(d);
    list.innerHTML = (d.insights||[]).map(i =>
      `<article class="insight"><strong>${i.title}</strong><p>${i.body}</p></article>`).join("")
      || '<p class="hint">Belum ada insight.</p>';
  }catch(err){ meta.textContent = "AI gagal: "+err.message; list.innerHTML=""; }
};
