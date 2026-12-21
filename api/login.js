"use strict";
/* Login kasir: PIN dicek di server (env TILLORA_PIN), sesi cookie
   HttpOnly. PIN salah tidak dibedakan dari user salah. */
const { pinConfigured, checkPin, createSession, sessionCookie } =
  require("../lib/auth");
const { send, readBody } = require("../lib/vercel-handler");

/* Rem tebak PIN per IP (in-memory; serverless = per instance,
   cukup memperlambat, bukan janji anti-brute-force penuh). */
const attempts = new Map();
function throttled(ip){
  const a = attempts.get(ip);
  return a && a.count >= 8 && Date.now() - a.first < 10 * 60 * 1000;
}
function noteFail(ip){
  const now = Date.now(), a = attempts.get(ip);
  if(!a || now - a.first >= 10 * 60 * 1000)
    attempts.set(ip, { count: 1, first: now });
  else a.count++;
}

module.exports = async (req, res) => {
  if(req.method !== "POST")
    return send(res, 405, { error: "method tidak diizinkan" });
  if(!pinConfigured())
    return send(res, 503, { ok: false, pinConfigured: false,
      authenticated: false, reason: "pin-belum-diatur",
      error: "PIN server belum diatur (TILLORA_PIN di Vercel). " +
        "App hanya jalan lokal dan belum aman untuk data bersama." });
  const ip = String((req.headers && (req.headers["x-forwarded-for"] ||
    req.headers["x-real-ip"])) || "local").split(",")[0].trim();
  if(throttled(ip))
    return send(res, 429, { ok: false, pinConfigured: true,
      error: "Terlalu banyak PIN salah. Tunggu 10 menit, lalu coba lagi." });
  let body = {};
  try{ body = await readBody(req, 16 * 1024); }catch{ body = {}; }
  const user = String(body.user || "kasir").trim().slice(0, 60) || "kasir";
  const pin = typeof body.pin === "string" ? body.pin
    : typeof body.password === "string" ? body.password : "";
  if(!checkPin(pin)){
    noteFail(ip);
    await new Promise(r => setTimeout(r, 400));
    return send(res, 401, { ok: false, pinConfigured: true,
      authenticated: false, error: "PIN kasir salah. Coba lagi ya." });
  }
  attempts.delete(ip);
  res.setHeader("set-cookie", sessionCookie(createSession(user), req));
  return send(res, 200, { ok: true, pinConfigured: true,
    authenticated: true, user });
};
