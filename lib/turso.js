"use strict";
/* Tillora — database bersama Turso (libSQL/SQLite) lewat Hrana HTTP.
   Tanpa dependency: POST {TURSO_DATABASE_URL}/v2/pipeline, Bearer token.
   Token hanya di env server (Vercel), tidak pernah dikirim ke browser.
   Tanpa env lengkap: configured=false, app jujur fallback localStorage. */

function tursoConfig(env){
  env = env || process.env;
  let url = String(env.TURSO_DATABASE_URL || "").trim();
  let token = String(env.TURSO_AUTH_TOKEN || "").trim();
  /* URL tempelan dashboard bisa libsql://...?authToken=... — ambil tokennya
     ke header, jangan pernah tampilkan. */
  const q = url.match(/[?&]authToken=([^&]+)/);
  if(q){ if(!token) token = decodeURIComponent(q[1]); url = url.replace(/[?&]authToken=[^&]+/, ""); }
  url = url.replace(/^(libsql|turso|wss):\/\//i, "https://").replace(/^ws:\/\//i, "http://");
  if(url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  url = url.replace(/\/+$/, "");
  const missing = [];
  if(!url) missing.push("TURSO_DATABASE_URL");
  if(!token) missing.push("TURSO_AUTH_TOKEN");
  return { url, token, missing, configured: missing.length === 0 };
}
function dbHealth(env){
  const c = tursoConfig(env);
  return { dbConfigured: c.configured, dbMissing: c.missing,
    dbMode: c.configured ? "turso" : "localStorage" };
}

const enc = v => v == null ? { type: "null" }
  : typeof v === "number" && Number.isInteger(v) ? { type: "integer", value: String(v) }
  : typeof v === "number" ? { type: "float", value: String(v) }
  : { type: "text", value: String(v) };
const dec = v => !v || v.type === "null" ? null
  : v.type === "integer" ? parseInt(v.value, 10)
  : v.type === "float" ? parseFloat(v.value)
  : v.value;

async function pipeline(statements, opts){
  opts = opts || {};
  const cfg = tursoConfig(opts.env);
  if(!cfg.configured){
    const e = new Error("database belum terkonfigurasi"); e.code = "db-not-configured"; e.missing = cfg.missing; throw e;
  }
  const fetchImpl = opts.fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 10000);
  let res;
  try{
    res = await fetchImpl(cfg.url + "/v2/pipeline", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + cfg.token },
      body: JSON.stringify({ requests: [
        ...statements.map(s => ({ type: "execute",
          stmt: { sql: s.sql, args: (s.args || []).map(enc) } })),
        { type: "close" } ] }),
      signal: ctrl.signal });
  }catch(err){
    const e = new Error("database tidak terjangkau"); e.code = "db-unreachable"; throw e;
  }finally{ clearTimeout(timer); }
  if(!res.ok){
    const e = new Error("database menolak request"); e.code = "db-http-" + res.status; throw e;
  }
  const body = await res.json();
  const out = [];
  for(const r of (body.results || []).slice(0, statements.length)){
    if(r.type === "error"){
      const e = new Error("query database gagal"); e.code = "db-sql";
      e.detail = r.error && r.error.message; throw e;
    }
    const result = r.response && r.response.result ? r.response.result : {};
    const cols = (result.cols || []).map(c => c.name);
    out.push({ cols,
      rows: (result.rows || []).map(row => Object.fromEntries(row.map((v, i) => [cols[i], dec(v)]))),
      affected: result.affected_row_count || 0 });
  }
  return out;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS tillora_state (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     version INTEGER NOT NULL DEFAULT 0,
     seq INTEGER NOT NULL DEFAULT 4113,
     updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_products (
     id TEXT PRIMARY KEY, code TEXT, name TEXT, type TEXT,
     price INTEGER, stock INTEGER, data TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_customers (
     id TEXT PRIMARY KEY, code TEXT, name TEXT, type TEXT,
     data TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_transactions (
     id TEXT PRIMARY KEY, date TEXT, customer TEXT, method TEXT,
     total INTEGER, status TEXT, data TEXT NOT NULL, updated_at TEXT)`];

let schemaReadyFor = null;
async function ensureSchema(opts){
  const cfg = tursoConfig(opts && opts.env);
  if(schemaReadyFor === cfg.url) return;
  await pipeline(SCHEMA.map(sql => ({ sql })), opts);
  schemaReadyFor = cfg.url;
}

/* ---------- validasi + sanitasi state dari browser ---------- */
const LIMITS = { products: 500, customers: 1000, transactions: 5000 };
function cleanState(input){
  if(!input || typeof input !== "object") throw bad("state tidak valid");
  const out = {};
  for(const k of Object.keys(LIMITS)){
    if(!Array.isArray(input[k])) throw bad(k + " harus array");
    if(input[k].length > LIMITS[k]) throw bad(k + " terlalu banyak");
    out[k] = input[k].filter(x => x && typeof x === "object")
      .map(x => ({ ...x, id: String(x.id || x.code || "") }))
      .filter(x => x.id);
    /* id dobel: yang terakhir menang, tidak menggandakan baris. */
    out[k] = [...new Map(out[k].map(x => [x.id, x])).values()];
  }
  out.seq = Math.max(4113, parseInt(input.seq, 10) || 4113,
    ...out.transactions.map(x => parseInt(String(x.id).replace(/\D/g, ""), 10) || 0));
  if(JSON.stringify(out).length > 3_500_000) throw bad("state terlalu besar");
  return out;
}
function bad(msg){ const e = new Error(msg); e.code = "bad-state"; return e; }

/* Gabung aman saat dua perangkat menulis dari versi lama yang sama:
   transaksi/pelanggan/menu digabung (union), tidak ada yang hilang.
   Transaksi sama: status void menang. Stok produk: ambil yang lebih
   kecil supaya stok terjual tidak hidup lagi. Hapus master memang
   belum ada di UI (selain urungkan tambah), jadi union aman. */
function mergeStates(server, incoming){
  const union = (a, b, pick) => {
    const m = new Map(a.map(x => [x.id, x]));
    for(const x of b) m.set(x.id, m.has(x.id) ? pick(m.get(x.id), x) : x);
    return [...m.values()];
  };
  return {
    products: union(server.products, incoming.products, (s, i) => ({
      ...i, stock: Math.min(s.stock ?? i.stock ?? 0, i.stock ?? s.stock ?? 0) })),
    customers: union(server.customers, incoming.customers, (s, i) => ({ ...s, ...i })),
    transactions: union(server.transactions, incoming.transactions, (s, i) =>
      i.status === "void" && s.status !== "void" ? i : s),
    seq: Math.max(server.seq || 4113, incoming.seq || 4113) };
}

async function readState(opts){
  await ensureSchema(opts);
  const [meta, products, customers, transactions] = await pipeline([
    { sql: "SELECT version, seq, updated_at FROM tillora_state WHERE id = 1" },
    { sql: "SELECT data FROM tillora_products ORDER BY rowid" },
    { sql: "SELECT data FROM tillora_customers ORDER BY rowid" },
    { sql: "SELECT data FROM tillora_transactions ORDER BY date, id" }], opts);
  if(!meta.rows.length) return { empty: true, version: 0, state: null };
  const parse = rows => rows.map(r => { try{ return JSON.parse(r.data); }catch{ return null; } }).filter(Boolean);
  return { empty: false, version: meta.rows[0].version,
    updatedAt: meta.rows[0].updated_at,
    state: { products: parse(products.rows), customers: parse(customers.rows),
      transactions: parse(transactions.rows), seq: meta.rows[0].seq } };
}

async function writeState(state, version, opts){
  const now = new Date().toISOString();
  const stmts = [
    { sql: `INSERT INTO tillora_state (id, version, seq, updated_at) VALUES (1, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET version = excluded.version,
              seq = excluded.seq, updated_at = excluded.updated_at`,
      args: [version, state.seq, now] },
    { sql: "DELETE FROM tillora_products" },
    { sql: "DELETE FROM tillora_customers" },
    { sql: "DELETE FROM tillora_transactions" }];
  for(const p of state.products) stmts.push({
    sql: `INSERT INTO tillora_products (id, code, name, type, price, stock, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [p.id, p.code || p.id, p.name || "", p.type || "",
      Math.round(p.price || 0), Math.round(p.stock || 0), JSON.stringify(p), now] });
  for(const c of state.customers) stmts.push({
    sql: `INSERT INTO tillora_customers (id, code, name, type, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [c.id, c.code || "", c.name || "", c.type || "Umum", JSON.stringify(c), now] });
  for(const t of state.transactions) stmts.push({
    sql: `INSERT INTO tillora_transactions (id, date, customer, method, total, status, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [t.id, t.date || "", t.customer || "", t.method || "",
      Math.round(t.total || 0), t.status || "lunas", JSON.stringify(t), now] });
  /* Satu pipeline = satu koneksi: BEGIN..COMMIT atomik. */
  await pipeline([{ sql: "BEGIN" }, ...stmts, { sql: "COMMIT" }], opts)
    .catch(async e => { try{ await pipeline([{ sql: "ROLLBACK" }], opts); }catch{} throw e; });
  return { version, updatedAt: now };
}

/* GET state bersama. PUT: baseVersion cocok -> tulis; basi -> gabung
   dengan isi server lalu tulis (konflik aman, tidak menimpa buta). */
async function getSharedState(opts){
  const cfg = tursoConfig(opts && opts.env);
  if(!cfg.configured) return { ok: false, configured: false, missing: cfg.missing };
  const cur = await readState(opts);
  return { ok: true, configured: true, empty: cur.empty,
    version: cur.version, updatedAt: cur.updatedAt || null, state: cur.state };
}
async function putSharedState(body, opts){
  const cfg = tursoConfig(opts && opts.env);
  if(!cfg.configured) return { ok: false, configured: false, missing: cfg.missing };
  const incoming = cleanState(body && body.state);
  const base = parseInt(body && body.baseVersion, 10) || 0;
  for(let attempt = 0; attempt < 2; attempt++){
    const cur = await readState(opts);
    const merged = !cur.empty && base !== cur.version;
    const next = merged ? mergeStates(cur.state, incoming) : incoming;
    const version = cur.version + 1;
    /* Tulis hanya bila versi server belum berubah sejak dibaca:
       cek ulang di dalam transaksi lewat UPDATE bersyarat dulu. */
    if(!cur.empty){
      const guard = await pipeline([{ sql:
        "UPDATE tillora_state SET version = version WHERE id = 1 AND version = ?",
        args: [cur.version] }], opts);
      if(!guard[0].affected) continue; /* ada yang menulis duluan: baca+gabung ulang */
    }
    const saved = await writeState(next, version, opts);
    return { ok: true, configured: true, version: saved.version,
      updatedAt: saved.updatedAt, merged, state: next };
  }
  const e = new Error("konflik versi berulang"); e.code = "db-conflict"; throw e;
}

module.exports = { tursoConfig, dbHealth, pipeline, ensureSchema,
  cleanState, mergeStates, readState, getSharedState, putSharedState, SCHEMA };
