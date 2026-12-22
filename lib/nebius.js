"use strict";
/* Adapter Nebius Token Factory (OpenAI-compatible).
   Docs publik 20 Des 2026: base https://api.tokenfactory.nebius.com/v1
   model contoh nvidia/Nemotron-3_5-Lightning — VERIFIKASI nama persis
   di katalog Token Factory akun Rico sebelum demo/juri. Key hanya dari env. */
const DEFAULT_BASE = "https://api.tokenfactory.nebius.com/v1";
const DEFAULT_MODEL = "nvidia/Nemotron-3_5-Lightning";
/* Model transkrip: WAJIB verifikasi nama persis di katalog Token Factory
   akun Rico. Belum terverifikasi live (key belum ada) — jangan klaim live. */
const DEFAULT_WHISPER_MODEL = "openai/whisper-large-v3";

function config(env){
  env = env || process.env;
  return {
    apiKey: env.NEBIUS_API_KEY || "",
    baseUrl: (env.NEBIUS_BASE_URL || DEFAULT_BASE).replace(/\/$/,""),
    model: env.NEBIUS_MODEL || DEFAULT_MODEL,
    whisperModel: env.NEBIUS_WHISPER_MODEL || DEFAULT_WHISPER_MODEL,
    /* v43: parse kasir tidak boleh menunggu belasan detik. Lantai 8 dtk
       per percobaan, plafon = anggaran total Nebius 12 dtk. */
    timeoutMs: Math.min(12000, Math.max(8000, parseInt(env.NEBIUS_TIMEOUT_MS||"8000",10)||8000))
  };
}

/* Ekstrak JSON dari jawaban model yang tidak selalu bersih: Nemotron
   kadang membungkus JSON dengan fence markdown / prosa pembuka-penutup
   ("Berikut hasilnya: {...} semoga membantu") atau koma ekor. Parser
   lama hanya melepas fence di awal/akhir persis, jadi satu jawaban
   prose = bad-json = parse langsung jatuh ke Gemini cadangan.
   Di sini: coba parse utuh, lalu pindai objek/array seimbang pertama
   (hormati string + escape), lalu perbaiki koma ekor. */
function extractJSON(text){
  const raw = String(text || "").trim();
  if(!raw) return null;
  const candidates = [];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if(fenced) candidates.push(fenced[1].trim());
  candidates.push(raw);
  for(let i = 0; i < raw.length; i++){
    if(raw[i] !== "{" && raw[i] !== "[") continue;
    let depth = 0, inStr = false, esc = false;
    for(let j = i; j < raw.length; j++){
      const c = raw[j];
      if(inStr){
        if(esc) esc = false;
        else if(c === "\\") esc = true;
        else if(c === '"') inStr = false;
        continue;
      }
      if(c === '"') inStr = true;
      else if(c === "{" || c === "[") depth++;
      else if(c === "}" || c === "]"){
        depth--;
        if(depth === 0){ candidates.push(raw.slice(i, j + 1)); break; }
        if(depth < 0) break;
      }
    }
  }
  for(const cand of candidates){
    for(const variant of [cand, cand.replace(/,\s*([}\]])/g, "$1")]){
      try{ const v = JSON.parse(variant);
        if(v && typeof v === "object" && !Array.isArray(v)) return v;
      }catch{ /* coba varian berikut */ }
    }
  }
  return null;
}
function messageText(message){
  if(!message) return "";
  const parts = [];
  const push = v => { if(typeof v === "string" && v.trim()) parts.push(v); };
  if(Array.isArray(message.content))
    for(const part of message.content) push(part && (part.text || part.content));
  else push(message.content);
  /* Model reasoning kadang menaruh jawaban akhir di reasoning_content
     saat content kosong; ekstrak JSON tetap yang menentukan. */
  if(!parts.length) push(message.reasoning_content);
  return parts.join("\n");
}
/* Retry hanya kegagalan CEPAT: timeout sudah membakar 8 dtk, mengulang
   hanya membuat kasir menunggu 2x — langsung cadangan saja. */
/* 429 tidak di-retry cepat: fallback langsung, jangan gandakan beban. */
const RETRYABLE = reason => reason === "bad-json" ||
  reason === "network" || /^http-5\d\d$/.test(reason || "");
const TOTAL_BUDGET_MS = 12000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function chatAttempt(cfg, { system, user, fetchImpl, maxTokens, timeoutMs }){
  const doFetch = fetchImpl || fetch;
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), timeoutMs || cfg.timeoutMs);
  try{
    const res = await doFetch(cfg.baseUrl + "/chat/completions", {
      method:"POST",
      signal: ctrl.signal,
      headers:{ "content-type":"application/json", authorization:"Bearer "+cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model, temperature: 0, max_tokens: maxTokens,
        /* Nemotron thinking bawaan ON = parse pesanan sederhana bisa
           belasan detik (video HP Rico ~17 dtk). Matikan di SEMUA
           panggilan Nebius: tugasnya JSON pendek, bukan penalaran. */
        chat_template_kwargs: { enable_thinking: false },
        messages:[{role:"system",content:system},{role:"user",content:user}]
      })
    });
    const latencyMs = Date.now()-started;
    if(!res.ok) return { ok:false, reason:"http-"+res.status, model:cfg.model, latencyMs };
    const data = await res.json().catch(()=>null);
    const choice = data && data.choices && data.choices[0];
    const parsed = extractJSON(messageText(choice && choice.message));
    if(!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return { ok:false, reason:"bad-json", model:cfg.model, latencyMs };
    return { ok:true, data:parsed, model:(data && data.model) || cfg.model, latencyMs,
             usage:(data && data.usage) || null };
  }catch(e){
    return { ok:false, reason:(e && e.name==="AbortError") ? "timeout" : "network",
             model:cfg.model, latencyMs:Date.now()-started };
  }finally{ clearTimeout(timer); }
}

