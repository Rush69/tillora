"use strict";
/* Adapter Nebius Token Factory (OpenAI-compatible).
   Docs publik 20 Des 2026: base https://api.tokenfactory.nebius.com/v1
   model contoh nvidia/Nemotron-3_5-Lightning — VERIFIKASI nama persis
   di katalog Token Factory akun Rico sebelum demo/juri. Key hanya dari env. */
const DEFAULT_BASE = "https://api.tokenfactory.nebius.com/v1";
const DEFAULT_MODEL = "nvidia/Nemotron-3_5-Lightning";

function config(env){
  env = env || process.env;
  return {
    apiKey: env.NEBIUS_API_KEY || "",
    baseUrl: (env.NEBIUS_BASE_URL || DEFAULT_BASE).replace(/\/$/,""),
    model: env.NEBIUS_MODEL || DEFAULT_MODEL,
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

module.exports = { chatJSON, config, DEFAULT_BASE, DEFAULT_MODEL };
