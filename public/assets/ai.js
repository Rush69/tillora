"use strict";
/* AI Copilot — draft & insight saja. Bayar/simpan final = manusia. */
const $ai = s => document.querySelector(s);
function aiMetaText(d){
  /* Meta kecil = provider parse TERAKHIR saja, bukan provider utama:
     label "tersambung" terbaca seolah itu provider utama,
     padahal heading/badge health tetap Nebius dan Gemini hanya
     cadangan sesaat. Fallback lokal disebut lokal, jujur. */
  const base = d.mode === "nebius-live" ? "Parse terakhir: Nebius"
    : d.mode === "gemini-live" ? "Parse terakhir: Gemini (cadangan)"
    : currentAiProvider ? "Parse terakhir: lokal (AI "+currentAiProvider+" lagi tidak berhasil)"
    : "Parse terakhir: lokal \u00b7 AI server belum berhasil";
  return base + (Number.isFinite(d.latencyMs) && d.latencyMs>0 ? " \u00b7 "+Math.round(d.latencyMs)+" ms" : "");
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
const AI_FETCH_TIMEOUT_MS = 8000;
/* Timeout klien 8 dtk untuk parse/insight/transcribe: server lambat
   tidak menggantung kasir. Batal manual kasir tetap AbortError
   (tidak fallback diam-diam); timeout jadi TimeoutError lalu
   aiPost jatuh ke bantuan lokal berlabel jujur. */
async function aiFetch(url, options, externalSignal, timeoutMs=AI_FETCH_TIMEOUT_MS){
  const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
  if(!ctrl) return fetch(url, { ...options, signal: externalSignal });
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  if(externalSignal){
    if(externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener("abort", onAbort, { once:true });
  }
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  try{
    return await fetch(url, { ...options, signal: ctrl.signal });
  }catch(e){
    if(timedOut && !(externalSignal && externalSignal.aborted)){
      const err = new Error("AI server kelamaan menjawab (8 detik), pakai bantuan lokal dulu ya.");
      err.name = "TimeoutError"; throw err;
    }
    throw e;
  }finally{
    clearTimeout(timer);
    if(externalSignal) externalSignal.removeEventListener("abort", onAbort);
  }
}
async function aiPost(path, body, signal){
  try{
    const res = await aiFetch(apiUrl(path), { method:"POST", cache:"no-store",
      credentials:"same-origin", headers:{"content-type":"application/json"},
      body: JSON.stringify(body) }, signal);
    if(!res.ok) throw new Error("layanan AI lagi bermasalah");
    const d = await res.json();
    if(!d || typeof d !== "object" || !("mode" in d)) throw new Error("jawaban AI tidak bisa dibaca");
    return d;
  }catch(e){
    /* Kasir menekan Batalkan: bukan kegagalan, jangan diam-diam
       mengisi pesanan dari bantuan di browser. */
    if(e && e.name === "AbortError") throw e;
    /* GitHub Pages/static: tidak ada /api — fallback parser browser, label jujur. */
    return staticFallback(path, body);
  }
}
let currentAiProvider=null;
let aiProviderKnown=false; /* belum health = netral mengecek, bukan lokal */
/* Provider transkrip suara TERPISAH dari provider parse/health:
   Nebius tidak punya rute audio, transkrip bisa Gemini — itu tidak
   boleh membalik heading/badge provider utama. */
let lastVoiceProvider=null;
const AI_WORD_ALIAS={kroisan:"croissant",kroasan:"croissant",croisan:"croissant",kroissant:"croissant",croisant:"croissant",croissants:"croissant"};
function aiNormWords(x){return String(x||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(Boolean).map(w=>AI_WORD_ALIAS[w]||w);}
function unknownOutsideCart(unknown, items){
  const qty=new Set(["satu","dua","tiga","empat","lima","enam","tujuh","delapan","sembilan","sepuluh","se","x","pcs","buah","gelas","porsi"]);
  return (unknown||[]).filter(u=>{
    const core=aiNormWords(u).filter(w=>!qty.has(w)&&!/^\d+$/.test(w));
    if(!core.length) return false;
    return !(items||[]).some(i=>{
      const name=aiNormWords(i.name);
      return core.some(w=>w.length>2&&name.includes(w));
    });
  });
}
function aiTxNoteText(provider=currentAiProvider){
  return "Ketik atau tekan Suara lalu bicara. "+(provider?"AI "+provider:"Bantuan lokal")+" cuma bantu isi, cek dulu sebelum tekan Bayar.";
}
window.TilloraAiTxNoteText=()=>aiTxNoteText();
function setAiHeadings(provider){
  aiProviderKnown=true;
  currentAiProvider=provider||null;
  const tx=$ai("#ai-tx-title"),master=$ai("#ai-master-title"),insight=$ai("#ai-insight-title"),mode=$ai("#ai-insight-mode"),note=$ai("#ai-tx-note");
  /* Note bawaan mengikuti provider nyata (Gemini live jangan disebut
     Bantuan lokal). Peringatan stok/transkrip yang sedang tampil tidak
     ditimpa: hanya teks bawaan/netral yang diganti. */
  if(note&&!note.dataset.capCodes&&[
    "Ketik atau tekan Suara lalu bicara. Cek dulu sebelum tekan Bayar.",
    aiTxNoteText(null),aiTxNoteText("Gemini"),aiTxNoteText("Nebius")
  ].includes(note.textContent))note.textContent=aiTxNoteText();
  if(tx)tx.textContent=provider?"✦ Tulis atau ucapkan pesanan, dibantu AI "+provider:"✦ Tulis atau ucapkan pesanan, dibantu lokal";
  if(master)master.textContent=provider?"✦ Tulis saja, dibantu AI "+provider:"✦ Tulis saja, dibantu lokal";
  if(insight)insight.textContent="Ringkasan otomatis";
  if(mode){mode.textContent=provider?"AI "+provider:"Bantuan lokal";mode.classList.toggle("live",!!provider);}
}
async function refreshAiMode(attempt=0){
  const el = $ai("#ai-mode"); if(!el) return;
  try{
    const res = await fetch(apiUrl("/api/health"), { cache:"no-store", credentials:"same-origin" });
    if(!res.ok) throw new Error("status AI tidak bisa dicek");
    const h = await res.json();
    if(!h || h.app !== "tillora") throw new Error("status AI tidak bisa dibaca");
    const provider = h.aiMode === "nebius-live" ? "Nebius"
      : h.aiMode === "gemini-live" ? "Gemini" : null;
    /* PIN+DB siap tapi AI belum: ini bantuan lokal untuk AI saja,
       data bersama tetap tersambung — jangan label "Mode lokal" yang
       terbaca seolah seluruh app lokal. */
    el.textContent = provider ? "✦ AI "+provider+" tersambung"
      : (h.pinConfigured && h.dbConfigured)
        ? "✦ Bantuan lokal · data bersama di server"
        : "✦ Bantuan lokal · AI belum tersambung";
    el.classList.toggle("live", !!provider); setAiHeadings(provider);
  }catch{
    /* Satu cek health gagal (cache/jaringan) bukan bukti mode lokal:
       tampilkan lagi dicek + retry, jangan vonis lokal. */
    el.textContent = currentAiProvider
      ? "✦ AI "+currentAiProvider+" tersambung · status lagi dicek ulang…"
      : "✦ Status AI lagi dicek ulang…";
    el.classList.toggle("live", !!currentAiProvider);
    /* Heading tidak diturunkan ke lokal hanya karena satu cek health
       gagal; provider terakhir yang terbukti tetap ditampilkan. */
    if(attempt < 3) setTimeout(() => refreshAiMode(attempt + 1), [600,1500,4000][attempt]);
  }
}
refreshAiMode();

/* Input suara pesanan v42: UTAMA Web Speech API perangkat (id-ID,
   interim tampil live di kolom AI). Gagal/tidak didukung/no-speech
   sekali -> cadangan MediaRecorder -> /api/ai/transcribe (Gemini;
   Nebius tidak punya rute audio). Parse tetap Nebius.
   Hasil transkrip hanya teks editable; kasir cek, lalu Isi pesanan.
   Tidak pernah auto-submit/bayar. */
const voiceBtn = $ai("#ai-voice-btn");
let voiceState = "idle"; /* idle | listening | recording | sending */
let voiceSession = null, voiceFallbackTried = false;
const VoiceCore = window.TilloraVoiceCore || null;
let mediaRecorder = null, mediaStream = null, voiceChunks = [];
let voiceStartedAt = 0, voiceTick = null, voiceAutoStop = null;
const VOICE_MAX_MS = 20000;
function voiceUi(state, noteText){
  const note = $ai("#ai-tx-note"), label = $ai("#ai-voice-label");
  voiceState = state;
  voiceBtn.classList.toggle("listening", state === "recording" || state === "listening");
  voiceBtn.classList.toggle("sending", state === "sending");
  voiceBtn.disabled = state === "sending";
  voiceBtn.setAttribute("aria-pressed", (state === "recording" || state === "listening") ? "true" : "false");
  if(state === "listening"){
    label.textContent = "● Berhenti 0:00";
    voiceBtn.setAttribute("aria-label","Berhenti mendengarkan");
  } else if(state === "recording"){
    label.textContent = "● Berhenti 0:00";
    voiceBtn.setAttribute("aria-label","Berhenti merekam");
  } else if(state === "sending"){
    label.textContent = "Mengirim…";
    voiceBtn.setAttribute("aria-label","Mengirim rekaman untuk ditranskrip");
  } else {
    label.textContent = "Suara";
    voiceBtn.setAttribute("aria-label","Isi pesanan pakai suara");
  }
  if(noteText) note.textContent = noteText;
}
function voiceCleanup(){
  clearInterval(voiceTick); voiceTick = null;
  clearTimeout(voiceAutoStop); voiceAutoStop = null;
  if(mediaStream){ mediaStream.getTracks().forEach(t=>{ try{ t.stop(); }catch{} }); mediaStream = null; }
  mediaRecorder = null; voiceChunks = [];
}
function blobToBase64(blob){
  return blob.arrayBuffer().then(buf=>{
    const bytes = new Uint8Array(buf); let bin = "";
    for(let i=0;i<bytes.length;i+=0x8000)
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i+0x8000));
    return btoa(bin);
  });
}
async function voiceSend(blob, mimeType){
  const input = $ai("#ai-tx-input");
  voiceUi("sending", "Rekaman selesai, lagi ditranskrip server…");
  try{
    const audioBase64 = await blobToBase64(blob);
    const res = await aiFetch(apiUrl("/api/ai/transcribe"), { method:"POST", cache:"no-store",
      credentials:"same-origin", headers:{"content-type":"application/json"},
      body: JSON.stringify({ audioBase64, mimeType }) });
    const d = res.ok ? await res.json().catch(()=>null) : null;
    if(d && d.ok && d.text){
      input.value = d.text;
      lastVoiceProvider = d.provider || (d.mode==="gemini-live"?"Gemini":d.mode==="nebius-live"?"Nebius":null);
      /* Label jujur terpisah; heading/badge tetap provider health. */
      voiceUi("idle", VoiceCore ? VoiceCore.transcriptLabel(lastVoiceProvider, currentAiProvider)
        : "Transkrip suara: "+(lastVoiceProvider||"server")+". Cek dulu, lalu tekan Isi pesanan.");
      input.focus();
    } else {
      voiceUi("idle", (d && d.note) ||
        "Transkrip suara belum bisa dipakai di sini. Ketik pesanan saja ya.");
      input.focus();
    }
  }catch{
    voiceUi("idle", "Rekaman gagal dikirim. Cek internet, atau ketik pesanan saja ya.");
    input.focus();
  }
}
async function voiceStartServer(){
  const input = $ai("#ai-tx-input");
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder){
    voiceUi("idle", "Browser ini belum mendukung rekam suara. Ketik pesanan saja ya.");
    if(window.TL) TL.toast("Rekam suara belum didukung browser ini. Ketik saja ya.");
    input.focus(); return;
  }
  /* Cek dulu: tanpa key AI di server, jangan suruh kasir rekam sia-sia. */
  try{
    const res = await fetch(apiUrl("/api/health"), { cache:"no-store", credentials:"same-origin" });
    const h = res.ok ? await res.json().catch(()=>null) : null;
    if(!h || h.app !== "tillora" || !h.voiceConfigured){
      voiceUi("idle", "Transkrip suara belum aktif: key AI (Nebius/Gemini) belum terpasang di server. Ketik pesanan saja ya.");
      input.focus(); return;
    }
  }catch{
    voiceUi("idle", "Transkrip suara belum bisa dicek di sini. Ketik pesanan saja ya.");
    input.focus(); return;
  }
  let stream;
  try{
    stream = await navigator.mediaDevices.getUserMedia({ audio:true });
  }catch(err){
    const denied = err && (err.name === "NotAllowedError" || err.name === "SecurityError");
    voiceUi("idle", denied
      ? "Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini, atau ketik pesanan saja ya."
      : "Mikrofon tidak terdeteksi. Cek mikrofon HP, atau ketik pesanan saja ya.");
    input.focus(); return;
  }
  const mimeType = ["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus",""]
    .find(t=>!t || MediaRecorder.isTypeSupported(t));
  mediaStream = stream; voiceChunks = [];
  try{
    mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  }catch{
    voiceCleanup();
    voiceUi("idle", "Rekam suara belum bisa dimulai di browser ini. Ketik pesanan saja ya.");
    input.focus(); return;
  }
  mediaRecorder.ondataavailable = e => { if(e.data && e.data.size) voiceChunks.push(e.data); };
  mediaRecorder.onerror = () => {
    voiceCleanup();
    voiceUi("idle", "Rekaman bermasalah. Coba lagi, atau ketik pesanan saja ya.");
  };
  mediaRecorder.onstop = () => {
    const type = (mediaRecorder && mediaRecorder.mimeType) || mimeType || "audio/webm";
    const blob = new Blob(voiceChunks, { type });
    voiceCleanup();
    if(!blob.size){
      voiceUi("idle", "Rekaman kosong, suara belum masuk. Coba lagi lebih dekat, atau ketik saja ya.");
      input.focus(); return;
    }
    voiceSend(blob, type.split(";")[0]);
  };
  voiceStartedAt = Date.now();
  voiceUi("recording", "● Merekam… bicara pesananmu, contoh: dua kopi susu, satu croissant. Ketuk Berhenti kalau selesai.");
  voiceTick = setInterval(()=>{
    const sec = Math.floor((Date.now()-voiceStartedAt)/1000);
    const label = $ai("#ai-voice-label");
    if(label && voiceState === "recording")
      label.textContent = `● Berhenti 0:${String(sec).padStart(2,"0")}`;
  }, 250);
  voiceAutoStop = setTimeout(()=>{
    if(voiceState === "recording" && mediaRecorder && mediaRecorder.state !== "inactive"){
      $ai("#ai-tx-note").textContent = "Batas rekam 20 detik, rekaman dikirim…";
      try{ mediaRecorder.stop(); }catch{}
    }
  }, VOICE_MAX_MS);
  try{ mediaRecorder.start(250); }catch{
    voiceCleanup();
    voiceUi("idle", "Rekam suara belum bisa dimulai. Ketik pesanan saja ya.");
  }
}
function voiceStartBrowser(Recognition){
  const input = $ai("#ai-tx-input");
  voiceSession = VoiceCore.createSession({
    Recognition, timeoutMs: VOICE_MAX_MS,
    onInterim: text => { input.value = text; },
    onFinal: text => {
      voiceSession = null;
      input.value = text;
      lastVoiceProvider = "perangkat ini";
      voiceUi("idle", VoiceCore.transcriptLabel(lastVoiceProvider, currentAiProvider));
      input.focus();
    },
    onError: info => {
      voiceSession = null;
      if(info.kind === "denied"){
        voiceUi("idle", "Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini, atau ketik pesanan saja ya.");
        input.focus(); return;
      }
      if(info.kind === "aborted"){ voiceUi("idle"); input.focus(); return; }
      /* Gagal sekali di perangkat -> cadangan rekam server (Gemini). */
      if(info.fallback && !voiceFallbackTried){
        voiceFallbackTried = true;
        voiceUi("idle", "Transkrip perangkat belum berhasil, coba rekam untuk server cadangan…");
        voiceStartServer(); return;
      }
      voiceUi("idle", "Suara belum tertangkap. Coba lagi lebih dekat, atau ketik pesanan saja ya.");
      input.focus();
    }
  });
  voiceStartedAt = Date.now();
  voiceUi("listening", "● Mendengarkan di perangkat ini… bicara pesananmu, contoh: dua kopi susu, satu croissant. Ketuk Berhenti kalau selesai.");
  voiceTick = setInterval(()=>{
    const sec = Math.floor((Date.now()-voiceStartedAt)/1000);
    const label = $ai("#ai-voice-label");
    if(label && voiceState === "listening")
      label.textContent = `● Berhenti 0:${String(sec).padStart(2,"0")}`;
  }, 250);
  const origCleanup = () => { clearInterval(voiceTick); voiceTick = null; };
  const started = voiceSession.start();
  if(!started){ origCleanup(); }
  /* Tick dibersihkan saat sesi selesai lewat voiceUi idle di callback:
     interval memeriksa state, jadi berhenti sendiri di idle. */
  const watcher = setInterval(()=>{
    if(voiceState !== "listening"){ clearInterval(voiceTick); voiceTick = null; clearInterval(watcher); }
  }, 300);
}
function voiceStart(){
  voiceFallbackTried = false;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const engine = VoiceCore ? VoiceCore.pickEngine({
    hasSpeech: !!Recognition,
    hasRecorder: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder)
  }) : (Recognition ? "browser" : "server");
  if(engine === "browser" && VoiceCore) return voiceStartBrowser(Recognition);
  if(engine === "server") return voiceStartServer();
  voiceUi("idle", "Browser ini belum mendukung suara. Ketik pesanan saja ya.");
  $ai("#ai-tx-input").focus();
}
if(voiceBtn) voiceBtn.onclick = () => {
  if(voiceState === "sending") return;
  if(voiceState === "listening"){
    if(voiceSession) voiceSession.stop();
    return;
  }
  if(voiceState === "recording"){
    if(mediaRecorder && mediaRecorder.state !== "inactive"){
      try{ mediaRecorder.stop(); }catch{ voiceCleanup(); voiceUi("idle"); }
    } else { voiceCleanup(); voiceUi("idle"); }
    return;
  }
  voiceStart();
};

