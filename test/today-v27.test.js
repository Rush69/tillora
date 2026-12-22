"use strict";
/* Regresi sisa audit Today sesudah v26: rate limit persisten +
   eskalasi + Retry-After, plaintext localStorage teredaksi,
   tombstone bertanggal dengan retensi 180 hari. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const auth = require("../lib/auth");
const { cleanState, mergeStates, normalizeTombstones,
  persistentLoginLock, recordPersistentLoginFail,
  clearPersistentLoginFail } = require("../lib/turso");

test("rate limit eskalasi: kunci 10 menit, ulangi jadi 30 menit", () => {
  const ip = "203.0.113.27", user = "UjiEskalasi";
  const t0 = Date.parse("2026-12-22T00:00:00Z");
  let info;
  for (let i = 0; i < 8; i++) info = auth.noteLoginFail(ip, user, t0);
  assert.equal(info.throttled, true);
  assert.equal(info.retryAfterSec, 600);
  assert.equal(auth.loginLockInfo(ip, user, t0 + 9 * 60 * 1000).throttled, true);
  assert.equal(auth.loginLockInfo(ip, user, t0 + 11 * 60 * 1000).throttled, false);
  /* Sesudah kunci pertama lewat, 8 gagal lagi -> kunci lebih lama. */
  const t1 = t0 + 11 * 60 * 1000;
  for (let i = 0; i < 8; i++) info = auth.noteLoginFail(ip, user, t1);
  assert.equal(info.throttled, true);
  assert.equal(info.retryAfterSec, 1800);
  auth.noteLoginOk(ip, user);
  assert.equal(auth.loginThrottled(ip, user, t1), false);
});

/* Fake Turso khusus tabel login_attempts. */
function fakeLoginDb() {
  const rows = new Map();
  const fetchImpl = async (url, init) => {
    const { requests } = JSON.parse(init.body);
    const results = requests.map(r => {
      if (r.type === "close") return { type: "ok", response: { type: "close" } };
      const { sql, args } = r.stmt;
      const val = i => args[i].type === "integer" ? +args[i].value : args[i].value;
      let cols = [], out = [], affected = 0;
      if (sql.startsWith("SELECT key, count")) {
        cols = ["key", "count", "first_at", "locked_until", "lock_level",
          "last_lock_at"].map(name => ({ name }));
        for (const a of args) {
          const row = rows.get(a.value);
          if (row) out.push([row.key, row.count, row.first_at,
            row.locked_until, row.lock_level, row.last_lock_at]
            .map(v => typeof v === "number"
              ? { type: "integer", value: String(v) }
              : { type: "text", value: v }));
        }
      } else if (sql.startsWith("INSERT INTO tillora_login_attempts")) {
        rows.set(val(0), { key: val(0), count: val(1), first_at: val(2),
          locked_until: val(3), lock_level: val(4), last_lock_at: val(5),
          updated_at: val(6) });
        affected = 1;
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts WHERE key")) {
        affected = rows.delete(val(0)) ? 1 : 0;
      } else if (sql.startsWith("DELETE FROM tillora_login_attempts")) {
        for (const [k, row] of rows)
          if (row.updated_at < val(0) && row.locked_until < val(1)) {
            rows.delete(k); affected++;
          }
      }
      return { type: "ok", response: { type: "execute",
        result: { cols, rows: out, affected_row_count: affected } } };
    });
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  return { rows, fetchImpl,
    env: { TURSO_DATABASE_URL: "libsql://login-v27.turso.io",
      TURSO_AUTH_TOKEN: "t" } };
}

test("rate limit persisten Turso: kunci lintas instance, kunci baris di-hash", async () => {
  const f = fakeLoginDb();
  const ip = "198.51.100.27", user = "KasirPersist";
  let info;
  for (let i = 0; i < 8; i++)
    info = await recordPersistentLoginFail(ip, user, f);
  assert.equal(info.throttled, true);
  assert.ok(info.retryAfterSec > 590 && info.retryAfterSec <= 600);
  const again = await persistentLoginLock(ip, user, f);
  assert.equal(again.throttled, true);
  /* IP/nama mentah tidak disimpan sebagai kunci. */
  for (const key of f.rows.keys()) {
    assert.ok(!key.includes(ip) && !key.includes(user));
    assert.match(key, /^[0-9a-f]{64}$/);
  }
  await clearPersistentLoginFail(ip, user, f);
  assert.equal((await persistentLoginLock(ip, user, f)).throttled, false);
});

test("api/login: gagal ke-8 jadi 429 + Retry-After, PIN benar ikut terkunci", async () => {
  const prevPin = process.env.TILLORA_PIN;
  const prevCashiers = process.env.TILLORA_CASHIERS;
  const prevUrl = process.env.TURSO_DATABASE_URL;
  const prevToken = process.env.TURSO_AUTH_TOKEN;
  process.env.TILLORA_PIN = "135790";
  delete process.env.TILLORA_CASHIERS;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  try {
    const login = require("../api/login");
    const call = async pin => {
      const headers = {};
      const res = { statusCode: 0, body: "",
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        end(b) { this.body = b; } };
      await login({ method: "POST",
        headers: { "x-forwarded-for": "192.0.2.27", host: "tillora.test" },
        body: { user: "UjiHandler27", pin } }, res);
      return { status: res.statusCode, headers,
        json: JSON.parse(res.body) };
    };
    let last;
    for (let i = 0; i < 8; i++) last = await call("000000");
    assert.equal(last.status, 429);
    assert.ok(+last.headers["retry-after"] > 590);
    assert.equal(last.json.retryAfterSec, +last.headers["retry-after"]);
    assert.match(last.json.error, /Tunggu 10 menit/);
    assert.equal(last.json.scope, "account");
    const correct = await call("135790");
    assert.equal(correct.status, 429);
  } finally {
    if (prevPin == null) delete process.env.TILLORA_PIN;
    else process.env.TILLORA_PIN = prevPin;
    if (prevCashiers == null) delete process.env.TILLORA_CASHIERS;
    else process.env.TILLORA_CASHIERS = prevCashiers;
    if (prevUrl == null) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = prevUrl;
    if (prevToken == null) delete process.env.TURSO_AUTH_TOKEN;
    else process.env.TURSO_AUTH_TOKEN = prevToken;
  }
});

test("tombstone: format lama dibaca, >180 hari di-prune, masa depan di-clamp", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const out = normalizeTombstones({ customers: [
    "LEGACY-1",
    { id: "FRESH-1", at: "2026-12-01T00:00:00Z" },
    { id: "OLD-1", at: "2026-01-01T00:00:00Z" },
    { id: "FUTURE-1", at: "2999-01-01T00:00:00Z" },
    { id: "FRESH-1", at: "2026-12-10T00:00:00Z" }] }, now);
  const ids = out.customers.map(x => x.id);
  assert.deepEqual(ids.sort(), ["FRESH-1", "FUTURE-1", "LEGACY-1"]);
  assert.equal(out.customers.find(x => x.id === "FRESH-1").at,
    "2026-12-10T00:00:00.000Z");
  assert.equal(out.customers.find(x => x.id === "FUTURE-1").at,
    "2026-12-22T00:00:00.000Z");
  /* cleanState: tombstone segar menghapus, kedaluwarsa tidak. */
  const s = cleanState({ products: [], transactions: [], seq: 4113,
    customers: [{ id: "FRESH-1", name: "Hapus" },
      { id: "OLD-1", name: "Tetap" }],
    tombstones: { customers: [
      { id: "FRESH-1", at: new Date().toISOString() },
      { id: "OLD-1", at: "2020-01-01T00:00:00Z" }] } });
  assert.deepEqual(s.customers.map(c => c.id), ["OLD-1"]);
  assert.deepEqual(s.tombstones.customers.map(x => x.id), ["FRESH-1"]);
});

