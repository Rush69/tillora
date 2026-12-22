"use strict";
/* Kunci PIN server Tillora.
   PIN hanya dari env TILLORA_PIN dan/atau TILLORA_CASHIERS
   ("Nama:PIN,Nama2:PIN2" — PIN per kasir, nama wajib cocok persis)
   diisi Rico sendiri di Vercel, tidak pernah diminta/ditampilkan
   di chat/repo/browser. TILLORA_CASHIERS terisi = PIN bersama
   TILLORA_PIN TIDAK lagi membuka nama kasir mana pun.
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
/* Daftar kasir per-PIN dari env. Format: "Rico:123456,Sari:654321",
   boleh tambah role di belakang PIN: "Rico:123456:owner,Sari:654321"
   (owner/pemilik = boleh batalkan struk; kasir biasa tidak, bila ada
   owner terdaftar). Nama tidak boleh mengandung ":" atau ",".
   PIN tidak pernah keluar. */
const ROLE_ALIASES = { owner: "owner", pemilik: "owner",
  cashier: "cashier", kasir: "cashier" };
function cashiers(env){
  const raw = String((env || process.env).TILLORA_CASHIERS || "").trim();
  if(!raw) return [];
  const out = [];
  for(const part of raw.split(",")){
    const seg = part.split(":").map(s => s.trim());
    if(seg.length < 2 || !seg[0]) continue;
    let role = "cashier";
    if(seg.length > 2 && ROLE_ALIASES[seg[seg.length - 1].toLowerCase()]){
      role = ROLE_ALIASES[seg.pop().toLowerCase()];
    }
    const name = seg[0], pin = seg.slice(1).join(":");
    if(name && pin) out.push({ name, pin, role });
  }
  return out;
}
/* Ada owner terdaftar = pembatalan struk (void) khusus owner.
   Tanpa owner di daftar, perilaku lama: kasir login boleh void
   (tetap tercatat voidBy dari sesi server). */
function hasOwner(env){
  return cashiers(env).some(c => c.role === "owner");
}
function pinConfigured(env){
  return !!pinValue(env) || cashiers(env).length > 0;
}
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
/* Login per kasir: bila TILLORA_CASHIERS terisi, nama + PIN harus
   pasangan yang sama — tahu PIN orang lain / PIN bersama tidak cukup
   untuk mengaku jadi kasir lain. Tanpa daftar kasir: fallback PIN
   bersama lama (kompatibel sampai pemilik mengisi daftar kasir).
   Mengembalikan nama resmi dari env, atau null. */
function checkCashierInfo(user, pin, env){
  const list = cashiers(env);
  const name = String(user || "").trim();
  if(typeof pin !== "string" || !pin.trim() || !name) return null;
  if(list.length){
    const hit = list.find(c => c.name.toLowerCase() === name.toLowerCase());
    if(!hit) { safeEqual(pin.trim(), "tillora-dummy"); return null; }
    return safeEqual(pin.trim(), hit.pin)
      ? { name: hit.name, role: hit.role || "cashier" } : null;
  }
  /* Fallback PIN bersama: tidak ada role terdaftar, void tetap boleh
     (atribusi nama dari sesi), sampai pemilik mengisi daftar kasir. */
  return checkPin(pin, env)
    ? { name: name.slice(0, 60), role: "cashier" } : null;
}
/* PIN per kasir yang dikelola dari app disimpan sebagai hash scrypt
   bersalt di Turso (tabel tillora_cashiers), tidak pernah plaintext.
   Format: scrypt$N$r$p$saltB64$hashB64. PIN baru 6-32 huruf/
   angka/@ (PIN bersama pemilik memang campuran huruf+angka+@,
   jadi PIN per kasir tidak dikunci angka saja). */
