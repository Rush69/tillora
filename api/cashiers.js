"use strict";
/* Kelola PIN per kasir dari halaman Super Admin terpisah (/admin).
   - Wajib sesi login. PIN tidak pernah dikembalikan, hanya hash
     scrypt yang disimpan di Turso.
   - Bootstrap: selama belum ada kasir app DAN belum ada kasir env,
     sesi PIN bersama boleh membuat kasir pertama (wajib owner) —
     sesudah itu PIN bersama mati untuk login.
   - Sesudah ada kasir: hanya owner yang boleh tambah/ubah/hapus.
   - Owner terakhir tidak bisa dihapus/diturunkan (anti terkunci). */
const { checkOrigin, cashiers, validateCashierInput, checkCashierInfo,
  createSession, sessionCookie, clearAllLoginAttempts } = require("../lib/auth");
const { dbCashierStatus, upsertDbCashier, deleteDbCashier, checkDbCashier,
  guardLive, writeAuditLog, clearAllPersistentLoginLocks } = require("../lib/turso");
const { send, readBody } = require("../lib/vercel-handler");

const stepUpFails = new Map();
function stepUpAllowed(user){
  const now = Date.now(), k = String(user||"").toLowerCase();
  const a = (stepUpFails.get(k)||[]).filter(t=>now-t<600000);
  stepUpFails.set(k,a); return a.length < 5;
}
function stepUpFailed(user){
  const k=String(user||"").toLowerCase();
  stepUpFails.set(k,[...(stepUpFails.get(k)||[]),Date.now()]);
}
async function handleCashiers(req, res, sendFn, readFn){
  if(!checkOrigin(req))
    return sendFn(res, 403, { error: "origin tidak diizinkan" });
  const { denied, session } = await guardLive(req);
  if(denied) return sendFn(res, denied.status, denied.body);
  let status;
  try{ status = await dbCashierStatus(); }
  catch{ status = null; }
  if(!status)
    return sendFn(res, 503, { ok: false, configured: false,
      error: "Database bersama belum terhubung, PIN per kasir " +
        "belum bisa dikelola dari app." });
  const envCount = cashiers().length;
  const bootstrap = status.count === 0 && envCount === 0;
  const canManage = bootstrap || session.role === "owner";
  /* Daftar pegawai pun khusus pemilik (bootstrap dikecualikan):
     kasir biasa ditolak 403, nama/role pegawai tidak bocor. */
  if((req.method === "GET" || req.method === "HEAD") && !canManage)
    return sendFn(res, 403, { ok: false, reason: "khusus-pemilik",
      error: "Data pegawai hanya untuk Pemilik / Super Admin. " +
        "Masuk pakai akun Pemilik ya." });
  if(req.method === "GET" || req.method === "HEAD")
    return sendFn(res, 200, { ok: true, configured: true,
      cashiers: status.list, count: status.count,
      hasOwner: status.hasOwner, bootstrap, canManage,
      sharedPinActive: status.count === 0 && envCount === 0 });
  if(!canManage)
    return sendFn(res, 403, { ok: false,
      error: "Hanya pemilik yang boleh mengatur PIN kasir." });
  let body = {};
  try{ body = await readFn(req, 16 * 1024); }catch{ body = {}; }
  /* Step-up: ubah/hapus akun pemilik wajib PIN pemilik aktif,
     sesi admin yang tertinggal terbuka tidak cukup. */
  const verifyCurrentOwnerPin = async () => {
    const pin = String(body.currentPin || "");
    if(!pin) return false;
    if(!stepUpAllowed(session.user)) return false;
    try{
      const db = await checkDbCashier(session.user, pin);
      if(db && db.info && db.info.role === "owner") return true;
    }catch{}
    const envInfo = checkCashierInfo(session.user, pin);
    const ok = !!(envInfo && envInfo.role === "owner" && cashiers().length);
    if(!ok) stepUpFailed(session.user);
    return ok;
  };
  const stepUpDenied = () => sendFn(res, 403, { ok:false,
    reason:"konfirmasi-pin",
    error:"Masukkan PIN pemilik saat ini untuk menyimpan perubahan pemilik." });
  /* Buka kunci login (v38): khusus pemilik sungguhan (bukan
     bootstrap, bukan kasir). Membersihkan kunci akun + rem
     jaringan/toko supaya kasir tidak terkunci orang lain di
     Wi-Fi yang sama; tercatat di audit log. */
  if(req.method === "POST" && body.action === "unlock-login"){
    if(session.role !== "owner")
      return sendFn(res, 403, { ok: false, reason: "khusus-pemilik",
        error: "Buka kunci login hanya untuk Pemilik / Super Admin." });
    clearAllLoginAttempts();
    const r = await clearAllPersistentLoginLocks();
    await writeAuditLog({ actor: session.user,
      action: "login-unlock-all", target: null,
      detail: { cleared: r.cleared } });
    return sendFn(res, 200, { ok: true, cleared: r.cleared,
      message: "Kunci login dibuka. Kasir bisa masuk lagi pakai " +
        "PIN masing-masing." });
  }
  if(req.method === "POST" || req.method === "PUT"){
    const v = validateCashierInput(body.name, body.pin, body.role);
    if(v.error) return sendFn(res, 400, { ok: false, error: v.error });
    if(bootstrap && v.role !== "owner")
      return sendFn(res, 400, { ok: false,
        error: "Kasir pertama wajib Pemilik, supaya ada yang " +
          "mengatur PIN dan membatalkan struk." });
    const existing = status.list.find(c =>
      c.name.toLowerCase() === v.name.toLowerCase());
    if(existing && existing.role === "owner" && v.role !== "owner" &&
       status.list.filter(c => c.active && c.role === "owner").length <= 1)
      return sendFn(res, 409, { ok: false, reason: "pemilik-terakhir",
        error: "Pemilik terakhir tidak bisa diturunkan jadi kasir." });
    if(!bootstrap && (v.role === "owner" ||
       (existing && existing.role === "owner")) &&
       !await verifyCurrentOwnerPin()) return stepUpDenied();
    const next = await upsertDbCashier(v);
    await writeAuditLog({ actor: session.user,
      action: !existing ? "cashier-add"
        : existing.role !== v.role ? "cashier-role-change"
        : "cashier-pin-change",
      target: v.name,
      detail: existing && existing.role !== v.role
        ? { from: existing.role, to: v.role } : null });
    /* Ganti PIN sendiri: token_version naik, sesi perangkat ini
       diterbitkan ulang supaya pemilik tidak ikut terlempar keluar;
       sesi perangkat lain pegawai itu mati di request berikutnya. */
    const headers = {};
    if(session.user.toLowerCase() === v.name.toLowerCase() &&
       next.tokenVersion != null)
      headers["set-cookie"] = sessionCookie(createSession(v.name,
        undefined, undefined, v.role,
        { src: "db", tv: next.tokenVersion }), req);
    return sendFn(res, 200, { ok: true, cashiers: next.list,
      count: next.count, hasOwner: next.hasOwner, bootstrap: false,
      canManage: true, sharedPinActive: false,
      message: existing
        ? "PIN " + v.name + " diganti. Sesi lama kasir itu " +
          "langsung mati di request berikutnya."
        : v.name + " ditambah. PIN bersama sekarang tidak bisa " +
          "dipakai masuk lagi." }, headers);
  }
  if(req.method === "DELETE"){
    const name = String(body.name || "").trim();
    const target = status.list.find(c =>
      c.name.toLowerCase() === name.toLowerCase());
    if(!target)
      return sendFn(res, 404, { ok: false, error: "Kasir tidak ditemukan." });
    if(target.role === "owner" &&
       status.list.filter(c => c.active && c.role === "owner").length <= 1)
      return sendFn(res, 409, { ok: false, reason: "pemilik-terakhir",
        error: "Pemilik terakhir tidak bisa dihapus." });
    if(!bootstrap && target.role === "owner" &&
       !await verifyCurrentOwnerPin()) return stepUpDenied();
    const r = await deleteDbCashier(name);
    await writeAuditLog({ actor: session.user,
      action: "cashier-delete", target: target.name,
      detail: { role: target.role } });
    return sendFn(res, 200, { ok: true, deleted: r.deleted,
      cashiers: r.status.list, count: r.status.count,
      hasOwner: r.status.hasOwner, canManage: true,
      sharedPinActive: r.status.count === 0 && envCount === 0 });
  }
  return sendFn(res, 405, { error: "method tidak diizinkan" });
}

module.exports = (req, res) => handleCashiers(req, res, send, readBody);
module.exports.handleCashiers = handleCashiers;
