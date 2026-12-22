"use strict";
/* Login kasir bersama untuk Vercel (api/login.js) dan server lokal
   (server.js) supaya aturan remnya tidak divergen.
   - Kunci keras hanya per AKUN: 429 login-terkunci, Retry-After
     tetap (percobaan selama terkunci tidak memperpanjang).
   - Rem IP/toko lunak: PIN benar tetap masuk sesudah delay,
     PIN salah kena 429 login-jaringan dengan pesan jaringan —
     kasir di Wi-Fi bersama tidak mengira PIN-nya berubah.
   - PIN per kasir (Turso) didahulukan; begitu kasir app ada, PIN
     bersama mati (hanya kasir env TILLORA_CASHIERS yang diterima
     dari jalur env). DB gangguan -> jalur env, kasir tidak terkunci
     total karena database rate-limit/auth lagi bermasalah. */
const { pinConfigured, checkCashierInfo, cashiers, hasOwner,
  createSession, sessionCookie, loginLockInfo, mergeLoginLockInfo,
  noteLoginFail, noteLoginOk, logLogin, checkOrigin,
  loginRetryText } = require("./auth");
const { persistentLoginLock, recordPersistentLoginFail,
  clearPersistentLoginFail, checkDbCashier } = require("./turso");

const sleep = ms => new Promise(r => setTimeout(r, ms));

function sendAccountLocked(send, res, info){
  return send(res, 429, { ok: false, pinConfigured: true,
    authenticated: false, reason: "login-terkunci", scope: "account",
    retryAfterSec: info.retryAfterSec,
    error: "Akun ini terkunci sementara: terlalu banyak PIN salah " +
      "untuk nama ini. Kunci berlaku dari jaringan mana pun, jadi " +
      "PIN yang benar pun belum bisa masuk dan ganti jaringan " +
      "tidak membantu. Tunggu " +
      loginRetryText(info.retryAfterSec) +
      ", lalu coba lagi ya — atau minta pemilik membuka kunci " +
      "login. PIN kamu tidak berubah." },
    { "retry-after": String(info.retryAfterSec) });
}
function sendNetworkLimited(send, res, info){
  const retry = Math.max(1, info.networkRetryAfterSec || 60);
  return send(res, 429, { ok: false, pinConfigured: true,
    authenticated: false, reason: "login-jaringan", scope: "network",
    retryAfterSec: retry,
    error: "Rem jaringan aktif: terlalu banyak percobaan masuk " +
      "dari jaringan ini, jadi PIN yang salah ditolak dulu " +
      "selama " + loginRetryText(retry) + ". Ini bukan kunci " +
      "akun — PIN kamu belum tentu salah, dan PIN yang benar " +
      "tetap bisa masuk sekarang (mungkin " +
      "agak lambat), dan akunmu tidak terkunci. Kalau PIN-mu " +
      "sudah benar tapi tetap gagal, tunggu remnya habis atau " +
      "pakai jaringan lain ya." },
    { "retry-after": String(retry) });
}

/* send(res, code, obj, headers), readBody(req, limit) -> objek. */
async function handleLogin(req, res, send, readBody){
  if(req.method !== "POST")
    return send(res, 405, { error: "method tidak diizinkan" });
  if(!checkOrigin(req))
    return send(res, 403, { error: "origin tidak diizinkan" });
  if(!pinConfigured())
    return send(res, 503, { ok: false, pinConfigured: false,
      authenticated: false, reason: "pin-belum-diatur",
      error: "PIN server belum diatur. " +
        "App hanya jalan lokal dan belum aman untuk data bersama." });
  const ip = String((req.headers && (
    (process.env.VERCEL && req.headers["x-vercel-forwarded-for"]) ||
    req.headers["x-real-ip"] || req.headers["x-forwarded-for"])) ||
    (req.socket && req.socket.remoteAddress) || "local")
    .split(",")[0].trim();
  let body = {};
  try{ body = await readBody(req, 16 * 1024); }catch{ body = {}; }
  const user0 = String(body.user || "").trim().slice(0, 60);
  if(!user0)
    return send(res, 400, { ok:false, pinConfigured:true,
      authenticated:false, reason:"nama-kosong",
      error:"Isi nama kasir dulu ya, baru PIN-nya." });
  let lock = loginLockInfo(ip, user0);
  try{
    const persisted = await persistentLoginLock(ip, user0);
    if(persisted) lock = mergeLoginLockInfo(lock, persisted);
  }catch{ /* DB rate-limit gangguan: rem in-memory tetap jalan */ }
  /* Kunci akun: tolak sebelum cek PIN, tidak dicatat lagi supaya
     Retry-After tidak pernah memanjang. */
  if(lock.throttled) return sendAccountLocked(send, res, lock);
  /* Rem jaringan: delay progresif, tapi PIN tetap dicek — kasir
     asli di IP bersama (CGNAT/mall) tidak ikut terkunci total. */
  if(lock.delayMs) await sleep(Math.min(2000, lock.delayMs));
  const pin = typeof body.pin === "string" ? body.pin
    : typeof body.password === "string" ? body.password : "";
  let info = null, ownerExists = hasOwner(), dbChecked = false, dbError = false;
  try{
    const db = await checkDbCashier(user0, pin);
    if(db){ dbChecked = true; info = db.info;
      ownerExists = ownerExists || db.hasOwner;
      if(!info && db.count === 0) info = checkCashierInfo(user0, pin);
      else if(!info){
        const envInfo = checkCashierInfo(user0, pin);
        /* checkCashierInfo tanpa kasir env = fallback PIN bersama:
           itu yang dimatikan. Kasir env asli tetap diterima. */
        if(envInfo && cashiers().length) info = envInfo;
      }
    }
  }catch{ dbError = true; }
  /* v60: DB gangguan tidak menghidupkan PIN bersama. Kasir env
     eksplisit tetap boleh; tanpa itu fail-closed 503. */
  if(dbError && !cashiers().length)
    return send(res, 503, { ok:false, pinConfigured:true,
      authenticated:false, reason:"db-auth-unavailable",
      error:"Server auth sedang gangguan. Coba lagi sebentar ya." });
  if(!dbChecked) info = checkCashierInfo(user0, pin);
  const user = info && info.name;
  if(!user){
    lock = noteLoginFail(ip, user0); logLogin(false, user0, ip);
    try{
      const persisted = await recordPersistentLoginFail(ip, user0);
      if(persisted) lock = mergeLoginLockInfo(lock, persisted);
    }catch{ /* in-memory sudah mencatat */ }
    /* Delay eskalasi: tebakan berikutnya makin mahal waktunya. */
    await sleep(Math.min(2000, 400 + (lock.accountCount || 1) * 100));
    if(lock.throttled) return sendAccountLocked(send, res, lock);
    if(lock.networkThrottled) return sendNetworkLimited(send, res, lock);
    return send(res, 401, { ok: false, pinConfigured: true,
      authenticated: false, error: "Nama atau PIN salah. Coba lagi ya." });
  }
  noteLoginOk(ip, user); logLogin(true, user, ip);
  try{ await clearPersistentLoginFail(ip, user); }catch{}
  return send(res, 200, { ok: true, pinConfigured: true,
    authenticated: true, user, role: info.role,
    canVoid: !ownerExists || info.role === "owner" },
    { "set-cookie":
      sessionCookie(createSession(user, undefined, undefined, info.role,
        info.src === "db" ? { src: "db", tv: info.tokenVersion } : null),
        req) });
}

module.exports = { handleLogin };
