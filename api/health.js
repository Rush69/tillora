"use strict";
const { health } = require("../lib/ai-service");
const { send } = require("../lib/vercel-handler");
module.exports = (req,res)=>{
  if(req.method !== "GET" && req.method !== "HEAD") return send(res,405,{ error:"method tidak diizinkan" });
  return send(res,200,health());
};
