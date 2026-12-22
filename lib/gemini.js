"use strict";
/* Adapter Google Gemini API (AI Studio, free tier) — cadangan demo
   selagi key Nebius Token Factory belum ada. Prioritas di ai-service:
   Nebius > Gemini > lokal. Key hanya dari env GEMINI_API_KEY server,
   tidak pernah ke browser/repo/chat. Nebius tetap wajib untuk submit. */
const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL = "gemini-2.5-flash";

function config(env){
  env = env || process.env;
  return {
    apiKey: env.GEMINI_API_KEY || "",
    baseUrl: (env.GEMINI_BASE_URL || DEFAULT_BASE).replace(/\/$/,""),
    model: (env.GEMINI_MODEL || DEFAULT_MODEL).replace(/^models\//,""),
    timeoutMs: Math.min(10000, Math.max(1000, parseInt(env.GEMINI_TIMEOUT_MS||"8000",10)||8000))
  };
}

async function generate({ parts, system, env, fetchImpl, json, maxTokens, timeoutMs }){
  const cfg = config(env);
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.model };
  const doFetch = fetchImpl || fetch;
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), timeoutMs || cfg.timeoutMs);
  try{
    const body = {
      contents:[{ role:"user", parts }],
      generationConfig:{ temperature: json ? 0 : 0.1, maxOutputTokens: Math.min(900, Math.max(64, parseInt(maxTokens,10) || 700)),
        ...(json ? { responseMimeType:"application/json", thinkingConfig:{ thinkingBudget:0 } } : {}) }
    };
    if(system) body.systemInstruction = { parts:[{ text:system }] };
    const res = await doFetch(
      cfg.baseUrl + "/models/" + encodeURIComponent(cfg.model) + ":generateContent", {
      method:"POST", signal:ctrl.signal,
      headers:{ "content-type":"application/json", "x-goog-api-key":cfg.apiKey },
      body: JSON.stringify(body)
    });
    const latencyMs = Date.now()-started;
    if(!res.ok) return { ok:false, reason:"http-"+res.status, model:cfg.model, latencyMs };
    const data = await res.json().catch(()=>null);
    const cand = data && data.candidates && data.candidates[0];
    const text = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map(p=>p.text||"").join("").trim() : "";
    if(!text) return { ok:false, reason:"empty", model:cfg.model, latencyMs };
    return { ok:true, text, model:(data && data.modelVersion) || cfg.model, latencyMs,
             usage:(data && data.usageMetadata) || null };
  }catch(e){
    return { ok:false, reason:(e && e.name==="AbortError") ? "timeout" : "network",
             model:cfg.model, latencyMs:Date.now()-started };
  }finally{ clearTimeout(timer); }
}

async function chatJSON({ system, user, env, fetchImpl, maxTokens, timeoutMs }){
  const r = await generate({ system, parts:[{ text:String(user||"") }], env, fetchImpl, json:true, maxTokens, timeoutMs });
  if(!r.ok) return r;
  const jsonText = r.text.replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
  try{ return { ok:true, data:JSON.parse(jsonText), model:r.model,
                latencyMs:r.latencyMs, usage:r.usage }; }
  catch{ return { ok:false, reason:"bad-json", model:r.model, latencyMs:r.latencyMs }; }
}

/* Transkrip: audio inline base64 ke model multimodal. Format resmi
   Gemini: wav/mp3/aiff/aac/ogg/flac. Rekaman webm/opus dari sebagian
   browser bisa ditolak API (http-400) — pemanggil fallback jujur. */
async function transcribeAudio({ audioBase64, mimeType, env, fetchImpl }){
  const cfg = config(env);
  if(!cfg.apiKey) return { ok:false, reason:"no-key", model:cfg.model };
  const b64 = String(audioBase64 || "");
  if(b64.length > 4*1024*1024 + 64)
    return { ok:false, reason:"too-large", model:cfg.model };
  let buf;
  try{ buf = Buffer.from(b64, "base64"); }catch{ buf = Buffer.alloc(0); }
  if(!buf.length) return { ok:false, reason:"empty-audio", model:cfg.model };
  if(buf.length > 3*1024*1024) return { ok:false, reason:"too-large", model:cfg.model };
  const type = /^audio\/[a-z0-9.+-]+$/i.test(mimeType||"") ? mimeType : "audio/webm";
  const r = await generate({ env, fetchImpl, parts:[
    { text:"Transkrip rekaman pesanan kasir ini ke bahasa Indonesia persis seperti diucapkan. Balas HANYA teks transkrip, tanpa penjelasan." },
    { inlineData:{ mimeType:type, data:buf.toString("base64") } }
  ]});
  if(!r.ok) return r;
  return { ok:true, text:r.text, model:r.model, latencyMs:r.latencyMs };
}

module.exports = { chatJSON, transcribeAudio, config, DEFAULT_BASE, DEFAULT_MODEL };
