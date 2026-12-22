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
     tombstones TEXT,
     updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_products (
     id TEXT PRIMARY KEY, code TEXT, name TEXT, type TEXT,
     price INTEGER, stock INTEGER, data TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_customers (
     id TEXT PRIMARY KEY, code TEXT, name TEXT, type TEXT,
     data TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_transactions (
     id TEXT PRIMARY KEY, date TEXT, customer TEXT, method TEXT,
     total INTEGER, status TEXT, data TEXT NOT NULL, updated_at TEXT)`,
  /* Foto menu di tabel sendiri: state bersama yang disinkron tiap
     beberapa detik tidak lagi membawa base64 foto di tiap PUT.
     State hanya menyimpan URL /api/product-image?id=...&v=hash. */
  `CREATE TABLE IF NOT EXISTS tillora_product_images (
     product_id TEXT PRIMARY KEY, image TEXT NOT NULL,
     updated_at INTEGER NOT NULL DEFAULT 0)`,
  /* Kunci tebak PIN persisten lintas instance serverless. Kunci baris
     = hash IP+nama / IP (bukan IP/nama mentah), tanpa PIN. */
  /* PIN per kasir yang dikelola pemilik dari app: hanya hash scrypt
     bersalt, PIN plaintext tidak pernah disimpan/dikembalikan. */
  `CREATE TABLE IF NOT EXISTS tillora_cashiers (
     name_key TEXT PRIMARY KEY, name TEXT NOT NULL,
     pin_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cashier',
     active INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL DEFAULT 0,
     updated_at INTEGER NOT NULL DEFAULT 0)`,
  /* Audit log append-only: ganti PIN/hapus pegawai/ubah peran,
     batalkan struk, edit harga/stok menu, harga struk diubah.
     Kode app hanya INSERT + (nanti) SELECT: tidak ada jalur
     UPDATE/DELETE. Pemilik database tetap bisa mengubahnya dari
     luar app — ini jejak operasional, bukan bukti anti-tamper. */
  `CREATE TABLE IF NOT EXISTS tillora_audit_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at INTEGER NOT NULL DEFAULT 0,
     actor TEXT, action TEXT NOT NULL, target TEXT, detail TEXT)`,
  `CREATE TABLE IF NOT EXISTS tillora_login_attempts (
     key TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0,
     first_at INTEGER NOT NULL DEFAULT 0,
     locked_until INTEGER NOT NULL DEFAULT 0,
     lock_level INTEGER NOT NULL DEFAULT 0,
     last_lock_at INTEGER NOT NULL DEFAULT 0,
     updated_at INTEGER NOT NULL DEFAULT 0)`];

let schemaReadyFor = null;
async function ensureSchema(opts){
  const cfg = tursoConfig(opts && opts.env);
  if(schemaReadyFor === cfg.url) return;
  await pipeline(SCHEMA.map(sql => ({ sql })), opts);
  /* DB lama belum punya kolom tombstones: tambah sekali, abaikan bila sudah ada. */
  try{ await pipeline([{ sql: "ALTER TABLE tillora_state ADD COLUMN tombstones TEXT" }], opts); }catch{}
  /* token_version untuk revokasi sesi instan (v37). */
  try{ await pipeline([{ sql: "ALTER TABLE tillora_cashiers ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1" }], opts); }catch{}
  schemaReadyFor = cfg.url;
}

/* ---------- tombstone bertanggal + retensi ----------
   Format baru {id, at}; format lama string id tetap dibaca (at =
   waktu pertama terlihat server, jadi retensinya mulai dari migrasi,
   bukan langsung kedaluwarsa). Retensi 180 hari: sesudah itu
   tombstone dibuang supaya payload sinkron tidak tumbuh selamanya.
   Konsekuensi jujur: perangkat offline >180 hari yang masih
   membawa record terhapus bisa menghidupkannya lagi saat merge —
   batas retensi memang tradeoff itu, bukan janji selamanya.
   Cap 2000/koleksi sesudah prune, yang terbaru dipertahankan. */
const TOMBSTONE_RETENTION_MS = 180 * 24 * 3600 * 1000;
const TOMBSTONE_MAX = 2000;
function normalizeTombstones(input, now){
  const t = now || Date.now();
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  for(const k of ["products", "customers", "transactions"]){
    const byId = new Map();
    for(const raw of Array.isArray(src[k]) ? src[k] : []){
      const id = String((raw && typeof raw === "object" ? raw.id : raw) || "")
        .slice(0, 128);
      if(!id) continue;
      let at = raw && typeof raw === "object" ? Date.parse(raw.at) : NaN;
      if(!Number.isFinite(at) || at > t + 5 * 60 * 1000) at = t;
      const prev = byId.get(id);
      if(!prev || at > prev) byId.set(id, at);
    }
    out[k] = [...byId.entries()]
      .filter(([, at]) => t - at <= TOMBSTONE_RETENTION_MS)
      .sort((a, b) => a[1] - b[1])
      .slice(-TOMBSTONE_MAX)
      .map(([id, at]) => ({ id, at: new Date(at).toISOString() }));
  }
  return out;
}
const tombstoneIds = list => new Set((list || [])
  .map(x => String((x && typeof x === "object" ? x.id : x) || "")));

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
  out.tombstones = normalizeTombstones(input.tombstones);
  for(const k of Object.keys(LIMITS)){
    const dead = tombstoneIds(out.tombstones[k]);
    out[k] = out[k].filter(x => !dead.has(x.id));
  }
  /* Foto menu data URI dibatasi keras: foto besar tidak boleh
     membengkakkan state bersama yang disinkron terus-menerus.
     Client mengompres ke <=320px; yang lebih besar dibuang jujur. */
  for(const prod of out.products){
    if(typeof prod.image === "string" && prod.image.startsWith("data:")){
      if(!/^data:image\/(jpeg|png|webp);base64,/.test(prod.image) ||
         prod.image.length > 120000) prod.image = "";
    } else if(prod.image && !/^(assets\/|api\/product-image\?)/.test(prod.image)){
      /* URL gambar asing tidak disimpan: hanya aset bawaan, foto
         unggahan (data:, dipindah ke tabel foto), atau URL foto
         server sendiri. */
      prod.image = "";
    }
  }
  for(const t of out.transactions){
    if(t.items != null && !Array.isArray(t.items)) throw bad("items transaksi tidak valid");
    for(const i of t.items || []){
      const qty = Number(i && i.qty);
      /* Qty wajib integer positif: 0/negatif/desimal ditolak,
         bukan dibulatkan diam-diam. */
      if(!Number.isInteger(qty) || qty <= 0 || qty > 10000)
        throw bad("qty transaksi tidak valid");
    }
    if(t.total != null && (!Number.isFinite(Number(t.total)) || Number(t.total) < 0))
      throw bad("total transaksi tidak valid");
    if(t.method != null && !["Tunai","QRIS","Transfer"].includes(t.method))
      throw bad("metode bayar tidak valid");
  }
  /* Cap + clamp: string raksasa, angka negatif/absurd, dan cap waktu
     masa depan (jam perangkat salah / sengaja) tidak boleh menang
     merge selamanya atau membengkakkan state bersama. */
  const nowMs = Date.now(), capStr = (v, n) =>
    typeof v === "string" ? v.slice(0, n || 200) : v;
  for(const k of Object.keys(LIMITS)) for(const x of out[k]){
    for(const f of ["name","code","type","customer","method","status","voidReason","address","note"])
      if(f in x) x[f] = capStr(x[f]);
    for(const f of ["_updatedAt","_stockUpdatedAt"]){
      const t = Date.parse(x[f]);
      if(t && t > nowMs + 5 * 60 * 1000) x[f] = new Date(nowMs).toISOString();
    }
  }
  for(const prod of out.products){
    if(prod.price != null && (!Number.isFinite(Number(prod.price)) ||
       Number(prod.price) < 0 || Number(prod.price) > 1e9))
      throw bad("harga produk tidak valid");
    if(prod.stock != null && (!Number.isFinite(Number(prod.stock)) ||
       Number(prod.stock) < 0 || Number(prod.stock) > 1e6))
      throw bad("stok produk tidak valid");
  }
  for(const t of out.transactions){
    if((t.items || []).length > 100) throw bad("items transaksi terlalu banyak");
    for(const i of t.items || []){
      if(Number(i.qty) > 1000) throw bad("qty transaksi tidak valid");
      if(i.price != null && (!Number.isFinite(Number(i.price)) ||
         Number(i.price) < 0 || Number(i.price) > 1e9))
        throw bad("harga item tidak valid");
      i.name = capStr(i.name); i.code = capStr(i.code, 64);
    }
    if(t.total != null && Number(t.total) > 1e12)
      throw bad("total transaksi tidak valid");
    const dt = Date.parse(t.date);
    if(dt && dt > nowMs + 24 * 3600 * 1000)
      t.date = new Date(nowMs).toISOString();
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
  /* Pemenang merge ditentukan cap SERVER, bukan jam perangkat
     (v38): record yang pernah diterima server membawa _serverSeq
     (versi state saat terakhir berubah). Edit lokal membawa
     _baseServerSeq = seq yang jadi dasar editnya; kalau server
     sudah maju melewati basis itu, server menang walau jam HP
     pengedit miring ke masa depan. Tanpa cap (data lama): cap
     waktu client di-clamp ke sekarang, seri = server menang. */
  const stamp = x => Math.min(Date.parse(x && x._updatedAt) || 0,
    Date.now());
  const seqOf = x => Number.isInteger(x && x._serverSeq)
    ? x._serverSeq : null;
  const newer = (s, i) => {
    const ss = seqOf(s), is = seqOf(i);
    const base = Number.isInteger(i && i._baseServerSeq)
      ? i._baseServerSeq : null;
    if(ss != null && base != null) return base >= ss ? i : s;
    if(ss != null && is != null) return is > ss ? i : s;
    if(ss != null && is == null && base == null){
      const serverAt = Date.parse(s._serverUpdatedAt) || 0;
      return stamp(i) > serverAt ? i : s;
    }
    return stamp(i) > stamp(s) ? i : s;
  };
  const union = (a, b, pick) => {
    const m = new Map(a.map(x => [x.id, x]));
    for(const x of b) m.set(x.id, m.has(x.id) ? pick(m.get(x.id), x) : x);
    return [...m.values()];
  };
  const tombstones = normalizeTombstones({
    products: [...(server.tombstones?.products || []),
      ...(incoming.tombstones?.products || [])],
    customers: [...(server.tombstones?.customers || []),
      ...(incoming.tombstones?.customers || [])],
    transactions: [...(server.tombstones?.transactions || []),
      ...(incoming.tombstones?.transactions || [])] });
  const alive = (k, rows) => {
    const dead = tombstoneIds(tombstones[k]);
    return rows.filter(x => !dead.has(x.id));
  };
  /* Salinan lokal teredaksi (tanpa HP/alamat/foto) yang menang merge
     tidak boleh menghapus field kontak server: field kosong diisi
     dari salinan satunya. */
  const fillMissing = (win, lose) => {
    const out = { ...win };
    for(const f of ["code", "phone", "hp", "email", "address", "note", "image"])
      if(!out[f] && lose && lose[f]) out[f] = lose[f];
    return out;
  };
  const stockStamp = x => Math.min(
    Date.parse(x && (x._stockUpdatedAt || x._updatedAt)) || 0, Date.now());
  const stockSeqOf = x => Number.isInteger(x && x._stockServerSeq)
    ? x._stockServerSeq : null;
  /* Stok: aturan cap server yang sama; seri/tidak jelas = terkecil
     (stok terjual tidak hidup lagi). */
  const stockWinner = (s, i) => {
    const ss = stockSeqOf(s), is = stockSeqOf(i);
    const base = Number.isInteger(i && i._baseStockServerSeq)
      ? i._baseStockServerSeq : null;
    if(ss != null && base != null) return base >= ss ? i : s;
    if(ss != null && is != null) return is > ss ? i : s;
    if(stockStamp(i) > stockStamp(s)) return i;
    if(stockStamp(s) > stockStamp(i)) return s;
    return null;
  };
  return {
    /* Nama/harga dari record lebih baru; STOK dari perubahan stok
       terbaru (_stockUpdatedAt) — edit nama basi tidak menghidupkan
       stok yang sudah terjual. Timestamp stok sama: stok terkecil. */
    products: alive("products", union(server.products, incoming.products, (s, i) => {
      const base = newer(s, i);
      const sw = stockWinner(s, i);
      const stock = sw ? sw.stock
        : Math.min(s.stock ?? i.stock ?? 0, i.stock ?? s.stock ?? 0);
      return { ...fillMissing(base, base === s ? i : s), stock,
        _stockUpdatedAt: sw ? sw._stockUpdatedAt
          : (stockStamp(i) > stockStamp(s)
            ? i._stockUpdatedAt : s._stockUpdatedAt),
        _stockServerSeq: sw ? sw._stockServerSeq
          : (stockSeqOf(s) ?? stockSeqOf(i)) };
    })),
    customers: alive("customers", union(server.customers, incoming.customers,
      (s, i) => { const win = newer(s, i);
        return fillMissing(win, win === s ? i : s); })),
    /* Void SELALU menang, seberapa pun baru salinan lunas basi:
       pembatalan tidak boleh hidup lagi karena perangkat lama. */
    transactions: alive("transactions", union(server.transactions, incoming.transactions, (s, i) =>
      s.status === "void" && i.status !== "void" ? s
      : i.status === "void" && s.status !== "void" ? i
      : newer(s, i))),
    tombstones,
    seq: Math.max(server.seq || 4113, incoming.seq || 4113) };
}

async function readState(opts){
  await ensureSchema(opts);
  const [meta, products, customers, transactions] = await pipeline([
    { sql: "SELECT version, seq, tombstones, updated_at FROM tillora_state WHERE id = 1" },
    { sql: "SELECT data FROM tillora_products ORDER BY rowid" },
    { sql: "SELECT data FROM tillora_customers ORDER BY rowid" },
    { sql: "SELECT data FROM tillora_transactions ORDER BY date, id" }], opts);
  if(!meta.rows.length) return { empty: true, version: 0, state: null };
  const parse = rows => rows.map(r => { try{ return JSON.parse(r.data); }catch{ return null; } }).filter(Boolean);
  return { empty: false, version: meta.rows[0].version,
    updatedAt: meta.rows[0].updated_at,
    state: { products: parse(products.rows), customers: parse(customers.rows),
      transactions: parse(transactions.rows), seq: meta.rows[0].seq,
      /* Prune retensi juga saat baca: client menerima daftar bersih
         dan PUT berikutnya menyimpan bentuk bersih itu. */
      tombstones: normalizeTombstones((() => {
        try{ return JSON.parse(meta.rows[0].tombstones || "{}"); }
        catch{ return {}; } })()) } };
}

async function writeState(state, version, opts, images, audit, expectedVersion){
  const now = new Date().toISOString();
  /* Klaim versi atomik dilakukan putSharedState SEBELUM writeState
     (UPDATE/INSERT ... WHERE version=expected, affected dicek).
     Pipeline execute Hrana tidak menghentikan statement sesudah
     CHECK gagal, jadi CAS temp-table di sini tidak aman (N-F1). */
  const stmts = [
    { sql: `INSERT INTO tillora_state (id, version, seq, tombstones, updated_at) VALUES (1, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET version = excluded.version,
              seq = excluded.seq, tombstones = excluded.tombstones,
              updated_at = excluded.updated_at`,
      args: [version, state.seq, JSON.stringify(state.tombstones || {}), now] },
    { sql: "DELETE FROM tillora_products" },
    { sql: "DELETE FROM tillora_customers" },
    { sql: "DELETE FROM tillora_transactions" }];
  for(const p of state.products) stmts.push({
    sql: `INSERT INTO tillora_products (id, code, name, type, price, stock, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [p.id, p.code || p.id, p.name || "", p.type || "",
      Math.round(p.price || 0), p.stock == null ? null : Math.round(p.stock), JSON.stringify(p), now] });
  for(const c of state.customers) stmts.push({
    sql: `INSERT INTO tillora_customers (id, code, name, type, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [c.id, c.code || "", c.name || "", c.type || "Umum", JSON.stringify(c), now] });
  for(const t of state.transactions) stmts.push({
    sql: `INSERT INTO tillora_transactions (id, date, customer, method, total, status, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [t.id, t.date || "", t.customer || "", t.method || "",
      Math.round(t.total || 0), t.status || "lunas", JSON.stringify(t), now] });
  /* Foto unggahan baru/berubah masuk tabel foto (bukan state).
     Baris foto lama yang tidak dirujuk produk mana pun dibersihkan
     sesudah 180 hari (undo hapus menu masih bisa memulihkan foto). */
  for(const [productId, image] of Object.entries(images || {}))
    stmts.push({ sql: `INSERT INTO tillora_product_images
        (product_id, image, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(product_id) DO UPDATE SET image = excluded.image,
          updated_at = excluded.updated_at`,
      args: [productId, image, Date.now()] });
  for(const a of audit || [])
    stmts.push({ sql: `INSERT INTO tillora_audit_log
        (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)`,
      args: [Date.now(), a.actor || null, a.action,
        a.target || null,
        a.detail ? JSON.stringify(a.detail).slice(0, 500) : null] });
  stmts.push({ sql: "DELETE FROM tillora_product_images " +
      "WHERE updated_at < ? AND product_id NOT IN " +
      "(SELECT id FROM tillora_products)",
    args: [Date.now() - TOMBSTONE_RETENTION_MS] });
  /* Satu pipeline = satu koneksi: BEGIN..COMMIT atomik. */
  await pipeline([{ sql: "BEGIN" }, ...stmts, { sql: "COMMIT" }], opts)
    .catch(async e => { try{ await pipeline([{ sql: "ROLLBACK" }], opts); }catch{} throw e; });
  return { version, updatedAt: now };
}

/* Nomor struk resmi dari server, per hari WIB: INV-20261222-0007.
   ID client (INV-<seq>-<acak>) tetap kunci internal/idempotency,
   tapi nomor yang dicetak/dilihat pelanggan diterbitkan server
   berurutan per hari, jadi dua perangkat offline tidak bisa
   memakai nomor resmi yang sama. */
const wibDayFmt = new Intl.DateTimeFormat("en-CA",
  { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit",
    day: "2-digit" });
function wibDayKey(date){
  const p = Object.fromEntries(wibDayFmt.formatToParts(
    date instanceof Date ? date : new Date(date))
    .map(x => [x.type, x.value]));
  return p.year + p.month + p.day;
}
const productImageUrl = (id, image) => "api/product-image?id=" +
  encodeURIComponent(id) + "&v=" +
  require("node:crypto").createHash("sha256").update(image)
    .digest("hex").slice(0, 12);

/* GET state bersama. PUT: baseVersion cocok -> tulis; basi -> 409
   + state server, client menggabung lokal lalu menulis ulang. */
async function getSharedState(opts){
  const cfg = tursoConfig(opts && opts.env);
  if(!cfg.configured) return { ok: false, configured: false };
  const cur = await readState(opts);
  return { ok: true, configured: true, empty: cur.empty,
    version: cur.version, updatedAt: cur.updatedAt || null, state: cur.state };
}
async function putSharedState(body, opts){
  const cfg = tursoConfig(opts && opts.env);
  if(!cfg.configured) return { ok: false, configured: false };
  const incoming = cleanState(body && body.state);
  const base = parseInt(body && body.baseVersion, 10) || 0;
  /* Identitas kasir dari SESI server, bukan field bebas client:
     struk baru + pembatalan dicap nama sesi yang login. */
  const actor = opts && opts.actor && opts.actor.user
    ? { user: String(opts.actor.user).slice(0, 60),
        role: opts.actor.role === "owner" ? "owner" : "cashier" }
    : null;
  const requireOwnerVoid = !!(opts && opts.requireOwnerVoid);
  /* Foto data URI dipindah keluar state: disimpan di tabel foto,
     state hanya membawa URL-nya. PUT berikutnya dari client cukup
     mengirim URL pendek itu, bukan base64 lagi. */
  const images = {};
  for(const prod of incoming.products){
    if(typeof prod.image === "string" && prod.image.startsWith("data:")){
      images[prod.id] = prod.image;
      prod.image = productImageUrl(prod.id, prod.image);
    }
  }
  for(let attempt = 0; attempt < 2; attempt++){
    const cur = await readState(opts);
    /* Tulis basi DITOLAK (409), tidak digabung diam-diam di server:
       perangkat wajib menarik data segar, menggabung lokal dengan
       aturan tombstone/void-menang, lalu menulis dari versi terbaru.
       State server ikut dikirim supaya client bisa menggabung. */
    if(!cur.empty && base !== cur.version)
      return { ok: false, configured: true, conflict: true,
        reason: "stale-version", version: cur.version,
        updatedAt: cur.updatedAt || null, state: cur.state,
        error: "Data di server sudah berubah. Tarik data segar dulu, lalu simpan lagi." };
    const next = incoming;
    const warnings = [];
    const audit = [];
    const auditAs = (action, target, detail) => audit.push(
      { actor: actor ? actor.user : null, action, target, detail });
    if(!cur.empty){
      /* Anti-wipe + transaksi immutable: PUT state utuh dari kasir
         mana pun tidak boleh menghapus riwayat. Record lama yang
         hilang tanpa tombstone dipulihkan dari server; transaksi
         lama hanya boleh berubah lunas -> void (alasan batal),
         isi/total/items tidak bisa diubah atau di-un-void. */
      /* RBAC menu (ada owner terdaftar): kasir biasa tidak boleh
         menghapus menu lama atau mengubah harga menu lama — dua
         jalur fraud paling gampang. Tambah menu, restok, dan edit
         nama/stok tetap tugas kasir (stok manual masuk audit log).
         Owner yang login di halaman kasir tetap boleh. */
      const cashierLocked = requireOwnerVoid && actor &&
        actor.role !== "owner";
      if(cashierLocked){
        const serverIds = new Set(cur.state.products.map(x => x.id));
        const before = (next.tombstones.products || []).length;
        next.tombstones.products = (next.tombstones.products || [])
          .filter(x => !serverIds.has(
            String(x && typeof x === "object" ? x.id : x)));
        if(next.tombstones.products.length !== before){
          warnings.push({ type: "menu-delete-denied" });
          auditAs("menu-delete-denied", null, null);
        }
      }
      for(const k of ["products", "customers"]){
        const have = new Set(next[k].map(x => x.id));
        const dead = tombstoneIds(next.tombstones[k]);
        for(const old of cur.state[k])
          if(!have.has(old.id) && !dead.has(old.id)){
            next[k].push(old);
            warnings.push({ type: "master-preserved", kind: k, id: old.id });
          }
        /* Snapshot lokal teredaksi yang ter-push (client lama/bug)
           tidak boleh menghapus HP/alamat/foto di server: field
           kosong diisi dari record server yang sama. Mengosongkan
           kontak secara sengaja lewat UI memang belum ada jalannya. */
        const oldById = new Map(cur.state[k].map(x => [x.id, x]));
        for(const rec of next[k]){
          const old = oldById.get(rec.id);
          if(!old) continue;
          for(const f of ["code", "phone", "hp", "email", "address", "note", "image"])
            if(!rec[f] && old[f]) rec[f] = old[f];
          if(k === "products" && cashierLocked && rec.code !== old.code){
            warnings.push({ type: "code-denied", id: rec.id });
            auditAs("menu-code-denied", old.code || rec.id,
              { attempted: rec.code || null });
            rec.code = old.code;
          }
          if(k === "products" &&
             Math.round(rec.price || 0) !== Math.round(old.price || 0)){
            if(cashierLocked){
              warnings.push({ type: "price-denied", id: rec.id,
                code: rec.code || rec.id });
              auditAs("menu-price-denied", rec.code || rec.id,
                { from: Math.round(old.price || 0),
                  attempted: Math.round(rec.price || 0) });
              rec.price = old.price;
            } else {
              auditAs("menu-price-edit", rec.code || rec.id,
                { from: Math.round(old.price || 0),
                  to: Math.round(rec.price || 0) });
            }
          }
        }
      }
      const VOID_FIELDS = ["status","voidReason","voidBy","voidAt",
        "stockRestored","_updatedAt"];
      const coreOf = t => JSON.stringify(Object.fromEntries(
        Object.entries(t).filter(([f]) => !VOID_FIELDS.includes(f) &&
          f !== "stockConflict" && f !== "serverSeq" &&
          f !== "_serverSeq" && f !== "_serverUpdatedAt" &&
          f !== "_baseServerSeq" && f !== "_stockServerSeq" &&
          f !== "_baseStockServerSeq" &&
          f !== "receiptNo" && f !== "cashier" && f !== "user")
        .sort(([a],[b]) => a.localeCompare(b))));
      const incTx = new Map(next.transactions.map(t => [t.id, t]));
      next.tombstones.transactions = (next.tombstones.transactions || [])
        .filter(x => !cur.state.transactions.some(t => t.id === x.id));
      for(const old of cur.state.transactions){
        const inc = incTx.get(old.id);
        if(!inc){
          next.transactions.push(old);
          warnings.push({ type: "transaction-preserved", id: old.id });
          continue;
        }
        const voiding = old.status !== "void" && inc.status === "void";
        const restoreOld = () => {
          for(const k of Object.keys(inc)) delete inc[k];
          Object.assign(inc, structuredClone(old));
        };
        if(voiding && requireOwnerVoid &&
           (!actor || actor.role !== "owner")){
          /* Kasir tidak bisa void: pulihkan struk utuh (field void
             sisa dibuang) + tarik kenaikan stok dari old.items,
             walau client tidak menyetel stockRestored. Kenaikan
             dibatasi selisih terhadap stok server. */
          for(const i of old.items || []){
            const prod = next.products.find(x =>
              String(x.code || x.id) === String(i.code || i.id));
            const oldProd = cur.state.products.find(x =>
              String(x.code || x.id) === String(i.code || i.id));
            if(prod && oldProd && Number(prod.stock) > Number(oldProd.stock))
              prod.stock = Math.max(Number(oldProd.stock) || 0,
                (Number(prod.stock) || 0) - (Number(i.qty) || 0));
          }
          restoreOld();
          warnings.push({ type: "void-denied", id: old.id });
          auditAs("void-denied", old.receiptNo || old.id, { total: old.total });
        } else if(coreOf(old) !== coreOf(inc) ||
           (old.status === "void" && inc.status !== "void") ||
           (!voiding && inc.status !== old.status)){
          restoreOld();
          warnings.push({ type: "transaction-immutable", id: old.id });
        } else if(old.status === "void"){
          /* Struk void final: field void terkunci dari server. */
          for(const f of VOID_FIELDS)
            if(old[f] !== undefined) inc[f] = old[f]; else delete inc[f];
          if(old.receiptNo) inc.receiptNo = old.receiptNo;
          if(old.cashier) inc.cashier = old.cashier;
          if(old.user) inc.user = old.user;
        } else {
          if(!voiding)
            for(const f of ["voidReason","voidBy","voidAt","stockRestored"])
              delete inc[f];
          if(old.stockConflict) inc.stockConflict = true;
          if(old.receiptNo) inc.receiptNo = old.receiptNo;
          /* Nama kasir lama tidak bisa diganti dari client; snapshot
             teredaksi yang kosong diisi lagi dari server. */
          if(old.cashier) inc.cashier = old.cashier;
          if(old.user) inc.user = old.user;
          /* voidBy dari sesi server, bukan ketikan client. */
          if(old.stockConflict) inc.stockConflict = true;
          if(voiding && actor) inc.voidBy = actor.user;
          if(voiding) auditAs("receipt-void", old.receiptNo || old.id,
            { total: old.total, reason: inc.voidReason || null });
        }
      }
      /* Idempotency: transaksi yang sama (id / idempotencyKey) yang
         terkirim ulang tidak menggandakan struk. */
      const seenKeys = new Map();
      for(const t of cur.state.transactions){
        seenKeys.set(t.id, t);
        if(t.idempotencyKey) seenKeys.set("key:" + t.idempotencyKey, t);
      }
      const serverStock = new Map(cur.state.products.map(
        x => [String(x.code || x.id), x.stock ?? 0]));
      /* Counter nomor struk per hari WIB dari struk yang sudah
         diterbitkan server. */
      const receiptCount = new Map();
      for(const t of cur.state.transactions){
        const m = /^INV-(\d{8})-(\d+)$/.exec(t.receiptNo || "");
        if(m) receiptCount.set(m[1],
          Math.max(receiptCount.get(m[1]) || 0, parseInt(m[2], 10)));
      }
      const kept = [];
      for(const t of next.transactions){
        const dupe = seenKeys.get(t.id) ||
          (t.idempotencyKey && seenKeys.get("key:" + t.idempotencyKey));
        if(dupe && dupe.id !== t.id){
          warnings.push({ type: "duplicate-receipt", id: t.id,
            keptId: dupe.id });
          continue; /* salinan dobel dibuang, struk asli tetap */
        }
        if(!dupe){
          /* Struk baru: nomor urut server + validasi stok server.
             Jual melebihi stok server tidak diam-diam lolos: transaksi
             tetap tercatat (uang sudah diterima) tapi ditandai
             stockConflict dan dilaporkan ke kasir. */
          next.seq = Math.max(next.seq, cur.state.seq || 4113) + 1;
          t.serverSeq = next.seq;
          /* Kasir dari sesi server + nomor struk resmi per hari. */
          if(actor){ t.cashier = actor.user; t.user = actor.user; }
          /* Checkout tidak percaya nominal client: item digabung
             per kode, nama+harga master dari katalog server,
             subtotal/diskon member/total/kembalian dihitung ulang.
             Harga draft yang memang diubah kasir (fitur "Harga
             diubah" di struk) dipertahankan TAPI dicatat edited +
             masterPrice server + audit — aritmetikanya tidak bisa
             dipalsukan, selisihnya tidak bisa disembunyikan. */
          {
            const catalog = new Map();
            for(const prod of next.products)
              catalog.set(String(prod.code || prod.id), prod);
            for(const prod of cur.state.products)
              catalog.set(String(prod.code || prod.id), prod);
            const mergedItems = new Map();
            for(const i of t.items || []){
              const code = String(i.code || "");
              const prev = mergedItems.get(code);
              if(prev) prev.qty += Number(i.qty);
              else mergedItems.set(code, { ...i, code,
                qty: Number(i.qty) });
            }
            t.items = [...mergedItems.values()];
            let subtotal = 0;
            for(const i of t.items){
              const prod = catalog.get(i.code);
              i.price = Math.round(Number(i.price) || 0);
              if(prod){
                i.name = prod.name;
                i.masterPrice = Math.round(prod.price || 0);
                i.edited = i.price !== i.masterPrice;
                if(i.edited && cashierLocked){
                  warnings.push({ type:"receipt-price-denied", id:t.id, code:i.code });
                  auditAs("receipt-price-denied", t.id,
                    { code:i.code, masterPrice:i.masterPrice, attempted:i.price });
                  i.price = i.masterPrice; i.edited = false;
                } else if(i.edited) auditAs("receipt-price-edit", t.id,
                  { code: i.code, masterPrice: i.masterPrice,
                    chargedPrice: i.price, qty: i.qty });
              } else {
                warnings.push({ type: "unknown-sku", id: t.id,
                  code: i.code });
                i.price = 0; i.edited = false;
              }
              subtotal += i.qty * i.price;
            }
            const cust = (t.customerId &&
                cur.state.customers.find(c => c.id === t.customerId)) ||
              cur.state.customers.find(c => c.name === t.customer);
            const discount = cust && cust.type === "Member"
              ? Math.round(subtotal * 0.05) : 0;
            if(Math.round(t.subtotal || 0) !== subtotal ||
               Math.round(t.discount || 0) !== discount ||
               Math.round(t.total || 0) !== subtotal - discount)
              warnings.push({ type: "total-recomputed", id: t.id,
                total: subtotal - discount });
            t.subtotal = subtotal; t.discount = discount;
            t.total = subtotal - discount;
            if(t.method === "Tunai" && Number(t.cash) > 0)
              t.change = Math.max(0, Math.round(t.cash) - t.total);
          }
          const day = wibDayKey(t.date || Date.now());
          const n = (receiptCount.get(day) || 0) + 1;
          receiptCount.set(day, n);
          t.receiptNo = "INV-" + day + "-" + String(n).padStart(4, "0");
          if(t.status !== "void"){
            for(const i of t.items || []){
              const avail = serverStock.get(String(i.code));
              if(avail == null) continue;
              /* Kumulatif: beberapa struk baru dalam satu PUT tidak
                 boleh masing-masing lolos di bawah stok yang sama. */
              if(Number(i.qty) > avail){
                t.stockConflict = true;
                warnings.push({ type: "stock-conflict", id: t.id,
                  code: i.code, qty: Number(i.qty), stock: avail });
              }
              serverStock.set(String(i.code),
                Math.max(0, avail - Number(i.qty)));
            }
          }
        } else {
          if(dupe.serverSeq && !t.serverSeq) t.serverSeq = dupe.serverSeq;
          if(dupe.receiptNo && !t.receiptNo) t.receiptNo = dupe.receiptNo;
        }
        kept.push(t);
      }
      next.transactions = kept;
      /* Audit stok manual: selisih stok yang tidak dijelaskan
         penjualan struk baru / restock batal yang diterima =
         edit stok manual (restok/koreksi), dicatat per aktor. */
      {
        const explained = new Map();
        const bump = (code, d) => explained.set(String(code),
          (explained.get(String(code)) || 0) + d);
        const serverTxIds = new Set(cur.state.transactions.map(x => x.id));
        for(const t of next.transactions){
          if(!serverTxIds.has(t.id) && t.status !== "void")
            for(const i of t.items || []) bump(i.code, -Number(i.qty));
        }
        for(const old of cur.state.transactions){
          const inc = next.transactions.find(x => x.id === old.id);
          if(inc && old.status !== "void" && inc.status === "void" &&
             inc.stockRestored && !old.stockRestored)
            for(const i of inc.items || []) bump(i.code, Number(i.qty));
        }
        const oldProd = new Map(cur.state.products.map(
          x => [String(x.code || x.id), x]));
        for(const prod of next.products){
          const old = oldProd.get(String(prod.code || prod.id));
          if(!old) continue;
          const expected = Math.max(0, (old.stock ?? 0) +
            (explained.get(String(prod.code || prod.id)) || 0));
          if(prod.stock == null || old.stock == null) continue;
          const actual = Math.max(0, Math.round(prod.stock));
          if(actual !== expected)
            auditAs("menu-stock-edit", prod.code || prod.id,
              { from: old.stock ?? 0, expected, to: actual });
        }
      }
      next.seq = Math.max(next.seq, cur.state.seq || 4113);
      /* Stok tidak pernah negatif di server. */
      for(const prod of next.products)
        if(prod.stock != null) prod.stock = Math.max(0, Math.round(prod.stock));
    }
    const version = cur.version + 1;
    {
      const guard = cur.empty
        ? await pipeline([{ sql:
            "INSERT INTO tillora_state (id, version, seq, tombstones, updated_at) VALUES (1, ?, ?, ?, ?) " +
            "ON CONFLICT(id) DO NOTHING", args: [1, next.seq || 4113, "{}", new Date().toISOString()] }], opts)
        : await pipeline([{ sql:
            "UPDATE tillora_state SET version = version + 1 WHERE id = 1 AND version = ?",
            args: [cur.version] }], opts);
      if(!guard[0].affected) continue;
    }
    /* Toast client menampilkan warning pertama: yang paling
       penting (konflik stok/penolakan) di depan. */
    const warnRank = { "stock-conflict": 0, "void-denied": 1,
      "price-denied": 2, "menu-delete-denied": 3,
      "duplicate-receipt": 4, "total-recomputed": 5 };
    warnings.sort((x, y) => (warnRank[x.type] ?? 9) -
      (warnRank[y.type] ?? 9));
    /* Cap server (v38): record baru/berubah dicap _serverSeq =
       versi state ini + _serverUpdatedAt jam server. Record tak
       berubah capnya dipulihkan dari server (client tidak bisa
       memalsukan/menghapus cap). Merge berikutnya memakai cap
       ini, bukan jam perangkat. */
    {
      const nowIso = new Date().toISOString();
      const strip = r => JSON.stringify(Object.fromEntries(
        Object.entries(r).filter(([f]) =>
          !["_serverSeq", "_serverUpdatedAt", "_baseServerSeq",
            "_stockServerSeq", "_baseStockServerSeq"].includes(f))));
      for(const k of ["products", "customers", "transactions"]){
        const oldById = new Map((cur.empty ? [] : cur.state[k])
          .map(x => [x.id, x]));
        for(const rec of next[k]){
          const old = oldById.get(rec.id);
          if(old && strip(old) === strip(rec)){
            if(old._serverSeq != null) rec._serverSeq = old._serverSeq;
            else delete rec._serverSeq;
            if(old._serverUpdatedAt) rec._serverUpdatedAt = old._serverUpdatedAt;
            else delete rec._serverUpdatedAt;
            if(old._stockServerSeq != null)
              rec._stockServerSeq = old._stockServerSeq;
            else delete rec._stockServerSeq;
          } else {
            rec._serverSeq = version;
            rec._serverUpdatedAt = nowIso;
            if(k === "products" &&
               (!old || Math.round(old.stock || 0) !==
                 Math.round(rec.stock || 0)))
              rec._stockServerSeq = version;
            else if(old && old._stockServerSeq != null)
              rec._stockServerSeq = old._stockServerSeq;
          }
          delete rec._baseServerSeq;
          delete rec._baseStockServerSeq;
        }
      }
    }
    let saved;
    try{ saved = await writeState(next, version, opts, images, audit, cur.version); }
    catch(e){ if(attempt === 0 && e.code === "db-sql") continue; throw e; }
    return { ok: true, configured: true, version: saved.version,
      updatedAt: saved.updatedAt, merged: false, warnings, state: next };
  }
  const e = new Error("konflik versi berulang"); e.code = "db-conflict"; throw e;
}

/* ---------- kunci tebak PIN persisten (Turso) ----------
   In-memory saja reset tiap instance serverless baru, jadi penyerang
   bisa dapat jatah 8 tebakan per instance. Di sini hitungan yang
   sama (state machine lib/auth.js) disimpan di Turso: kunci berlaku
   lintas instance + cold start. Kunci baris di-hash, PIN tidak
   pernah disimpan. DB tidak terkonfigurasi / tidak terjangkau ->
   caller jatuh ke rem in-memory (login kasir benar tidak ikut mati
   karena DB rate-limit gangguan; itu tradeoff ketersediaan). */
const crypto = require("node:crypto");
const auth = require("./auth");
/* Baris persisten: akun (tanpa IP), IP, dan toko — semua di-hash,
   IP/nama mentah tidak disimpan. Baris lama v1 (hash IP+nama)
   tetap dibaca sekali sebagai state akun supaya kunci yang sedang
   aktif saat deploy v35 tidak reset; sesudah login benar baris
   lama ikut dihapus. Kolom locked_until = kunci keras untuk baris
   akun, akhir jendela rem lunak (softUntil) untuk baris IP/toko. */
const loginRowKey = raw => crypto.createHash("sha256")
  .update("tillora-login-v2|" + raw).digest("hex");
const legacyLoginRowKey = (ip, user) => crypto.createHash("sha256")
  .update("tillora-login-v1|" + auth.loginKey(ip, user)).digest("hex");
function loginRowKeys(ip, user){
  return [loginRowKey(auth.accountKey(user)),
    loginRowKey(auth.ipKey(ip)), loginRowKey(auth.networkKey(ip)),
    legacyLoginRowKey(ip, user)];
}
async function readLoginRows(ip, user, opts){
  await ensureSchema(opts);
  const keys = loginRowKeys(ip, user);
  const [r] = await pipeline([{ sql:
    "SELECT key, count, first_at, locked_until, lock_level, last_lock_at " +
    "FROM tillora_login_attempts WHERE key IN (?, ?, ?, ?)",
    args: keys }], opts);
  const byKey = new Map(r.rows.map(row => [row.key, {
    count: row.count || 0, first: row.first_at || 0,
    lockedUntil: row.locked_until || 0, softUntil: row.locked_until || 0,
    lockLevel: row.lock_level || 0,
    lastLockAt: row.last_lock_at || 0 }]));
  const rows = keys.map(k => byKey.get(k) || null);
  /* Migrasi: state akun = yang paling berat antara baris akun baru
     dan baris lama IP+nama (kunci aktif lama tidak hilang). */
  if(rows[3] && (!rows[0] ||
     (rows[3].lockedUntil || 0) > (rows[0].lockedUntil || 0) ||
     (rows[3].count || 0) > (rows[0].count || 0)))
    rows[0] = rows[3];
  return rows.slice(0, 3);
}
async function persistentLoginLock(ip, user, opts){
  if(!tursoConfig(opts && opts.env).configured) return null;
  const now = (opts && opts.now) || Date.now();
  const rows = await readLoginRows(ip, user, opts);
  return auth.combineLoginInfos(rows[0], rows[1], rows[2], now);
}
async function recordPersistentLoginFail(ip, user, opts){
  if(!tursoConfig(opts && opts.env).configured) return null;
  const now = (opts && opts.now) || Date.now();
  const rows = await readLoginRows(ip, user, opts);
  const next = [
    auth.nextAttemptState(rows[0], now, auth.LOGIN_NAME_LIMIT, true),
    auth.nextAttemptState(rows[1], now, auth.LOGIN_IP_LIMIT, false),
    auth.nextAttemptState(rows[2], now, auth.LOGIN_STORE_LIMIT, false)];
  const keys = loginRowKeys(ip, user).slice(0, 3);
  await pipeline([
    ...next.map((a, i) => ({ sql:
      `INSERT INTO tillora_login_attempts
         (key, count, first_at, locked_until, lock_level, last_lock_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET count = excluded.count,
         first_at = excluded.first_at, locked_until = excluded.locked_until,
         lock_level = excluded.lock_level,
         last_lock_at = excluded.last_lock_at,
         updated_at = excluded.updated_at`,
      args: [keys[i], a.count, a.first,
        (i === 0 ? a.lockedUntil : a.softUntil) || 0,
        a.lockLevel || 0, a.lastLockAt || 0, now] })),
    /* Baris lama dibersihkan: tabel tidak tumbuh selamanya. */
    { sql: "DELETE FROM tillora_login_attempts " +
        "WHERE updated_at < ? AND locked_until < ?",
      args: [now - 24 * 3600 * 1000, now] },
    /* Rem global lama dihapus: tidak boleh mengerem IP lain. */
    { sql: "DELETE FROM tillora_login_attempts WHERE key = ?",
      args: [loginRowKey(auth.STORE_KEY)] }], opts);
  return auth.combineLoginInfos(next[0], next[1], next[2], now);
}
async function clearPersistentLoginFail(ip, user, opts){
  if(!tursoConfig(opts && opts.env).configured) return;
  await ensureSchema(opts);
  /* Hanya baris akun (+ legacy) yang dibersihkan; IP/toko tetap. */
  await pipeline([{ sql:
    "DELETE FROM tillora_login_attempts WHERE key IN (?, ?)",
    args: [loginRowKey(auth.accountKey(user)),
      legacyLoginRowKey(ip, user)] }], opts);
}

/* Buka semua kunci login (pemilik, v38): hapus seluruh baris rem
   persisten (akun + IP + toko + legacy). Audit log ditulis caller. */
async function clearAllPersistentLoginLocks(opts){
  if(!tursoConfig(opts && opts.env).configured) return { cleared: 0 };
  await ensureSchema(opts);
  const [r] = await pipeline([
    { sql: "DELETE FROM tillora_login_attempts" }], opts);
  return { cleared: r.affected || 0 };
}

/* Ambil foto menu dari tabel foto (endpoint auth /api/product-image). */
async function getProductImage(id, opts){
  if(!tursoConfig(opts && opts.env).configured) return null;
  await ensureSchema(opts);
  const [r] = await pipeline([{ sql:
    "SELECT image FROM tillora_product_images WHERE product_id = ?",
    args: [String(id || "").slice(0, 128)] }], opts);
  return r.rows.length ? r.rows[0].image : null;
}

/* ---------- PIN per kasir (dikelola dari app) ----------
   Begitu ada kasir aktif di tabel ini, PIN bersama TILLORA_PIN
   tidak lagi bisa login (lihat api/login.js): siapa pun yang tahu
   PIN bersama tidak bisa mengaku jadi kasir mana pun. Kasir env
   TILLORA_CASHIERS tetap dihormati sebagai jalur pemilik. */
async function listDbCashiers(opts){
  if(!tursoConfig(opts && opts.env).configured) return null;
  await ensureSchema(opts);
  const [r] = await pipeline([{ sql:
    "SELECT name, role, active, updated_at FROM tillora_cashiers " +
    "ORDER BY role DESC, name COLLATE NOCASE" }], opts);
  return r.rows.map(row => ({ name: row.name,
    role: row.role === "owner" ? "owner" : "cashier",
    active: row.active !== 0, updatedAt: row.updated_at || 0 }));
}
async function dbCashierStatus(opts){
  const list = await listDbCashiers(opts);
  if(!list) return null;
  const active = list.filter(c => c.active);
  return { count: active.length,
    hasOwner: active.some(c => c.role === "owner"), list };
}
async function checkDbCashier(user, pin, opts){
  if(!tursoConfig(opts && opts.env).configured) return null;
  await ensureSchema(opts);
  const [all, hit] = await pipeline([
    { sql: "SELECT COUNT(*) AS n, " +
        "SUM(CASE WHEN role = 'owner' THEN 1 ELSE 0 END) AS owners " +
        "FROM tillora_cashiers WHERE active = 1" },
    { sql: "SELECT name, pin_hash, role, token_version " +
        "FROM tillora_cashiers WHERE name_key = ? AND active = 1",
      args: [String(user || "").trim().toLowerCase()] }], opts);
  const count = (all.rows[0] && all.rows[0].n) || 0;
  const hasOwnerDb = !!((all.rows[0] && all.rows[0].owners) || 0);
  let info = null;
  if(hit.rows.length){
    const row = hit.rows[0];
    if(auth.verifyCashierPinHash(String(pin || "").trim(), row.pin_hash))
      info = { name: row.name, src: "db",
        tokenVersion: Number.isInteger(row.token_version)
          ? row.token_version : 1,
        role: row.role === "owner" ? "owner" : "cashier" };
  } else if(count){
    /* Nama tidak dikenal: tetap bayar biaya scrypt supaya waktu
       respons tidak membocorkan nama kasir mana yang terdaftar. */
    auth.verifyCashierPinHash(String(pin || ""),
      "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" +
      "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  }
  return { info, count, hasOwner: hasOwnerDb };
}
async function upsertDbCashier(input, opts){
  const now = (opts && opts.now) || Date.now();
  await ensureSchema(opts);
  /* token_version naik tiap PIN/peran diganti: sesi lama pegawai
     itu langsung tidak cocok lagi (revokasi instan). */
  await pipeline([{ sql:
    `INSERT INTO tillora_cashiers
       (name_key, name, pin_hash, role, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(name_key) DO UPDATE SET name = excluded.name,
       pin_hash = excluded.pin_hash, role = excluded.role,
       active = 1, updated_at = excluded.updated_at,
       token_version = tillora_cashiers.token_version + 1`,
    args: [input.name.toLowerCase(), input.name,
      auth.hashCashierPin(input.pin), input.role, now, now] }], opts);
  const status = await dbCashierStatus(opts);
  try{
    const [r] = await pipeline([{ sql:
      "SELECT token_version FROM tillora_cashiers WHERE name_key = ?",
      args: [input.name.toLowerCase()] }], opts);
    if(r.rows.length) status.tokenVersion =
      Number.isInteger(r.rows[0].token_version)
        ? r.rows[0].token_version : 1;
  }catch{ /* tv tidak terbaca: sesi sendiri login ulang saja */ }
  return status;
}
/* Sesi kasir DB masih hidup? Baris hilang/nonaktif atau
   token_version beda (PIN/peran diganti owner) = sesi dicabut,
   ditolak di request ini juga, bukan menunggu kedaluwarsa 12 jam.
   Sesi env/shared (src bukan "db", termasuk sesi format lama
   sebelum v37) tidak dicek di sini: PIN env diganti = kunci sesi
   berubah; sesi lama format lama hidup maks sisa 12 jamnya.
   DB tidak terkonfigurasi/gangguan: sesi dibiarkan (ketersediaan
   kasir; state bersama toh butuh DB yang sama). */
async function validateDbSession(session, opts){
  if(!session || session.src !== "db") return session;
  if(!tursoConfig(opts && opts.env).configured) return session;
  try{
    await ensureSchema(opts);
    const [r] = await pipeline([{ sql:
      "SELECT token_version FROM tillora_cashiers " +
      "WHERE name_key = ? AND active = 1",
      args: [String(session.user || "").trim().toLowerCase()] }], opts);
    if(!r.rows.length) return null;
    const tv = Number.isInteger(r.rows[0].token_version)
      ? r.rows[0].token_version : 1;
    return session.tv === tv ? session : null;
  }catch{ return session; }
}
/* Penjaga route async: guard() sinkron + revokasi sesi DB. */
async function guardLive(req, opts){
  const denied = auth.guard(req, opts && opts.env);
  if(denied) return { denied, session: null };
  const session = await validateDbSession(
    auth.verifySession(req, opts && opts.env), opts);
  if(!session) return { session: null, denied: { status: 401,
    body: { ok: false, pinConfigured: true, authenticated: false,
      reason: "sesi-dicabut",
      error: "Sesi kamu sudah dicabut pemilik. Masuk lagi pakai " +
        "PIN terbaru ya." } } };
  return { denied: null, session };
}
/* Audit log append-only (INSERT saja dari app). Gagal menulis
   audit tidak boleh menggagalkan aksi utamanya. */
async function writeAuditLog(entry, opts){
  if(!tursoConfig(opts && opts.env).configured) return false;
  try{
    await ensureSchema(opts);
    await pipeline([{ sql: `INSERT INTO tillora_audit_log
        (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)`,
      args: [Date.now(), entry.actor || null, entry.action,
        entry.target || null,
        entry.detail ? JSON.stringify(entry.detail).slice(0, 500)
          : null] }], opts);
    return true;
  }catch{ return false; }
}
async function deleteDbCashier(name, opts){
  await ensureSchema(opts);
  const [r] = await pipeline([{ sql:
    "DELETE FROM tillora_cashiers WHERE name_key = ?",
    args: [String(name || "").trim().toLowerCase()] }], opts);
  return { deleted: r.affected > 0, status: await dbCashierStatus(opts) };
}

module.exports = { tursoConfig, dbHealth, pipeline, ensureSchema,
  cleanState, mergeStates, readState, getSharedState, putSharedState,
  normalizeTombstones, tombstoneIds, TOMBSTONE_RETENTION_MS,
  persistentLoginLock, recordPersistentLoginFail,
  clearPersistentLoginFail, clearAllPersistentLoginLocks, getProductImage, wibDayKey, SCHEMA,
  listDbCashiers, dbCashierStatus, checkDbCashier, upsertDbCashier,
  deleteDbCashier, validateDbSession, guardLive, writeAuditLog };
