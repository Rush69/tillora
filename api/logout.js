"use strict";
const { clearCookie } = require("../lib/auth");
const { send } = require("../lib/vercel-handler");
module.exports = (req, res) => {
  if(req.method !== "POST")
    return send(res, 405, { error: "method tidak diizinkan" });
  res.setHeader("set-cookie", clearCookie(req));
  return send(res, 200, { ok: true, authenticated: false });
};
