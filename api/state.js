"use strict";
/* State bersama Tillora (Turso). GET ambil, PUT simpan+gabung konflik.
   Wajib login PIN server (lib/auth.js): tanpa sesi 401, PIN belum
   diatur 503 terkunci. Tanpa TURSO_*: 503 jujur, browser tetap
   jalan localStorage. Token tidak pernah keluar dari server. */
const { getSharedState, putSharedState } = require("../lib/turso");
const { send, readBody } = require("../lib/vercel-handler");
const { guard } = require("../lib/auth");

module.exports = async (req, res) => {
  const denied = guard(req);
  if(denied) return send(res, denied.status, denied.body);
  try{
    if(req.method === "GET" || req.method === "HEAD"){
      const r = await getSharedState();
      return send(res, r.configured ? 200 : 503, r);
    }
    if(req.method === "PUT" || req.method === "POST"){
      const r = await putSharedState(await readBody(req, 4 * 1024 * 1024));
      return send(res, r.configured ? 200 : 503, r);
    }
    return send(res, 405, { error: "method tidak diizinkan" });
  }catch(e){
    const code = e.code === "bad-state" ? 400 : e.code === "db-conflict" ? 409 : 502;
    return send(res, code, { ok: false, configured: true,
      error: e.code === "bad-state" ? e.message : "database bersama belum bisa dipakai",
      reason: e.code || "db-error" });
  }
};
