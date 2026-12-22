"use strict";
/* Helper handler Vercel: JSON in/out, method guard, body bisa sudah
   ter-parse oleh runtime Vercel atau masih stream. */
function send(res, code, obj, headers){
  res.statusCode = code;
  res.setHeader("content-type","application/json; charset=utf-8");
  res.setHeader("cache-control","no-store");
  for(const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
async function readBody(req, limit){
  limit = limit || 512*1024;
  if(req.body && typeof req.body === "object") return req.body;
  if(typeof req.body === "string") return req.body ? JSON.parse(req.body) : {};
  let size=0; const chunks=[];
  for await (const c of req){ size+=c.length; if(size>limit) throw new Error("too-large"); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}
function postHandler(fn, limit){
  return async (req,res)=>{
    if(req.method !== "POST") return send(res,405,{ error:"method tidak diizinkan" });
    if(!require("./auth").checkOrigin(req)) return send(res,403,{ error:"origin tidak diizinkan" });
    const { denied, session } =
      await require("./turso").guardLive(req);
    if(denied) return send(res, denied.status, denied.body);
    try{ return send(res,200,await fn(await readBody(req, limit),
      { sessionUser: session.user })); }
    catch(e){ return send(res, e.message==="too-large"?413:400, { error:"request tidak valid" }); }
  };
}
module.exports = { send, readBody, postHandler };