/* Satu retry untuk kegagalan sesaat (bad-json/timeout/network/429/5xx)
   sebelum pemanggil jatuh ke provider cadangan: parse suara Rico
   pernah jatuh ke Gemini hanya karena satu jawaban Nebius tidak
   bersih, padahal ketik manual dengan kalimat sama berhasil.
   Retry bad-json diingatkan balas JSON saja + token lebih longgar.
   http-4xx selain 429 (key/model salah) tidak di-retry. */
async function chatJSON({ system, user, env, fetchImpl, retryDelayMs, sleepImpl, maxTokens, timeoutMs, totalBudgetMs }){
  const cfg = config(env);
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.model };
  const started = Date.now();
  /* Token secukupnya: parse ~500, insight 700 (dari pemanggil).
     1200/1600 lama mengundang jawaban panjang + thinking lama. */
  const cap = Math.min(900, Math.max(64, parseInt(maxTokens,10) || 500));
  const budget = Math.max(2000, parseInt(totalBudgetMs,10) || TOTAL_BUDGET_MS);
  let r = await chatAttempt(cfg, { system, user, fetchImpl, maxTokens:cap,
    timeoutMs: Math.min(timeoutMs || cfg.timeoutMs, budget) });
  if(r.ok || !RETRYABLE(r.reason)) return { ...r, attempts:1 };
  const elapsed = Date.now() - started;
  const remaining = budget - elapsed;
  /* Anggaran total Nebius ~12 dtk: sisa terlalu tipis = jangan retry,
     serahkan ke Gemini/lokal supaya kasir tidak menunggu lebih lama. */
  if(remaining < 1500) return { ...r, attempts:1, budgetExhausted:true };
  await (sleepImpl || sleep)(retryDelayMs == null ? 150 : retryDelayMs);
  const retryUser = r.reason === "bad-json"
    ? user + "\n\nBalas HANYA JSON valid, tanpa penjelasan, tanpa markdown."
    : user;
  const r2 = await chatAttempt(cfg,
    { system, user:retryUser, fetchImpl,
      maxTokens: Math.min(900, cap + 200),
      timeoutMs: Math.max(1000, budget - (Date.now() - started)) });
  return { ...r2, attempts:2, firstReason:r.reason,
           latencyMs:Date.now()-started };
}

/* Transkrip audio via endpoint OpenAI-compatible /audio/transcriptions.
   Tanpa key: ok:false reason no-key (audio TIDAK diteruskan ke mana pun).
   Key ada tapi endpoint/model tidak tersedia: ok:false reason http-<status>,
   pemanggil menampilkan fallback jujur + ketik manual. */
async function transcribeAudio({ audioBase64, mimeType, env, fetchImpl }){
  const cfg = config(env);
  const started = Date.now();
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.whisperModel };
  const b64 = String(audioBase64 || "");
  if(b64.length > 4*1024*1024 + 64)
    return { ok:false, reason:"too-large", model:cfg.whisperModel };
  let buf;
  try{ buf = Buffer.from(b64, "base64"); }catch{ buf = Buffer.alloc(0); }
  if(!buf.length) return { ok:false, reason:"empty-audio", model:cfg.whisperModel };
  if(buf.length > 3*1024*1024) return { ok:false, reason:"too-large", model:cfg.whisperModel };
  const type = /^audio\/[a-z0-9.+-]+$/i.test(mimeType||"") ? mimeType : "audio/webm";
  const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg"
    : type.includes("wav") ? "wav" : type.includes("mpeg") ? "mp3" : "webm";
  const form = new FormData();
  form.append("file", new Blob([buf], { type }), "pesanan."+ext);
  form.append("model", cfg.whisperModel);
  form.append("language", "id");
  form.append("response_format", "json");
  const doFetch = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 20000);
  try{
    const res = await doFetch(cfg.baseUrl + "/audio/transcriptions", {
      method:"POST", signal:ctrl.signal,
      headers:{ authorization:"Bearer "+cfg.apiKey }, body:form });
    const latencyMs = Date.now()-started;
    if(!res.ok) return { ok:false, reason:"http-"+res.status, model:cfg.whisperModel, latencyMs };
    const data = await res.json().catch(()=>null);
    const text = data && typeof data.text === "string" ? data.text.trim() : "";
    if(!text) return { ok:false, reason:"empty-transcript", model:cfg.whisperModel, latencyMs };
    return { ok:true, text, model:cfg.whisperModel, latencyMs };
  }catch(e){
    return { ok:false, reason:(e && e.name==="AbortError") ? "timeout" : "network",
             model:cfg.whisperModel, latencyMs:Date.now()-started };
  }finally{ clearTimeout(timer); }
}

module.exports = { chatJSON, transcribeAudio, config, extractJSON, TOTAL_BUDGET_MS, DEFAULT_BASE, DEFAULT_MODEL, DEFAULT_WHISPER_MODEL };