function hashCashierPin(pin){
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pin), salt, 32,
    { N: 16384, r: 8, p: 1 });
  return ["scrypt", 16384, 8, 1, salt.toString("base64url"),
    hash.toString("base64url")].join("$");
}
function verifyCashierPinHash(pin, stored){
  try{
    const parts = String(stored || "").split("$");
    if(parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Math.min(65536, Math.max(1024, parseInt(parts[1], 10) || 0));
    const r = Math.min(16, Math.max(1, parseInt(parts[2], 10) || 0));
    const p = Math.min(4, Math.max(1, parseInt(parts[3], 10) || 0));
    const salt = Buffer.from(parts[4], "base64url");
    const want = Buffer.from(parts[5], "base64url");
    if(!salt.length || want.length !== 32) return false;
    const got = crypto.scryptSync(String(pin || "").trim(), salt, 32, { N, r, p });
    return crypto.timingSafeEqual(got, want);
  }catch{ return false; }
}
function validateCashierInput(name, pin, role){
  const n = String(name || "").trim().replace(/\s+/g, " ");
  if(n.length < 2 || n.length > 60 || /[:,]/.test(n))
    return { error: "Nama kasir 2-60 huruf, tanpa koma/titik dua." };
  const p = String(pin || "").trim();
  if(!/^[A-Za-z0-9@]{6,32}$/.test(p))
    return { error: "PIN kasir wajib 6-32 huruf/angka/@." };
  const low = p.toLowerCase();
  if(low === n.toLowerCase() || /^(.)\1+$/.test(p) || "0123456789".includes(p) ||
     "9876543210".includes(p) || "abcdefghijklmnopqrstuvwxyz".includes(low) ||
     ["password", "qwerty", "tillora", "kasir123", "admin123"].includes(low))
    return { error: "PIN terlalu gampang ditebak. Pilih PIN lain ya." };
  return { name: n, pin: p,
    role: role === "owner" || role === "pemilik" ? "owner" : "cashier" };
}
function checkCashier(user, pin, env){
  const info = checkCashierInfo(user, pin, env);
  return info ? info.name : null;
}
/* Kunci sesi diturunkan scrypt (mahal) supaya cookie bocor tidak
   jadi alat tebak PIN offline yang murah. Di-cache per proses. */
let keyCache = { pinHash: "", key: null };
function sessionKey(env){
  /* Kunci sesi dari PIN bersama; tanpa itu dari seluruh daftar kasir,
     jadi ganti PIN kasir mana pun mematikan sesi lama. */
  const pin = [String((env || process.env).TILLORA_SESSION_SECRET || "").trim(),
    pinValue(env),
    ...cashiers(env).map(c => c.name + ":" + c.pin + ":" + c.role)]
    .filter(Boolean).join(",");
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
function createSession(user, env, now, role, extra){
  if(!pinConfigured(env)) return null;
  const t = now || Date.now();
  /* src "db" + tv (token_version kasir di Turso): owner ganti PIN /
     hapus pegawai menaikkan tv / menghapus baris, sesi lama kasir
     itu ditolak di request berikutnya (lib/turso.js
     validateDbSession). Sesi env/shared tidak punya tv: ganti PIN
     env mengubah kunci sesi, semua sesi lama mati sekaligus. */
  const payload = b64u(JSON.stringify({
    user: String(user || "kasir").slice(0, 60),
    role: role === "owner" ? "owner" : "cashier",
    src: extra && extra.src === "db" ? "db" : "env",
    tv: extra && Number.isInteger(extra.tv) ? extra.tv : null,
    jti: crypto.randomBytes(12).toString("base64url"),
    iat: t, exp: t + MAX_AGE * 1000 }));
  return payload + "." + sign(payload, env);
}
function parseCookies(req){
  const raw = (req && req.headers && req.headers.cookie) || "";
  const out = {};
  for(const part of String(raw).split(";")){
    const i = part.indexOf("=");
    if(i > 0){ try{ out[part.slice(0, i).trim()] =
      decodeURIComponent(part.slice(i + 1).trim()); }catch{ /* cookie rusak diabaikan, bukan 500 */ } }
  }
  return out;
}
/* Sesi yang sudah logout dicabut server-side (jti denylist).
   In-memory per instance: di serverless instance lain mungkin belum
   tahu, tapi cookie curian tidak lagi otomatis hidup 12 jam penuh
   di instance yang melayani logout. PIN diganti = semua sesi mati. */
const revokedSessions = new Map();
function revokeSession(req, env){
  const s = verifySession(req, env);
  if(s && s.jti) revokedSessions.set(s.jti, s.exp);
  const t = Date.now();
  for(const [k, exp] of revokedSessions) if(exp < t) revokedSessions.delete(k);
  return !!(s && s.jti);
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
    if(data.jti && revokedSessions.has(data.jti)) return null;
    return { user: String(data.user || "kasir"), exp: data.exp,
      role: data.role === "owner" ? "owner" : "cashier",
      src: data.src === "db" ? "db" : "env",
      tv: Number.isInteger(data.tv) ? data.tv : null,
      jti: data.jti || null };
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
/* Rem tebak PIN tiga lapis (audit Today v32):
   - AKUN (nama kasir, tanpa IP): 8 gagal/10 menit -> kunci keras
     eskalasi 10 -> 30 -> 60 menit. Ganti IP tidak mereset; selama
     terkunci percobaan ditolak sebelum cek PIN dan TIDAK
     memperpanjang Retry-After.
   - IP (alamat jaringan) 20/10 menit dan IP+TOKO 40/10 menit:
     rem LUNAK saja, TIDAK global — serangan dari IP lain tidak
     mengerem jaringan kasir ini. Wi-Fi mall/CGNAT yang dipakai banyak
     orang tidak boleh mengunci kasir asli: PIN yang benar tetap
     bisa masuk (cuma kena delay progresif), PIN salah yang kena
     429 "jaringan". Ganti nama tidak mereset hitungan IP/toko.
   State murni di bawah dipakai in-memory (fallback) DAN persisten
   Turso (lib/turso.js, lintas instance serverless). */
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_LOCK_MS = [10, 30, 60].map(m => m * 60 * 1000);
const LOGIN_NAME_LIMIT = 8, LOGIN_IP_LIMIT = 20, LOGIN_STORE_LIMIT = 40;
function attemptLockInfo(a, now){
  const t = now || Date.now();
  if(a && a.lockedUntil && a.lockedUntil > t)
    return { throttled: true, count: a.count || 0,
      lockedUntil: a.lockedUntil,
      retryAfterSec: Math.max(1, Math.ceil((a.lockedUntil - t) / 1000)) };
  return { throttled: false, count: (a && a.count) || 0,
    lockedUntil: 0, retryAfterSec: 0 };
}
/* Info rem lunak IP/toko: throttled di sini BUKAN kunci keras —
   hanya penanda delay + 429 jaringan untuk PIN yang salah.
   Retry-After = sisa jendela (first + 10 menit), tidak memanjang
   walau percobaan salah berlanjut. */
function softLockInfo(a, now, limit){
  const t = now || Date.now();
  const count = (a && t - (a.first || 0) < LOGIN_WINDOW_MS)
    ? (a.count || 0) : 0;
  const until = a && a.softUntil ? a.softUntil
    : (a && a.first ? a.first + LOGIN_WINDOW_MS : 0);
  if(count >= limit && until > t)
    return { throttled: true, count, lockedUntil: until,
      retryAfterSec: Math.max(1, Math.ceil((until - t) / 1000)) };
  return { throttled: false, count, lockedUntil: 0, retryAfterSec: 0 };
}
/* Satu kegagalan -> state baru. hard=true: kunci akun eskalasi.
   hard=false: hitungan jendela saja, softUntil tetap di akhir
   jendela pertama (tidak digeser kegagalan berikutnya). */
function nextAttemptState(prev, now, limit, hard){
  const t = now || Date.now();
  let a = prev && typeof prev === "object" ? { ...prev } : null;
  if(hard !== false && a && a.lockedUntil && a.lockedUntil > t) return a;
  if(!a || t - (a.first || 0) >= LOGIN_WINDOW_MS){
    /* Jendela baru; level kunci lama dipertahankan 24 jam supaya
       pengulangan sesudah kunci pertama dihukum lebih lama. */
    const level = a && t - (a.lastLockAt || 0) < 24 * 3600 * 1000
      ? (a.lockLevel || 0) : 0;
    a = { count: 0, first: t, lockedUntil: 0, softUntil: 0,
      lockLevel: level, lastLockAt: a ? (a.lastLockAt || 0) : 0 };
  }
  a.count = (a.count || 0) + 1; a.last = t;
  if(hard === false){
    if(a.count >= limit) a.softUntil = a.first + LOGIN_WINDOW_MS;
  } else if(a.count >= limit){
    const level = Math.min(a.lockLevel || 0, LOGIN_LOCK_MS.length - 1);
    a.lockedUntil = t + LOGIN_LOCK_MS[level];
    a.lockLevel = level + 1; a.lastLockAt = t;
  }
  return a;
}
const loginAttempts = new Map();
const accountKey = user =>
  "acct|" + String(user || "").trim().toLowerCase();
const ipKey = ip => "ip|" + String(ip || "local");
const STORE_KEY = "store|*"; /* legacy global: tidak lagi dibaca/ditulis */
function storeId(env){
  const v = String((env || process.env).TILLORA_STORE_ID || "default")
    .trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 64);
  return v || "default";
}
const networkKey = (ip, env) =>
  "net|" + storeId(env) + "|" + String(ip || "local");
/* Kunci lama v1 (IP+nama) dipertahankan hanya untuk migrasi baris
   persisten lama di lib/turso.js. */
function loginKey(ip, user){
  return String(ip || "local") + "|" + String(user || "").trim().toLowerCase();
}
/* Gabung tiga state jadi satu info untuk handler login.
   throttled = kunci keras AKUN saja; networkThrottled = rem lunak
   IP dan IP+toko (PIN benar tetap boleh masuk sesudah delayMs). */
function combineLoginInfos(acct, ipState, storeState, now){
  const t = now || Date.now();
  const a = attemptLockInfo(acct, t);
  const ipInfo = softLockInfo(ipState, t, LOGIN_IP_LIMIT);
  const storeInfo = softLockInfo(storeState, t, LOGIN_STORE_LIMIT);
  const net = [ipInfo, storeInfo].filter(x => x.throttled)
    .sort((x, y) => y.retryAfterSec - x.retryAfterSec)[0] || null;
  const heat = Math.max(ipInfo.count, Math.ceil(storeInfo.count / 2));
  return { throttled: a.throttled,
    scope: a.throttled ? "account" : net ? "network" : null,
    count: a.count, accountCount: a.count,
    ipCount: ipInfo.count, storeCount: storeInfo.count,
    lockedUntil: a.lockedUntil, retryAfterSec: a.retryAfterSec,
    networkThrottled: !!net,
    networkRetryAfterSec: net ? net.retryAfterSec : 0,
    delayMs: net ? 2000 : heat >= 10 ? 1200 : heat >= 5 ? 600 : 0 };
}
function mergeLoginLockInfo(x, y){
  if(!x) return y; if(!y) return x;
  const acct = x.throttled && y.throttled
    ? (x.retryAfterSec >= y.retryAfterSec ? x : y)
    : x.throttled ? x : y.throttled ? y : null;
  const netRetry = Math.max(x.networkRetryAfterSec || 0,
    y.networkRetryAfterSec || 0);
  return { throttled: !!acct,
    scope: acct ? "account" : netRetry ? "network" : null,
    count: Math.max(x.count || 0, y.count || 0),
    accountCount: Math.max(x.accountCount || 0, y.accountCount || 0),
    ipCount: Math.max(x.ipCount || 0, y.ipCount || 0),
    storeCount: Math.max(x.storeCount || 0, y.storeCount || 0),
    lockedUntil: acct ? acct.lockedUntil : 0,
    retryAfterSec: acct ? acct.retryAfterSec : 0,
    networkThrottled: netRetry > 0, networkRetryAfterSec: netRetry,
    delayMs: Math.max(x.delayMs || 0, y.delayMs || 0) };
}
function loginLockInfo(ip, user, now, env){
  return combineLoginInfos(loginAttempts.get(accountKey(user)),
    loginAttempts.get(ipKey(ip)), loginAttempts.get(networkKey(ip, env)), now);
}
function loginThrottled(ip, user, now){
  return loginLockInfo(ip, user, now).throttled;
}
function pruneLoginAttempts(now){
  const t = now || Date.now();
  for(const [k, a] of loginAttempts)
    if(!(a.lockedUntil > t) &&
       t - (a.last || a.first || 0) >= 24 * 3600 * 1000)
      loginAttempts.delete(k);
  /* Banjir kunci baru tidak boleh menghapus kunci aktif (dulu
     clear() total = bypass): buang yang tertua & tidak terkunci. */
  if(loginAttempts.size > 5000){
    const evictable = [...loginAttempts.entries()]
      .filter(([k, a]) => !(a.lockedUntil > t))
      .sort((x, y) => (x[1].last || x[1].first || 0) -
        (y[1].last || y[1].first || 0));
    for(const [k] of evictable){
      if(loginAttempts.size <= 5000) break;
      loginAttempts.delete(k);
    }
  }
}
function noteLoginFail(ip, user, now, env){
  const t = now || Date.now();
  loginAttempts.set(accountKey(user), nextAttemptState(
    loginAttempts.get(accountKey(user)), t, LOGIN_NAME_LIMIT, true));
  loginAttempts.set(ipKey(ip), nextAttemptState(
    loginAttempts.get(ipKey(ip)), t, LOGIN_IP_LIMIT, false));
  loginAttempts.set(networkKey(ip, env), nextAttemptState(
    loginAttempts.get(networkKey(ip, env)), t, LOGIN_STORE_LIMIT, false));
  pruneLoginAttempts(t);
  return loginLockInfo(ip, user, t, env);
}
function loginRetryText(retryAfterSec){
  const s = Math.max(1, Math.ceil(retryAfterSec || 600));
  return s < 90 ? s + " detik" : Math.ceil(s / 60) + " menit";
}
/* CSRF defense-in-depth di atas SameSite=Lax: request state-changing
   dengan Origin beda host (atau Sec-Fetch-Site cross-site) ditolak.
   Tanpa Origin (curl/native) tetap lewat — cookie tetap wajib. */
function checkOrigin(req){
  const h = (req && req.headers) || {};
  if(String(h["sec-fetch-site"] || "").toLowerCase() === "cross-site")
    return false;
  const origin = h.origin;
  if(!origin) return true;
  try{
    const host = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim();
    const proto = String(h["x-forwarded-proto"] || "").split(",")[0].trim();
    const u = new URL(origin);
    return !!host && u.host === host && (!proto || u.protocol === proto + ":");
  }catch{ return false; }
}
/* Login benar membersihkan hitungan AKUN saja; hitungan IP/toko
   tetap (kasir asli di jaringan bersama tidak me-reset rem
   penyerang yang berbagi IP yang sama). */
function noteLoginOk(ip, user){ loginAttempts.delete(accountKey(user)); }
/* Buka kunci login oleh pemilik (v38): bersihkan rem in-memory
   instance ini; baris persisten dibersihkan lib/turso.js. */
function clearAllLoginAttempts(){ loginAttempts.clear(); }
/* Log login untuk audit pemilik (Vercel logs): nama + IP + hasil,
   TIDAK PERNAH PIN. */
function logLogin(ok, user, ip){
  try{ console[ok ? "log" : "warn"](JSON.stringify({
    event: ok ? "tillora_login_ok" : "tillora_login_failed",
    user: String(user || "").slice(0, 60), ip: String(ip || "local"),
    at: new Date().toISOString() })); }catch{}
}
/* Penjaga endpoint: null = boleh lanjut; objek = respons tolak. */
function guard(req, env){
  if(!pinConfigured(env))
    return { status: 503, body: { ok: false, pinConfigured: false,
      authenticated: false, reason: "pin-belum-diatur",
      error: "PIN server belum diatur. Data bersama " +
        "terkunci; app hanya jalan lokal di perangkat ini." } };
  const session = verifySession(req, env);
  if(!session)
    return { status: 401, body: { ok: false, pinConfigured: true,
      authenticated: false, reason: "login-dulu",
      error: "Masuk dulu pakai PIN kasir." } };
  return null;
}
module.exports = { COOKIE, MAX_AGE, pinConfigured, authHealth,
  checkPin, checkCashier, checkCashierInfo, cashiers, hasOwner,
  createSession, verifySession,
  sessionCookie, clearCookie, guard, parseCookies,
  loginThrottled, loginLockInfo, noteLoginFail, noteLoginOk, logLogin,
  clearAllLoginAttempts,
  loginRetryText, nextAttemptState, attemptLockInfo, softLockInfo,
  combineLoginInfos, mergeLoginLockInfo, loginKey, accountKey, ipKey,
  networkKey, storeId, STORE_KEY, LOGIN_NAME_LIMIT, LOGIN_IP_LIMIT, LOGIN_STORE_LIMIT,
  LOGIN_WINDOW_MS,
  revokeSession, checkOrigin, hashCashierPin, verifyCashierPinHash,
  validateCashierInput };
