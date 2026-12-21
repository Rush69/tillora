"use strict";
/* State bersama Tillora (Turso). GET ambil, PUT simpan+gabung konflik.
   Tanpa TURSO_DATABASE_URL/TURSO_AUTH_TOKEN: 503 jujur, browser tetap
   jalan localStorage. Token tidak pernah keluar dari server. */
const { getSharedState, putSharedState } = require("../lib/turso");
const { send, readBody } = require("../lib/vercel-handler");

module.exports = async (req, res) => {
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
