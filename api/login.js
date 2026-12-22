"use strict";
/* Login kasir (Vercel): logika bersama di lib/login-handler.js —
   kunci keras per akun, rem IP/toko lunak, PIN bersama mati
   sesudah kasir app ada. */
const { handleLogin } = require("../lib/login-handler");
const { send, readBody } = require("../lib/vercel-handler");
module.exports = (req, res) => handleLogin(req, res, send, readBody);
