"use strict";
const { pinConfigured, verifySession, hasOwner, cashiers } =
  require("../lib/auth");
const { dbCashierStatus, validateDbSession } = require("../lib/turso");
const { send } = require("../lib/vercel-handler");
module.exports = async (req, res) => {
  if(req.method !== "GET" && req.method !== "HEAD")
    return send(res, 405, { error: "method tidak diizinkan" });
  const s = await validateDbSession(verifySession(req));
  let ownerExists = hasOwner(), bootstrapAvailable = false;
  try{ const st = await dbCashierStatus();
    if(st){ ownerExists = ownerExists || st.hasOwner;
      /* Teks bootstrap di UI hanya tampil selama memang belum ada
         akun apa pun; sesudah Pemilik pertama dibuat, hint login
         tidak lagi mengiklankan jalur PIN bersama. */
      bootstrapAvailable = !s && pinConfigured() &&
        st.count === 0 && cashiers().length === 0; }
  }catch{ ownerExists = true; }
  return send(res, 200, { ok: true, pinConfigured: pinConfigured(),
    authenticated: !!s, user: s ? s.user : null,
    role: s ? s.role : null, bootstrapAvailable,
    canVoid: !!s && (!ownerExists || s.role === "owner") });
};
