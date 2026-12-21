"use strict";
const { pinConfigured, verifySession } = require("../lib/auth");
const { send } = require("../lib/vercel-handler");
module.exports = (req, res) => {
  if(req.method !== "GET" && req.method !== "HEAD")
    return send(res, 405, { error: "method tidak diizinkan" });
  const s = verifySession(req);
  return send(res, 200, { ok: true, pinConfigured: pinConfigured(),
    authenticated: !!s, user: s ? s.user : null });
};
