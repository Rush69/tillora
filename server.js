"use strict";
/* Tillora — server tipis stdlib Node, tanpa dependency.
   AI hanya membuat DRAFT/insight; bayar & simpan final tetap manusia. */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { aiParseTransaction, aiInsight, aiParseMaster, aiTranscribe, health, publicHealth } = require("./lib/ai-service");
const { config } = require("./lib/nebius");
const { getSharedState, putSharedState, getProductImage,
  dbCashierStatus, guardLive, validateDbSession } = require("./lib/turso");
const { handleLogin } = require("./lib/login-handler");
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
const SECURITY_HEADERS = {
  "content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  "x-content-type-options":"nosniff", "x-frame-options":"DENY",
  "referrer-policy":"no-referrer",
  "permissions-policy":"camera=(), geolocation=(), microphone=(self)",
  "cross-origin-opener-policy":"same-origin",
  "cross-origin-resource-policy":"same-origin",
  "x-permitted-cross-domain-policies":"none" };
function sendJSON(res, code, obj, headers){
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ "content-type":"application/json; charset=utf-8",
    "content-length":Buffer.byteLength(body), "cache-control":"no-store" },
    SECURITY_HEADERS, headers||{}));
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
    if(url.pathname==="/api/health"){ if(!auth.checkOrigin(req)) return sendJSON(res,403,{error:"origin tidak diizinkan"}); if(req.method!=="GET"&&req.method!=="HEAD") return sendJSON(res,405,{error:"method tidak diizinkan"}); return sendJSON(res,200,publicHealth(process.env, !!auth.verifySession(req))); }
    if(url.pathname==="/api/session" && (req.method==="GET"||req.method==="HEAD")){
      const s2=await validateDbSession(auth.verifySession(req));
      let ownerExists=auth.hasOwner(),bootstrapAvailable=false;
      try{const st=await dbCashierStatus();
        if(st){ownerExists=ownerExists||st.hasOwner;
          bootstrapAvailable=!s2&&auth.pinConfigured()&&
            st.count===0&&auth.cashiers().length===0;}}catch{}
      return sendJSON(res,200,{ok:true,pinConfigured:auth.pinConfigured(),
        authenticated:!!s2,user:s2?s2.user:null,role:s2?s2.role:null,
        bootstrapAvailable,
        canVoid:!!s2&&(!ownerExists||s2.role==="owner")});
    }
    if(url.pathname==="/api/cashiers"){
      const {handleCashiers}=require("./api/cashiers");
      return handleCashiers(req,res,
        (r,code,obj,headers)=>sendJSON(r,code,obj,headers),
        (r,limit)=>readBody(r,limit));
    }
    if(url.pathname==="/api/admin-report"){
      const {handleAdminReport}=require("./api/admin-report");
      return handleAdminReport(req,res,
        (r,code,obj,headers)=>sendJSON(r,code,obj,headers),
        {sendCsv:(r,csv,filename)=>{
          r.writeHead(200,Object.assign({
            "content-type":"text/csv; charset=utf-8",
            "content-length":Buffer.byteLength(csv),
            "cache-control":"no-store",
            "content-disposition":`attachment; filename="${filename}"`},
            SECURITY_HEADERS));
          r.end(req.method==="HEAD"?undefined:csv);}});
    }
    if(url.pathname==="/api/logout"){
      /* Sama dengan api/logout.js: wajib sesi + Origin se-host. */
      const logout=require("./api/logout");
      /* sendJSON lokal menulis header sendiri; api/logout memakai
         res.setHeader/statusCode/end ala Vercel — jembatani. */
      const headers={};
      const shim={statusCode:200,
        setHeader:(k,v)=>{headers[k.toLowerCase()]=v;},
        end:b=>{let obj={};try{obj=JSON.parse(b||"{}");}catch{}
          sendJSON(res,shim.statusCode,obj,headers);}};
      return logout(req,shim);
    }
    if(url.pathname==="/api/login"){
      return handleLogin(req,res,
        (r,code,obj,headers)=>sendJSON(r,code,obj,headers),
        (r,limit)=>readBody(r,limit));
    }
    if(url.pathname==="/api/ai/owner-copilot"){
      const {handleOwnerCopilot}=require("./lib/owner-copilot-handler");
      return handleOwnerCopilot(req,res,
        (r,code,obj,headers)=>sendJSON(r,code,obj,headers),
        {readBody:(r,limit)=>readBody(r,limit)});
    }
    let liveSession=null;
    if(url.pathname==="/api/state" || url.pathname.startsWith("/api/ai/")){
      const g=await guardLive(req);
      if(g.denied) return sendJSON(res,g.denied.status,g.denied.body);
      liveSession=g.session;
    }
    if(url.pathname==="/api/state" && (req.method==="GET"||req.method==="HEAD")){
      const r=await getSharedState(); return sendJSON(res,r.configured?200:503,r);
    }
    if(url.pathname==="/api/state" && (req.method==="PUT"||req.method==="POST")){
      if(!auth.checkOrigin(req)) return sendJSON(res,403,{error:"origin tidak diizinkan"});
      let ownerExists=auth.hasOwner();
      if(!ownerExists){try{const st=await dbCashierStatus();
        if(st)ownerExists=st.hasOwner;}catch{}}
      try{ const r=await putSharedState(await readBody(req,4*1024*1024),
          {actor:liveSession,requireOwnerVoid:ownerExists});
        return sendJSON(res,r.conflict?409:r.configured?200:503,r); }
      catch(e){ return sendJSON(res,e.code==="bad-state"?400:502,
        {ok:false,configured:true,error:"database bersama belum bisa dipakai",reason:e.code||"db-error"}); }
    }
    if(req.method==="POST" && url.pathname.startsWith("/api/ai/")){
      if(!auth.checkOrigin(req)) return sendJSON(res,403,{error:"origin tidak diizinkan"});
      const body = await readBody(req, url.pathname==="/api/ai/transcribe" ? 4*1024*1024 : undefined);
      const aiOpts={sessionUser:liveSession&&liveSession.user};
      if(url.pathname==="/api/ai/parse-transaction") return sendJSON(res,200,await aiParseTransaction(body,aiOpts));
      if(url.pathname==="/api/ai/insight") return sendJSON(res,200,await aiInsight(body,aiOpts));
      if(url.pathname==="/api/ai/parse-master") return sendJSON(res,200,await aiParseMaster(body,aiOpts));
      if(url.pathname==="/api/ai/transcribe") return sendJSON(res,200,await aiTranscribe(body,aiOpts));
      return sendJSON(res,404,{ error:"endpoint tidak dikenal" });
    }
    if(url.pathname==="/api/product-image" && (req.method==="GET"||req.method==="HEAD")){
      const g=await guardLive(req);
      if(g.denied) return sendJSON(res,g.denied.status,g.denied.body);
      const dataUri=await getProductImage(url.searchParams.get("id")).catch(()=>null);
      const m=/^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUri||"");
      if(!m) return sendJSON(res,404,{error:"foto tidak ditemukan"});
      const buf=Buffer.from(m[2],"base64");
      res.writeHead(200,Object.assign({"content-type":"image/"+m[1],
        "content-length":buf.length,
        "cache-control":"private, max-age=31536000, immutable"},SECURITY_HEADERS));
      return res.end(req.method==="HEAD"?undefined:buf);
    }
    if(req.method!=="GET" && req.method!=="HEAD") return sendJSON(res,405,{ error:"method tidak diizinkan" });
    const rel = url.pathname==="/" ? "index.html"
      : /^\/(admin|super-admin)\/?$/.test(url.pathname) ? "admin.html"
      : decodeURIComponent(url.pathname.slice(1));
    const file = path.normalize(path.join(ROOT, rel));
    if(!file.startsWith(ROOT)) return sendJSON(res,403,{ error:"forbidden" });
    fs.readFile(file,(err,data)=>{
      if(err){ res.writeHead(404,{"content-type":"text/plain; charset=utf-8"}); return res.end("Tidak ditemukan"); }
      res.writeHead(200,Object.assign({ "content-type":MIME[path.extname(file)]||"application/octet-stream",
        "cache-control":"no-cache" }, SECURITY_HEADERS));
      res.end(req.method==="HEAD" ? undefined : data);
    });
  }catch(e){
    sendJSON(res, e.message==="too-large"?413:400, { error:"request tidak valid" });
  }
});

if(require.main===module){
  const port = parseInt(process.env.PORT||"4173",10);
  const host = process.env.HOST||"0.0.0.0";
  server.listen(port, host, ()=>console.log(`Tillora http://${host}:${port} · AI ${health().aiMode} · model ${health().model}`));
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
