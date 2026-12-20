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
    timeoutMs: Math.min(30000, Math.max(1000, parseInt(env.NEBIUS_TIMEOUT_MS||"12000",10)||12000))
  };
}

async function chatJSON({ system, user, env, fetchImpl }){
  const cfg = config(env);
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.model };
  const doFetch = fetchImpl || fetch;
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), cfg.timeoutMs);
  try{
    const res = await doFetch(cfg.baseUrl + "/chat/completions", {
      method:"POST",
      signal: ctrl.signal,
      headers:{ "content-type":"application/json", authorization:"Bearer "+cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model, temperature: 0.1, max_tokens: 700,
        messages:[{role:"system",content:system},{role:"user",content:user}]
      })
    });
    const latencyMs = Date.now()-started;
    if(!res.ok) return { ok:false, reason:"http-"+res.status, model:cfg.model, latencyMs };
    const data = await res.json();
    const text = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : "";
    const jsonText = String(text||"").replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
    let parsed;
    try{ parsed = JSON.parse(jsonText); }
    catch{ return { ok:false, reason:"bad-json", model:cfg.model, latencyMs }; }
    return { ok:true, data:parsed, model:(data && data.model) || cfg.model, latencyMs,
             usage:(data && data.usage) || null };
  }catch(e){
    return { ok:false, reason:(e && e.name==="AbortError") ? "timeout" : "network",
             model:cfg.model, latencyMs:Date.now()-started };
  }finally{ clearTimeout(timer); }
}

/* Transkrip audio via endpoint OpenAI-compatible /audio/transcriptions.
   Tanpa key: ok:false reason no-key (audio TIDAK diteruskan ke mana pun).
   Key ada tapi endpoint/model tidak tersedia: ok:false reason http-<status>,
   pemanggil menampilkan fallback jujur + ketik manual. */
async function transcribeAudio({ audioBase64, mimeType, env, fetchImpl }){
  const cfg = config(env);
  const started = Date.now();
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.whisperModel };
  let buf;
  try{ buf = Buffer.from(String(audioBase64||""), "base64"); }catch{ buf = Buffer.alloc(0); }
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
  const timer = setTimeout(()=>ctrl.abort(), Math.max(cfg.timeoutMs, 20000));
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

module.exports = { chatJSON, transcribeAudio, config, DEFAULT_BASE, DEFAULT_MODEL, DEFAULT_WHISPER_MODEL };