test("merge: salinan teredaksi tidak menghapus HP/foto server", () => {
  const server = { products: [{ id: "A", code: "A", stock: 1,
      image: "data:image/jpeg;base64,abc",
      _updatedAt: "2026-12-21T10:00:00Z" }],
    customers: [{ id: "C1", name: "Maya", code: "0819-RAHASIA",
      address: "Jalan Rahasia", _updatedAt: "2026-12-21T10:00:00Z" }],
    transactions: [], seq: 4113, tombstones: {} };
  const redacted = { products: [{ id: "A", code: "A", stock: 1, image: "",
      _updatedAt: "2026-12-21T11:00:00Z" }],
    customers: [{ id: "C1", name: "Maya Baru", type: "Member",
      _updatedAt: "2026-12-21T11:00:00Z" }],
    transactions: [], seq: 4113, tombstones: {} };
  const m = mergeStates(server, redacted);
  assert.equal(m.customers[0].name, "Maya Baru");
  assert.equal(m.customers[0].code, "0819-RAHASIA");
  assert.equal(m.customers[0].address, "Jalan Rahasia");
  assert.ok(m.products[0].image.startsWith("data:image/"));
});

test("client: snapshot teredaksi, wipe removeItem, tombstone {id,at}, SW v27", () => {
  const app = read("public/assets/app.js");
  for (const frag of ["function localSnapshot()", "function persistLocal()",
      "_redacted:true", "needsServerRefresh",
      "customers:S.customers.map(c=>({id:c.id,name:c.name,type:c.type,",
      "localStorage.removeItem(KEY)", "localStorage.removeItem(SYNC_KEY)",
      "addTombstone(kind,rec.id)", "addTombstone(listKey,id)",
      "removeTombstone(listKey,id)", "TOMBSTONE_RETENTION_MS",
      "canonicalShared(merged)===canonicalShared(d.state)"])
    assert.ok(app.includes(frag), frag);
  /* Tidak ada lagi tulis state penuh langsung ke localStorage. */
  assert.ok(!app.includes("localStorage.setItem(KEY,JSON.stringify(S))"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
  assert.equal(read("docs/assets/app.js"), app);
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
  const login = read("lib/login-handler.js");
  assert.ok(login.includes('"retry-after": String(info.retryAfterSec)'));
  assert.ok(login.includes("recordPersistentLoginFail"));
});
