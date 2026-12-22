"use strict";
const { publicHealth } = require("../lib/ai-service");
const auth = require("../lib/auth");
const { send } = require("../lib/vercel-handler");
module.exports = (req,res)=>{
  if(!auth.checkOrigin(req)) return send(res,403,{ error:"origin tidak diizinkan" });
  if(req.method !== "GET" && req.method !== "HEAD") return send(res,405,{ error:"method tidak diizinkan" });
  return send(res,200,publicHealth(process.env, !!auth.verifySession(req)));
};
