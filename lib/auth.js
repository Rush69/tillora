"use strict";
/* Kunci PIN server Tillora.
   PIN hanya dari env TILLORA_PIN (diisi Rico sendiri di Vercel,
   tidak pernah diminta/ditampilkan di chat/repo/browser).
   Login benar -> cookie sesi HttpOnly bertanda tangan HMAC dengan
   kunci turunan scrypt dari PIN: PIN diganti = semua sesi lama mati.
   PIN belum diatur -> pinConfigured:false dan /api/state TERKUNCI
   (503), bukan terbuka; app jalan localStorage dengan label jujur. */
const crypto = require("node:crypto");

const COOKIE = "tillora_session";
const MAX_AGE = 12 * 60 * 60; /* 12 jam, satu shift kasir */

function pinValue(env){
  const v = (env || process.env).TILLORA_PIN;
  return typeof v === "string" && v.trim() ? v.trim() : "";
}
function pinConfigured(env){ return !!pinValue(env); }
function authHealth(env){
  const on = pinConfigured(env);
  return { pinConfigured: on,
    authMode: on ? "pin-server" : "pin-belum-diatur" };
}
function safeEqual(a, b){
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function checkPin(pin, env){
  const want = pinValue(env);
  if(!want || typeof pin !== "string" || !pin) return false;
  return safeEqual(pin.trim(), want);
}
/* Kunci sesi diturunkan scrypt (mahal) supaya cookie bocor tidak
   jadi alat tebak PIN offline yang murah. Di-cache per proses. */
let keyCache = { pinHash: "", key: null };
function sessionKey(env){
  const pin = pinValue(env);
  if(!pin) return null;
  const pinHash = crypto.createHash("sha256").update(pin).digest("hex");
  if(keyCache.pinHash !== pinHash){
    keyCache = { pinHash,
      key: crypto.scryptSync(pin, "tillora-session-v1", 32,
        { N: 16384, r: 8, p: 1 }) };
  }
  return keyCache.key;
}
const b64u = buf => Buffer.from(buf).toString("base64url");
function sign(payloadB64, env){
  return b64u(crypto.createHmac("sha256", sessionKey(env))
    .update(payloadB64).digest());
}
function createSession(user, env, now){
  if(!pinConfigured(env)) return null;
  const t = now || Date.now();
  const payload = b64u(JSON.stringify({
    user: String(user || "kasir").slice(0, 60),
    iat: t, exp: t + MAX_AGE * 1000 }));
  return payload + "." + sign(payload, env);
}
function parseCookies(req){
  const raw = (req && req.headers && req.headers.cookie) || "";
  const out = {};
  for(const part of String(raw).split(";")){
    const i = part.indexOf("=");
    if(i > 0) out[part.slice(0, i).trim()] =
      decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function verifySession(req, env, now){
  if(!pinConfigured(env)) return null;
  const token = parseCookies(req)[COOKIE];
  if(!token || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if(dot < 1) return null;
  const payload = token.slice(0, dot), sig = token.slice(dot + 1);
  if(!safeEqual(sig, sign(payload, env))) return null;
  try{
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if(!data || typeof data.exp !== "number" || data.exp < (now || Date.now()))
      return null;
    return { user: String(data.user || "kasir"), exp: data.exp };
  }catch{ return null; }
}
function isHttps(req){
  const proto = req && req.headers &&
    (req.headers["x-forwarded-proto"] || "");
  return String(proto).split(",")[0].trim() === "https" ||
    !!process.env.VERCEL || process.env.NODE_ENV === "production";
}
function sessionCookie(token, req){
  return COOKIE + "=" + encodeURIComponent(token) +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + MAX_AGE +
    (isHttps(req) ? "; Secure" : "");
}
function clearCookie(req){
  return COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" +
    (isHttps(req) ? "; Secure" : "");
}
/* Penjaga endpoint: null = boleh lanjut; objek = respons tolak. */
function guard(req, env){
  if(!pinConfigured(env))
    return { status: 503, body: { ok: false, pinConfigured: false,
      authenticated: false, reason: "pin-belum-diatur",
      error: "PIN server belum diatur (TILLORA_PIN). Data bersama " +
        "terkunci; app hanya jalan lokal di perangkat ini." } };
  const session = verifySession(req, env);
  if(!session)
    return { status: 401, body: { ok: false, pinConfigured: true,
      authenticated: false, reason: "login-dulu",
      error: "Masuk dulu pakai PIN kasir." } };
  return null;
}
module.exports = { COOKIE, MAX_AGE, pinConfigured, authHealth,
  checkPin, createSession, verifySession, sessionCookie,
  clearCookie, guard, parseCookies };
