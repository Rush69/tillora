"use strict";
/* AI Copilot — draft & insight saja. Bayar/simpan final = manusia. */
const $ai = s => document.querySelector(s);
function aiMetaText(d){
  /* Label jujur: fallback disebut fallback, bukan istilah samar yang
     menyiratkan AI live. */
  const mode = d.mode === "nebius-live" ? "AI Nebius tersambung"
    : d.mode === "gemini-live" ? "AI Gemini tersambung"
    : currentAiProvider ? "AI "+currentAiProvider+" tersambung · dicek lokal"
    : "Bantuan lokal dipakai · AI server belum berhasil";
  return mode;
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
    const res = await fetch(apiUrl(path), { method:"POST", cache:"no-store",
      credentials:"same-origin", headers:{"content-type":"application/json"},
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
let currentAiProvider=null;
function aiTxNoteText(provider=currentAiProvider){
  return "Ketik atau tekan Suara lalu bicara. "+(provider?"AI "+provider:"Bantuan lokal")+" cuma bantu isi, cek dulu sebelum tekan Bayar.";
}
window.TilloraAiTxNoteText=()=>aiTxNoteText();
function setAiHeadings(provider){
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
  if(insight)insight.textContent="✦ Ringkasan otomatis";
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
        ? "✦ Bantuan lokal · data tersinkron di semua perangkat"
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

/* Input suara pesanan: MediaRecorder (bukan Web Speech API — di HP Rico
   SpeechRecognition nyangkut "Mendengarkan…" tanpa hasil).
   Tombol Suara = mulai rekam, ketuk Berhenti = selesai, rekaman dikirim
   ke /api/ai/transcribe (server Nebius/Gemini bila key terpasang).
   Tanpa key / transkrip gagal: pesan jujur, kasir tetap ketik manual.
   Hasil transkrip hanya masuk kolom AI; kasir cek, lalu Isi pesanan. */
const voiceBtn = $ai("#ai-voice-btn");
let voiceState = "idle"; /* idle | recording | sending */
let mediaRecorder = null, mediaStream = null, voiceChunks = [];
let voiceStartedAt = 0, voiceTick = null, voiceAutoStop = null;
const VOICE_MAX_MS = 20000;
function voiceUi(state, noteText){
  const note = $ai("#ai-tx-note"), label = $ai("#ai-voice-label");
  voiceState = state;
  voiceBtn.classList.toggle("listening", state === "recording");
  voiceBtn.classList.toggle("sending", state === "sending");
  voiceBtn.disabled = state === "sending";
  voiceBtn.setAttribute("aria-pressed", state === "recording" ? "true" : "false");
  if(state === "recording"){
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
    const res = await fetch(apiUrl("/api/ai/transcribe"), { method:"POST", cache:"no-store",
      credentials:"same-origin", headers:{"content-type":"application/json"},
      body: JSON.stringify({ audioBase64, mimeType }) });
    const d = res.ok ? await res.json().catch(()=>null) : null;
    if(d && d.ok && d.text){
      input.value = d.text;
      voiceUi("idle", d.note || "Ucapan sudah masuk. Cek dulu, lalu tekan Isi pesanan.");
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
async function voiceStart(){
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
if(voiceBtn) voiceBtn.onclick = () => {
  if(voiceState === "sending") return;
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
  meta.textContent = "Lagi membaca pesanan…"; clearAmbiguity();
  try{
    const d = await aiPost("/api/ai/parse-transaction",
      { text, products: TL.S.products, customers: TL.S.customers });
    meta.textContent = aiMetaText(d);
    setAiHeadings(d.mode==="gemini-live"?"Gemini":d.mode==="nebius-live"?"Nebius":currentAiProvider);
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
    for(const it of d.items){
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
    } else if(cappedMsgs.length || (d.capped && d.capped.length) || (d.outOfStock && d.outOfStock.length) || (d.unknown && d.unknown.length)){
      /* Stok habis / menu asing TIDAK boleh tertimpa toast sukses:
         toast amber menyebut yang habis + yang berhasil masuk. */
      const warnMsgs=[...(d.outOfStock||[]),...cappedMsgs,...(d.capped||[]).filter(m=>!cappedMsgs.includes(m)),
        ...(d.unknown||[]).map(u=>`Menu \u201C${u}\u201D belum ada di Data`)];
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
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; }
  finally{ aiTxBusy = false; if(submitBtn) submitBtn.disabled = false; }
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
      { transactions: TL.reportRows(), products: TL.S.products, favorites: TL.FREQUENT || [] });
    /* Badge di judul sudah bilang Bantuan lokal/AI live: meta tidak
       mengulanginya lagi (tidak dobel), cukup konteks periodenya. */
    meta.textContent = "berdasarkan periode ini";
    if(d.mode === "nebius-live") setAiHeadings("Nebius");
    else if(d.mode === "gemini-live") setAiHeadings("Gemini");
    else refreshAiMode(); /* fallback lokal: heading ikut health, bukan vonis lokal */
    list.innerHTML = (d.insights||[]).map(i =>
      `<article class="insight"><strong>${i.title}</strong><p>${i.body}</p></article>`).join("")
      || '<p class="hint">Belum ada ringkasan untuk periode ini.</p>';
    insightBtn.textContent = "Perbarui ringkasan";
  }catch(err){ meta.textContent = "AI belum bisa membantu: "+err.message; list.innerHTML='<p class="hint">Ringkasan belum bisa dimuat. Coba lagi sebentar ya.</p>'; }
  insightBtn.disabled = false;
};
