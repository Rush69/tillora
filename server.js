"use strict";
/* Tillora — server tipis stdlib Node, tanpa dependency.
   AI hanya membuat DRAFT/insight; bayar & simpan final tetap manusia. */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { aiParseTransaction, aiInsight, aiParseMaster, aiTranscribe, health } = require("./lib/ai-service");
const { config } = require("./lib/nebius");
const { getSharedState, putSharedState } = require("./lib/turso");
const auth = require("./lib/auth");

const ROOT = path.join(__dirname, "public");
const MIME = { ".html":"text/html; charset=utf-8", ".css":"text/css", ".js":"text/javascript",
  ".json":"application/json", ".webmanifest":"application/manifest+json", ".png":"image/png", ".svg":"image/svg+xml", ".ico":"image/x-icon" };
function loadEnv(){
  try{
    for(const line of fs.readFileSync(path.join(__dirname,".env"),"utf8").split(/\r?\n/)){
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if(m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g,"");
    }
  }catch{ /* .env opsional */ }
}
loadEnv();
function sendJSON(res, code, obj, headers){
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ "content-type":"application/json; charset=utf-8",
    "content-length":Buffer.byteLength(body), "cache-control":"no-store" }, headers||{}));
  res.end(body);
}
function readBody(req, limit){
  limit = limit || 512*1024;
  return new Promise((resolve,reject)=>{
    let size=0; const chunks=[];
    req.on("data",c=>{ size+=c.length; if(size>limit){ reject(new Error("too-large")); req.destroy(); } else chunks.push(c); });
    req.on("end",()=>{ try{ resolve(chunks.length?JSON.parse(Buffer.concat(chunks).toString("utf8")):{}); }
      catch{ reject(new Error("bad-json")); } });
    req.on("error",reject);
  });
}
const server = http.createServer(async (req,res)=>{
  const url = new URL(req.url, "http://localhost");
  try{
    if(url.pathname==="/api/health") return sendJSON(res,200,health());
    if(url.pathname==="/api/session" && (req.method==="GET"||req.method==="HEAD")){
      const s2=auth.verifySession(req);
      return sendJSON(res,200,{ok:true,pinConfigured:auth.pinConfigured(),
        authenticated:!!s2,user:s2?s2.user:null});
    }
    if(url.pathname==="/api/logout" && req.method==="POST")
      return sendJSON(res,200,{ok:true,authenticated:false},
        {"set-cookie":auth.clearCookie(req)});
    if(url.pathname==="/api/login" && req.method==="POST"){
      if(!auth.pinConfigured()) return sendJSON(res,503,{ok:false,
        pinConfigured:false,authenticated:false,reason:"pin-belum-diatur",
        error:"PIN server belum diatur (TILLORA_PIN). App hanya jalan lokal dan belum aman untuk data bersama."});
      const body=await readBody(req,16*1024);
      const user=String(body.user||"kasir").trim().slice(0,60)||"kasir";
      if(!auth.checkPin(typeof body.pin==="string"?body.pin:body.password)){
        await new Promise(r=>setTimeout(r,400));
        return sendJSON(res,401,{ok:false,pinConfigured:true,
          authenticated:false,error:"PIN kasir salah. Coba lagi ya."});
      }
      return sendJSON(res,200,{ok:true,pinConfigured:true,
        authenticated:true,user},
        {"set-cookie":auth.sessionCookie(auth.createSession(user),req)});
    }
    if(url.pathname==="/api/state" || url.pathname.startsWith("/api/ai/")){
      const denied=auth.guard(req);
      if(denied) return sendJSON(res,denied.status,denied.body);
    }
    if(url.pathname==="/api/state" && (req.method==="GET"||req.method==="HEAD")){
      const r=await getSharedState(); return sendJSON(res,r.configured?200:503,r);
    }
    if(url.pathname==="/api/state" && (req.method==="PUT"||req.method==="POST")){
      try{ const r=await putSharedState(await readBody(req,4*1024*1024));
        return sendJSON(res,r.configured?200:503,r); }
      catch(e){ return sendJSON(res,e.code==="bad-state"?400:502,
        {ok:false,configured:true,error:"database bersama belum bisa dipakai",reason:e.code||"db-error"}); }
    }
    if(req.method==="POST" && url.pathname.startsWith("/api/ai/")){
      const body = await readBody(req, url.pathname==="/api/ai/transcribe" ? 4*1024*1024 : undefined);
      if(url.pathname==="/api/ai/parse-transaction") return sendJSON(res,200,await aiParseTransaction(body));
      if(url.pathname==="/api/ai/insight") return sendJSON(res,200,await aiInsight(body));
      if(url.pathname==="/api/ai/parse-master") return sendJSON(res,200,await aiParseMaster(body));
      if(url.pathname==="/api/ai/transcribe") return sendJSON(res,200,await aiTranscribe(body));
      return sendJSON(res,404,{ error:"endpoint tidak dikenal" });
    }
    if(req.method!=="GET" && req.method!=="HEAD") return sendJSON(res,405,{ error:"method tidak diizinkan" });
    const rel = url.pathname==="/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
    const file = path.normalize(path.join(ROOT, rel));
    if(!file.startsWith(ROOT)) return sendJSON(res,403,{ error:"forbidden" });
    fs.readFile(file,(err,data)=>{
      if(err){ res.writeHead(404,{"content-type":"text/plain; charset=utf-8"}); return res.end("Tidak ditemukan"); }
      res.writeHead(200,{ "content-type":MIME[path.extname(file)]||"application/octet-stream",
        "cache-control":"no-cache" });
      res.end(req.method==="HEAD" ? undefined : data);
    });
  }catch(e){
    sendJSON(res, e.message==="too-large"?413:400, { error:"request tidak valid" });
  }
});

if(require.main===module){
  const port = parseInt(process.env.PORT||"4173",10);
  const host = process.env.HOST||"0.0.0.0";
  server.listen(port, host, ()=>console.log(`Tillora http://${host}:${port} · AI ${config().apiKey?"Nebius live":"fallback lokal"} · model ${config().model}`));
  // Platform deploy (Render/Railway/Docker) mengirim SIGTERM saat stop/redeploy.
  for(const sig of ["SIGTERM","SIGINT"]){
    process.on(sig, ()=>{
      server.close(()=>process.exit(0));
      if(server.closeIdleConnections) server.closeIdleConnections();
      setTimeout(()=>process.exit(0), 3000).unref();
    });
  }
}
module.exports = { server, aiParseTransaction, aiInsight, aiParseMaster, aiTranscribe };
