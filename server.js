"use strict";
/* Tillora — server tipis stdlib Node, tanpa dependency.
   AI hanya membuat DRAFT/insight; bayar & simpan final tetap manusia. */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { parseTransaction, parseMaster, localInsight } = require("./lib/parser");
const { chatJSON, config } = require("./lib/nebius");

const ROOT = path.join(__dirname, "public");
const MIME = { ".html":"text/html; charset=utf-8", ".css":"text/css", ".js":"text/javascript",
  ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".ico":"image/x-icon" };

function loadEnv(){
  try{
    for(const line of fs.readFileSync(path.join(__dirname,".env"),"utf8").split(/\r?\n/)){
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if(m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g,"");
    }
  }catch{ /* .env opsional */ }
}
loadEnv();

function sendJSON(res, code, obj){
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type":"application/json; charset=utf-8",
    "content-length":Buffer.byteLength(body), "cache-control":"no-store" });
  res.end(body);
}
function readBody(req){
  return new Promise((resolve,reject)=>{
    let size=0; const chunks=[];
    req.on("data",c=>{ size+=c.length; if(size>512*1024){ reject(new Error("too-large")); req.destroy(); } else chunks.push(c); });
    req.on("end",()=>{ try{ resolve(chunks.length?JSON.parse(Buffer.concat(chunks).toString("utf8")):{}); }
      catch{ reject(new Error("bad-json")); } });
    req.on("error",reject);
  });
}
const meta = (mode, extra) => Object.assign({ mode, needsApproval:true }, extra||{});

async function aiParseTransaction(body){
  const started = Date.now();
  const catalog = { products: body.products||[], customers: body.customers||[] };
  const local = parseTransaction(body.text, catalog);
  const names = catalog.products.map(p=>`${p.code||p.id}|${p.name}|${p.price}`).join("\n");
  const custs = catalog.customers.map(c=>`${c.id}|${c.name}|${c.type||"Umum"}`).join("\n");
  const r = await chatJSON({
    system:"Kamu parser transaksi kasir Indonesia. Balas HANYA JSON valid: {\"customerName\":string|null,\"items\":[{\"code\":string,\"qty\":number}],\"unknown\":[string]}. Hanya pakai code dari katalog. Jangan mengarang produk/harga. Draft saja, manusia approve.",
    user:`Katalog produk (code|nama|harga):\n${names}\nPelanggan (id|nama|tipe):\n${custs}\nKalimat: ${body.text}`
  });
  if(r.ok && Array.isArray(r.data.items)){
    const byCode = new Map(catalog.products.map(p=>[String(p.code||p.id),p]));
    const items = [];
    for(const it of r.data.items){
      const p = byCode.get(String(it.code));
      const qty = Math.max(1, Math.min(999, parseInt(it.qty,10)||1));
      if(p) items.push({ code:p.code||p.id, name:p.name, qty, price:p.price, masterPrice:p.price, edited:false, source:"ai-draft" });
    }
    const cust = catalog.customers.find(c=>c.name===r.data.customerName) || local.customer;
    if(items.length) return Object.assign(
      { customer: cust?{id:cust.id,name:cust.name,type:cust.type||"Umum"}:null, items,
        unknown:Array.isArray(r.data.unknown)?r.data.unknown:[],
        note:"Draft AI Nebius — periksa ticket, lalu Bayar F8 bila benar." },
      meta("nebius-live",{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:config().model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}

async function aiInsight(body){
  const started = Date.now();
  const local = localInsight(body);
  const r = await chatJSON({
    system:"Kamu analis UMKM Indonesia. Balas HANYA JSON valid: {\"insights\":[{\"title\":string,\"body\":string}]} maksimal 3, spesifik dari angka yang diberi, jangan mengarang data.",
    user:`Ringkasan: omzet Rp${local.omzet}, transaksi ${local.transactions}, rata-rata Rp${local.average}, terlaris ${JSON.stringify(local.topProducts)}, stok menipis ${JSON.stringify(local.lowStock)}.`
  });
  if(r.ok && Array.isArray(r.data.insights) && r.data.insights.length){
    return Object.assign({}, local, { insights:r.data.insights.slice(0,3).map(x=>({
        title:String(x.title||"Insight"), body:String(x.body||"") })) },
      meta("nebius-live",{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:config().model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}

async function aiParseMaster(body){
  const started = Date.now();
  const local = parseMaster(body.text);
  const r = await chatJSON({
    system:"Parser master kasir Indonesia. Balas HANYA JSON valid: {\"kind\":\"customer\"|\"product\",\"name\":string,\"code\":string,\"type\":string,\"price\":number}. Draft saja.",
    user:String(body.text||"")
  });
  if(r.ok && r.data && r.data.name){
    return Object.assign({ kind:r.data.kind==="product"?"product":"customer",
      name:String(r.data.name), code:String(r.data.code||""), type:String(r.data.type||"Umum"),
      price:Math.max(0,parseInt(r.data.price,10)||0),
      note:"Draft master AI Nebius — periksa 3 field, lalu Simpan bila benar." },
      meta("nebius-live",{ model:r.model, latencyMs:r.latencyMs, usage:r.usage }));
  }
  return Object.assign(local, meta("fallback-lokal",
    { model:config().model, latencyMs:Date.now()-started, reason:r.reason||"unavailable" }));
}

const server = http.createServer(async (req,res)=>{
  const url = new URL(req.url, "http://localhost");
  try{
    if(url.pathname==="/api/health"){
      const cfg = config();
      return sendJSON(res,200,{ ok:true, app:"tillora",
        aiMode: cfg.apiKey ? "nebius-live" : "fallback-lokal",
        model: cfg.model, baseUrl: cfg.baseUrl });
    }
    if(req.method==="POST" && url.pathname.startsWith("/api/ai/")){
      const body = await readBody(req);
      if(url.pathname==="/api/ai/parse-transaction") return sendJSON(res,200,await aiParseTransaction(body));
      if(url.pathname==="/api/ai/insight") return sendJSON(res,200,await aiInsight(body));
      if(url.pathname==="/api/ai/parse-master") return sendJSON(res,200,await aiParseMaster(body));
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
module.exports = { server, aiParseTransaction, aiInsight, aiParseMaster };