const aiTxInput=$ai("#ai-tx-input");
/* Kolom AI selalu mulai kosong: teks lama tidak di-restore saat buka
   Pesanan, hanya contoh placeholder. Kunci lama dibersihkan sekali. */
try{ localStorage.removeItem("tillora-ai-tx-text"); }catch{}
if(aiTxInput) aiTxInput.value="";
if(aiTxInput)aiTxInput.addEventListener("keydown",e=>{
  /* Textarea 2 baris: Enter tetap Isi pesanan, Shift+Enter baris baru. */
  if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();txForm&&txForm.requestSubmit?txForm.requestSubmit():txForm&&txForm.dispatchEvent(new Event("submit",{cancelable:true}));}
});
if(aiTxInput)aiTxInput.addEventListener("input",()=>{
  const note=$ai("#ai-tx-note");
  if(note&&note.dataset.capCodes){delete note.dataset.capCodes;
    note.classList.remove("stock-warning","stock-danger");
    note.textContent=aiTxNoteText();}
});
/* Kata ambigu ("roti"): tampilkan pilihan menu, belum masuk draft
   sampai kasir memilih sendiri — AI tidak menebak acak. */
function escAiHtml(x){ return String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function clearAmbiguity(){ const box=$ai("#ai-ambiguity"); if(box){ box.hidden=true; box.innerHTML=""; } }
function renderAmbiguity(ambiguities){
  const box=$ai("#ai-ambiguity"); if(!box) return;
  const list=(ambiguities||[]).filter(a=>a && a.options && a.options.length);
  if(!list.length){ clearAmbiguity(); return; }
  box.hidden=false;
  box.innerHTML=list.map((a,ai)=>`<p class="ai-amb-q">${escAiHtml(a.question||"Menu yang mana? Pilih dulu ya.")}</p>
    <div class="ai-amb-opts">${a.options.map(o=>`<button type="button" class="btn ai-amb-btn" data-amb="${ai}" data-code="${escAiHtml(o.code)}">${escAiHtml(o.name)}${o.price?` · Rp${Number(o.price).toLocaleString("id-ID")}`:""}</button>`).join("")}</div>`).join("");
  box.querySelectorAll(".ai-amb-btn").forEach(btn=>btn.onclick=()=>{
    const a=list[Number(btn.dataset.amb)];
    const prod=TL.S.products.find(x=>x.code===btn.dataset.code);
    if(!a||!prod) return;
    const stock=prod.stock ?? 0;
    const ex=TL.S.draft.items.find(i=>i.code===prod.code && i.price===prod.price);
    const wanted=(ex?ex.qty:0)+(a.qty||1);
    const finalQty=Math.min(wanted,stock);
    if(finalQty<=0){ TL.toast(`Stok ${prod.name} habis, pilih menu lain ya.`); return; }
    if(ex) ex.qty=finalQty;
    else TL.S.draft.items.push({ code:prod.code, name:prod.name, qty:finalQty,
      price:prod.price, masterPrice:prod.price, edited:false, source:"ai-draft" });
    TL.autosave(); TL.renderTicket(prod.code);
    if(wanted>stock) TL.toast(`Qty ${prod.name} disesuaikan stok, dibatasi stok maks ${stock}.`,null,"toast-warn");
    const rest=list.filter(x=>x!==a);
    if(rest.length) renderAmbiguity(rest); else clearAmbiguity();
    const note=$ai("#ai-tx-note");
    if(note) note.textContent=rest.length ? rest.map(x=>x.question).join(" ")
      : `${prod.name} masuk pesanan. Cek dulu, lalu tekan Bayar.`;
    TL.toast(`${prod.name} masuk pesanan. Cek dulu, lalu tekan Bayar.`);
    if(!rest.length) $ai("#pay-btn").focus();
  });
}

/* v44 local-first: kalimat yang bantuan lokal yakin penuh (semua item
   ketemu, tidak ambigu/asing/habis/cap, pelanggan ketemu atau tidak
   disebut) diisi INSTAN <300ms; Provider AI aktual tetap dipanggil di latar untuk
   verifikasi. Provider beda pendapat = saran cek, keranjang TIDAK diubah
   diam-diam sesudah kasir meninjau. Ragu = Nebius-first seperti biasa. */
function localConfident(text){
  const P=window.TilloraLocalParser; if(!P) return null;
  let d; try{ d=P.parseTransaction(text,{products:TL.S.products,customers:TL.S.customers}); }catch{ return null; }
  if(!d.items||!d.items.length) return null;
  if((d.unknown||[]).length||(d.ambiguities||[]).length||
     (d.outOfStock||[]).length||(d.capped||[]).length) return null;
  if(d.customerName&&!d.customer) return null;
  for(const i of d.items){
    const prod=TL.S.products.find(x=>x.code===i.code);
    if(!prod||i.qty>(prod.stock??0)) return null;
  }
  return d;
}
function providerLabelFromMode(d){
  return d && d.mode === "nebius-live" ? "Nebius"
    : d && d.mode === "gemini-live" ? "Gemini" : null;
}
function verifyInBackground(text, local, meta, note){
  const snapshot=JSON.stringify(TL.S.draft.items.map(i=>[i.code,i.qty]));
  aiPost("/api/ai/parse-transaction",
    { text, products: TL.S.products.map(p=>({code:p.code,name:p.name,price:p.price,stock:p.stock,type:p.type})),
      customers: TL.S.customers.map(c=>({id:c.id,name:c.name,type:c.type})) })
  .then(d=>{
    refreshAiMode();
    const same=JSON.stringify((d.items||[]).map(i=>[i.code,i.qty]).sort())===
               JSON.stringify(local.items.map(i=>[i.code,i.qty]).sort()) &&
               ((d.customer&&d.customer.id)||null)===((local.customer&&local.customer.id)||null);
    meta.textContent=aiMetaText(d)+" · terisi instan lokal"+
      (lastVoiceProvider?" · Transkrip suara: "+lastVoiceProvider:"");
    if(!same && JSON.stringify(TL.S.draft.items.map(i=>[i.code,i.qty]))===snapshot){
      const saran=(d.items||[]).map(i=>i.name+" x"+i.qty).join(", ")||"pesanan kosong";
      note.textContent="AI "+(providerLabelFromMode(d)||currentAiProvider||"server")+" menyarankan cek: menurut AI "+saran+
        ". Keranjang tidak diubah, cek dulu sebelum bayar ya.";
      note.classList.add("stock-warning");
    }
  }).catch(()=>{ /* verifikasi gagal: isian lokal tetap, label jujur */
    meta.textContent="Parse terakhir: lokal instan · AI "+(currentAiProvider||"server")+" belum berhasil verifikasi";
  });
}

const txForm = $ai("#ai-tx-form");
let aiTxBusy = false; /* handler sekali jalan: ketuk dobel tidak mengisi 2x */
if(txForm) txForm.onsubmit = async e => {
  e.preventDefault();
  if(aiTxBusy) return;
  const text = $ai("#ai-tx-input").value.trim(); if(!text) return;
  aiTxBusy = true;
  const submitBtn = txForm.querySelector('button[type="submit"]');
  if(submitBtn) submitBtn.disabled = true;
  const meta = $ai("#ai-tx-meta"), note = $ai("#ai-tx-note");
  /* Kasir lihat progres + bisa batal: parse lambat tidak lagi terasa
     nyangkut tanpa kabar (video Rico ~17 dtk diam). */
  const parseStarted = Date.now();
  const parseCtrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
  const cancelBtn = $ai("#ai-tx-cancel");
  const tickParse = () => { meta.textContent =
    "Lagi membaca pesanan… " + Math.floor((Date.now()-parseStarted)/1000) + " dtk"; };
  tickParse();
  const parseTick = setInterval(tickParse, 250);
  if(cancelBtn){
    cancelBtn.hidden = false;
    cancelBtn.onclick = () => { if(parseCtrl) parseCtrl.abort(); };
  }
  clearAmbiguity();
  /* Local-first instan bila yakin penuh; provider aktual verifikasi di latar. */
  const localFirst=localConfident(text);
  if(localFirst){
    try{
      if(localFirst.customer){
        const cust=TL.S.customers.find(c=>c.id===localFirst.customer.id)||localFirst.customer;
        TL.S.draft.customer=cust; $ai("#cust-input").value=cust.name;
      }
      TL.S.draft.items=localFirst.items.map(i=>({...i}));
      delete note.dataset.capCodes;
      note.classList.remove("stock-warning","stock-danger");
      note.textContent=localFirst.note||"Cek dulu, lalu tekan Bayar.";
      meta.textContent="Terisi instan lokal · AI "+(currentAiProvider||"server")+" lagi verifikasi…"+
        (lastVoiceProvider?" · Transkrip suara: "+lastVoiceProvider:"");
      TL.autosave(); TL.renderTicket(localFirst.items[0].code);
      TL.toast(localFirst.customer
        ?`Pesanan diisi untuk ${localFirst.customer.name}${localFirst.customer.type==="Member"?" (member, diskon 5%)":""}. Cek dulu, lalu tekan Bayar.`
        :`Pesanan sudah diisi (${localFirst.items.reduce((a,i)=>a+i.qty,0)} item). Cek dulu, lalu tekan Bayar.`);
      $ai("#pay-btn").focus();
      verifyInBackground(text,localFirst,meta,note);
    }finally{
      clearInterval(parseTick);
      if(cancelBtn){ cancelBtn.hidden=true; cancelBtn.onclick=null; }
      aiTxBusy=false; if(submitBtn) submitBtn.disabled=false;
    }
    return;
  }
  try{
    const d = await aiPost("/api/ai/parse-transaction",
      { text, products: TL.S.products.map(p=>({code:p.code,name:p.name,price:p.price,stock:p.stock,type:p.type})), customers: TL.S.customers.map(c=>({id:c.id,name:c.name,type:c.type})) },
      parseCtrl ? parseCtrl.signal : undefined);
    meta.textContent = aiMetaText(d) +
      (lastVoiceProvider ? " \u00b7 Transkrip suara: "+lastVoiceProvider : "");
    /* Heading/badge mengikuti health (Nebius bila terkonfigurasi),
       bukan provider parse/transkrip sesaat. */
    refreshAiMode();
    note.textContent = d.note || "";
    /* Pelanggan dipertahankan: hanya diganti bila AI menemukan pelanggan
       yang ada di Data. Nama tak dikenal / tidak disebut tidak menghapus
       pelanggan yang sudah dipilih kasir (Maya jangan jadi umum). */
    const prevCustomer = TL.S.draft.customer || null;
    if(d.customer){
      const cust = TL.S.customers.find(c=>c.id===d.customer.id) || d.customer;
      TL.S.draft.customer = cust; $ai("#cust-input").value = cust.name;
    } else if(prevCustomer){
      $ai("#cust-input").value = prevCustomer.name;
    } else if(d.customerName){
      /* Nama disebut tapi tidak ada di Data: jangan dibuang diam-diam.
         Tampilkan di kolom pelanggan supaya kasir bisa + Tambah. */
      $ai("#cust-input").value = d.customerName;
    }
    const effCustomer = TL.S.draft.customer || null;
    if((!d.items || !d.items.length) && !(d.ambiguities && d.ambiguities.length)){
      /* Keranjang kosong: jangan suruh Bayar. Bedakan stok habis vs
         menu belum ada di Data; teks + pelanggan tetap dipertahankan. */
      TL.S.draft.items = [];
      TL.autosave(); TL.renderTicket();
      note.classList.remove("stock-danger"); note.classList.add("stock-warning");
      /* Toast ringkas satu kalimat: gabung habis + tak dikenal,
         menu asing dikutip supaya jelas mana kata pelanggan. */
      const habis=(d.outOfStock||[]).map(s=>String(s).replace(/^Stok /,"").replace(/ habis, tidak masuk pesanan$/,"")+" habis");
      const asing=(d.unknown||[]).map(s=>`\u201C${s}\u201D belum dikenali`);
      const ringkas=[...habis,...asing].join(" & ");
      TL.toast(ringkas ? ringkas+"." : "Menu itu belum ditemukan. Cek lagi nama menunya ya.",null,"toast-warn");
      $ai("#ai-tx-input").focus(); return; }
    /* Draft AI MENGGANTI isi pesanan, bukan menambah: tekan Isi pesanan
       lagi dengan teks sama hasilnya sama, tidak dobel 2x. Item dobel
       dari AI sendiri digabung satu baris. */
    const cappedMsgs = [];
    const newItems = [];
    /* Entri dobel kode sama dari AI = item yang sama disebut dua kali,
       bukan permintaan dua kali lipat: ambil qty terbesar, jangan
       dijumlah lalu toast palsu "disesuaikan stok" (minta 1, stok 1). */
    const dedupedItems = [];
    for(const it of d.items){
      const dup = dedupedItems.find(i=>i.code===it.code && i.price===it.price);
      if(dup) dup.qty = Math.max(dup.qty, it.qty);
      else dedupedItems.push({...it});
    }
    for(const it of dedupedItems){
      const prod = TL.S.products.find(x=>x.code===it.code);
      const stock = prod ? (prod.stock ?? 0) : null;
      const ex = newItems.find(i=>i.code===it.code && i.price===it.price);
      const wanted = (ex ? ex.qty : 0) + it.qty;
      const finalQty = stock==null ? wanted : Math.min(wanted, stock);
      if(stock===0 && !cappedMsgs.some(m=>m.includes(it.name)))
        cappedMsgs.push(`Stok ${it.name} habis, tidak masuk pesanan`);
      else if(stock!=null && wanted>stock && !cappedMsgs.some(m=>m.includes(it.name)))
        cappedMsgs.push(`Qty ${it.name} disesuaikan stok, dibatasi stok maks ${stock}`);
      if(finalQty<=0) continue;
      if(ex) ex.qty = finalQty; else newItems.push({...it, qty:finalQty});
    }
    TL.S.draft.items = newItems;
    TL.autosave(); TL.renderTicket(d.items.length ? d.items[0].code : undefined);
    renderAmbiguity(d.ambiguities);
    const short = TL.S.draft.items
      .map(i=>({i,p:TL.S.products.find(x=>x.code===i.code)}))
      .filter(({i,p})=>p && i.qty>(p.stock??0));
    if(short.length){
      const msg = short.map(({i,p})=>`Stok ${i.name} cuma ${p.stock??0}, pesanan ${i.qty}`).join("; ")
        + ". Kurangi dulu sebelum bayar ya.";
      note.dataset.capCodes=JSON.stringify(short.map(({i})=>i.code));
      note.classList.remove("stock-warning"); note.classList.add("stock-danger");
      note.textContent = msg;
      TL.toast(msg);
    } else if(cappedMsgs.length || (d.capped && d.capped.length) || (d.outOfStock && d.outOfStock.length) || unknownOutsideCart(d.unknown, newItems).length){
      /* Stok habis / menu asing TIDAK boleh tertimpa toast sukses:
         toast amber menyebut yang habis + yang berhasil masuk. */
      const warnMsgs=[...(d.outOfStock||[]),...cappedMsgs,...(d.capped||[]).filter(m=>!cappedMsgs.includes(m)),
        ...unknownOutsideCart(d.unknown, newItems).map(u=>`Menu \u201C${u}\u201D belum ada di Data`)];
      note.dataset.capCodes=JSON.stringify(d.items.map(i=>i.code));
      note.classList.remove("stock-danger"); note.classList.add("stock-warning");
      note.textContent = warnMsgs.join("; ") + (newItems.length
        ? ". Cek dulu sebelum bayar ya."
        : ". Pesanan masih kosong, pilih menu lain yang stoknya ada ya.");
      const masuk=newItems.map(i=>`${i.name} ${i.qty} masuk pesanan`).join(", ");
      TL.toast(warnMsgs.join("; ") + "." + (masuk ? " "+masuk+"." : ""),null,"toast-warn");
    } else {
      delete note.dataset.capCodes;
      note.classList.remove("stock-warning","stock-danger");
      if(effCustomer){
      TL.toast(`Pesanan diisi untuk ${effCustomer.name}${effCustomer.type==="Member"?" (member, diskon 5%)":""}. Cek dulu, lalu tekan Bayar.`);
    } else if(d.customerName){
      TL.toast(`Pelanggan "${d.customerName}" belum ada di Data, pesanan masih umum. Cek dulu ya.`);
    } else {
      TL.toast(`Pesanan sudah diisi (${d.items.reduce((a,i)=>a+i.qty,0)} item). Cek dulu, lalu tekan Bayar.`);
    }
    }
    if(d.ambiguities && d.ambiguities.length){
      TL.toast(d.ambiguities.map(a=>a.question).join(" "));
      const first=$ai("#ai-ambiguity .ai-amb-btn"); if(first) first.focus();
    } else if(newItems.length) $ai("#pay-btn").focus();
    else $ai("#ai-tx-input").focus();
  }catch(err){
    if(err && err.name === "AbortError"){
      meta.textContent = "Parse dibatalkan. Pesanan belum berubah, cek teks lalu coba lagi ya.";
      $ai("#ai-tx-input").focus();
    } else meta.textContent = "AI belum bisa membantu: "+err.message;
  }
  finally{
    clearInterval(parseTick);
    if(cancelBtn){ cancelBtn.hidden = true; cancelBtn.onclick = null; }
    aiTxBusy = false; if(submitBtn) submitBtn.disabled = false;
  }
};

const masterForm = $ai("#ai-master-form");
let aiMasterBusy = false;
if(masterForm) masterForm.onsubmit = async e => {
  e.preventDefault();
  if(aiMasterBusy) return;
  const text = $ai("#ai-master-input").value.trim(); if(!text) return;
  aiMasterBusy = true;
  const masterBtn = masterForm.querySelector('button[type="submit"]');
  if(masterBtn) masterBtn.disabled = true;
  const meta = $ai("#ai-master-meta"); meta.textContent = "Lagi membaca…";
  try{
    const d = await aiPost("/api/ai/parse-master", { text });
    meta.textContent = aiMetaText(d) + " — periksa, lalu Simpan data.";
    $ai("#m-type").value = d.kind;
    $ai("#m-type").dispatchEvent(new Event("change"));
    $ai("#m-name").value = d.name || "";
    $ai("#m-code").value = d.code || "";
    /* AI bisa balas "member" huruf kecil: samakan ke opsi segmented,
       kalau tidak renderCatSeg meresetnya jadi Umum. */
    const catOpts = d.kind === "product" ? ["Minuman","Bakery","Makanan Ringan"] : ["Umum","Member"];
    $ai("#m-cat").value = catOpts.find(o=>o.toLowerCase()===String(d.type||"").trim().toLowerCase())
      || (d.kind === "product" ? "Minuman" : "Umum");
    if(window.TL&&TL.renderCatSeg) TL.renderCatSeg();
    if(d.kind === "product") $ai("#m-price").value = d.price || "";
    $ai("#m-name").focus();
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; }
  finally{ aiMasterBusy = false; if(masterBtn) masterBtn.disabled = false; }
};

const insightBtn = $ai("#ai-insight-btn");
if(insightBtn) insightBtn.onclick = async () => {
  const meta = $ai("#ai-insight-meta"), list = $ai("#ai-insight-list");
  meta.textContent = "Lagi melihat penjualan…";
  insightBtn.disabled = true;
  list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
  try{
    const d = await aiPost("/api/ai/insight",
      { transactions: TL.reportRows().map(x=>({date:x.date,total:x.total,status:x.status,method:x.method,items:(x.items||[]).map(i=>({code:i.code,name:i.name,qty:i.qty,price:i.price}))})), products: TL.S.products.map(p=>({code:p.code,name:p.name,stock:p.stock,price:p.price})), favorites: TL.FREQUENT || [] });
    /* Badge di judul sudah bilang Bantuan lokal/AI live: meta tidak
       mengulanginya lagi (tidak dobel), cukup konteks periodenya. */
    meta.textContent = "berdasarkan periode ini";
    refreshAiMode(); /* heading ikut health, bukan provider sesaat */
    list.innerHTML = (d.insights||[]).map(i =>
      `<article class="insight"><strong>${escAiHtml(i.title)}</strong><p>${escAiHtml(i.body)}</p></article>`).join("")
      || '<p class="hint">Belum ada ringkasan untuk periode ini.</p>';
    insightBtn.textContent = "Perbarui ringkasan";
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; list.innerHTML='<p class="hint">Ringkasan belum bisa dimuat. Coba lagi sebentar ya.</p>'; }
  insightBtn.disabled = false;
};
