"use strict";
/* Logout wajib sesi + Origin se-host (anti-CSRF di atas
   SameSite=Lax). Tanpa sesi ditolak 401, bukan 200 diam-diam —
   halaman lain tidak bisa memicu logout kasir. Cookie tetap
   dibersihkan di respons supaya sisa cookie basi hilang. */
const { clearCookie, revokeSession, verifySession, checkOrigin } =
  require("../lib/auth");
const { send } = require("../lib/vercel-handler");
module.exports = (req, res) => {
  if(req.method !== "POST")
    return send(res, 405, { error: "method tidak diizinkan" });
  if(!checkOrigin(req))
    return send(res, 403, { error: "origin tidak diizinkan" });
  if(!verifySession(req))
    return send(res, 401, { ok: false, authenticated: false,
      reason: "login-dulu",
      error: "Belum masuk, tidak ada sesi yang dikeluarkan." },
      { "set-cookie": clearCookie(req) });
  revokeSession(req); /* cookie lama dicabut, bukan cuma dihapus client */
  return send(res, 200, { ok: true, authenticated: false },
    { "set-cookie": clearCookie(req) });
};
