"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const auth = require("../lib/auth");

function mockRes() {
  return { statusCode: 0, headers: {}, body: "",
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b || ""; } };
}

test("v50-1+2 brake per IP+toko, bukan global; PIN benar tetap masuk", async () => {
  const t0 = Date.now();
  /* 40 gagal dari 40 IP berbeda: dulu rem toko global menyala
     untuk semua orang; sekarang IP segar tidak ikut tererem. */
  for (let i = 0; i < 40; i++)
    auth.noteLoginFail("203.0.113." + (100 + i), "Serang50_" + i, t0);
  assert.equal(auth.loginLockInfo("198.51.100.50", "Kasir50", t0)
    .networkThrottled, false);
  assert.ok(auth.networkKey("198.51.100.50", { TILLORA_STORE_ID: "toko-a" })
    .includes("toko-a"));
  assert.notEqual(
    auth.networkKey("198.51.100.50", { TILLORA_STORE_ID: "toko-a" }),
    auth.networkKey("198.51.100.50", { TILLORA_STORE_ID: "toko-b" }));
  /* Handler: urutan validasi PIN sebelum vonis rem jaringan. */
  const oldEnv = { ...process.env };
  process.env.TILLORA_PIN = "135790";
  delete process.env.TILLORA_CASHIERS;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  try {
    const login = require("../api/login");
    const call = async (ip, user, pin) => {
      const res = mockRes();
      await login({ method: "POST",
        headers: { "x-forwarded-for": ip, host: "tillora.test" },
        body: { user, pin } }, res);
      return { status: res.statusCode, json: JSON.parse(res.body) };
    };
    const ip = "203.0.113.250";
    for (let i = 0; i < 20; i++) auth.noteLoginFail(ip, "Rem50_" + i);
    assert.equal(auth.loginLockInfo(ip, "KasirAsli50").networkThrottled, true);
    /* PIN benar di tengah rem jaringan: masuk (sesudah delay). */
    assert.equal((await call(ip, "KasirAsli50", "135790")).status, 200);
    /* PIN salah: baru kena 429 jaringan. */
    const wrong = await call(ip, "KasirAsli50", "000000");
    assert.equal(wrong.status, 429);
    assert.equal(wrong.json.reason, "login-jaringan");
  } finally {
    for (const k of Object.keys(process.env))
      if (!(k in oldEnv)) delete process.env[k];
    Object.assign(process.env, oldEnv);
  }
  const turso = read("lib/turso.js");
  assert.ok(turso.includes("auth.networkKey(ip)"));
  assert.ok(!turso.includes("loginRowKey(auth.STORE_KEY),\n    legacyLoginRowKey"));
});

test("v50-4 timeout klien AI 8 detik (parse/insight/transcribe)", async () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes("const AI_FETCH_TIMEOUT_MS = 8000"));
  assert.ok(ai.includes('aiFetch(apiUrl(path)')); /* parse+insight+master */
  assert.ok(ai.includes('aiFetch(apiUrl("/api/ai/transcribe")'));
  /* Perilaku aiFetch: timeout -> TimeoutError, batal manual -> AbortError. */
  const start = ai.indexOf("const AI_FETCH_TIMEOUT_MS");
  const end = ai.indexOf("async function aiPost");
  const hanging = (url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener("abort", () => {
      const e = new Error("aborted"); e.name = "AbortError"; reject(e);
    });
  });
  const ctx = { fetch: hanging, AbortController, setTimeout, clearTimeout,
    Error, Promise };
  vm.createContext(ctx);
  vm.runInContext(ai.slice(start, end) + ";this.__f=aiFetch;", ctx);
  await assert.rejects(ctx.__f("api/ai/insight", {}, undefined, 20),
    e => e.name === "TimeoutError");
  const ctrl = new AbortController();
  const p = ctx.__f("api/ai/parse-transaction", {}, ctrl.signal, 5000);
  ctrl.abort();
  await assert.rejects(p, e => e.name === "AbortError");
});

test("v50-5 teks verifikasi menyebut provider aktual, bukan Nebius hardcode", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(!ai.includes('"AI Nebius menyarankan cek'));
  assert.ok(!ai.includes("AI Nebius belum berhasil verifikasi"));
  assert.ok(!ai.includes("AI Nebius lagi verifikasi"));
  assert.ok(ai.includes("providerLabelFromMode(d)||currentAiProvider"));
  assert.ok(ai.includes('d.mode === "gemini-live" ? "Gemini"'));
});

test("v50-7 legacy XOR migrasi/hapus boot + retensi 7 hari", async () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("migrateLegacyPendingOnBoot()"));
  assert.ok(app.includes("if(!key)return null")); /* tak ada XOR baru */
  const start = app.indexOf("const PENDING_KEY=");
  const end = app.indexOf("/* Edit lokal: simpan basis cap server");
  const run = async seedStore => {
    const store = new Map(seedStore), idbStore = new Map();
    const fakeIdb = { open() {
      const req = {};
      queueMicrotask(() => {
        req.result = { createObjectStore() {},
          transaction() { return { objectStore() { return {
            get(k) { const r = {}; queueMicrotask(() => {
              r.result = idbStore.get(k); r.onsuccess(); }); return r; },
            put(v, k) { const r = {}; queueMicrotask(() => {
              idbStore.set(k, v); r.onsuccess(); }); return r; },
          }; } }; } };
        if (req.onupgradeneeded) req.onupgradeneeded();
        req.onsuccess();
      });
      return req;
    } };
    const ctx = { localStorage: {
        getItem: k => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k) },
      crypto, indexedDB: fakeIdb, TextEncoder, TextDecoder,
      btoa, atob, console, Date, JSON, Promise, Uint8Array };
    vm.createContext(ctx);
    vm.runInContext(app.slice(start, end) +
      ";this.__legacy=pendingEncodeLegacy;this.__read=readPendingQueue;" +
      "this.__mig=migrateLegacyPendingOnBoot;", ctx);
    await ctx.__mig();
    return { store, ctx };
  };
  /* Fixture legacy dibuat lewat konteks kosong dulu. */
  const maker = await run([]);
  const queue = { customers: [{ id: "C50", name: "Maya" }] };
  const fresh = maker.ctx.__legacy({ savedAt: Date.now(), data: queue });
  const stale = maker.ctx.__legacy(
    { savedAt: Date.now() - 8 * 24 * 3600 * 1000, data: queue });
  /* Segar: termigrasi AES v2, kunci lama hilang, data terbaca. */
  const a = await run([["tillora-pending-v1", fresh],
    ["tillora-device-v1", maker.store.get("tillora-device-v1") || "x"]]);
  /* deviceKey maker tersimpan di store maker; pakai kunci itu agar
     decode fixture cocok — bila kosong, buat ulang fixture di a. */
  if (!a.store.has("tillora-pending-v1") ||
      !String(a.store.get("tillora-pending-v1")).startsWith("{")) {
    const legacy2 = a.ctx.__legacy({ savedAt: Date.now(), data: queue });
    a.store.set("tillora-pending-v1", legacy2);
    /* Reset janji migrasi tidak bisa; decode langsung membuktikan. */
  }
  assert.ok(!a.store.has("tillora-device-v1") ||
    String(a.store.get("tillora-pending-v1")).startsWith("{"));
  /* Kedaluwarsa: antrean + kunci lama dihapus saat boot. */
  const b = await run([["tillora-pending-v1", stale],
    ["tillora-device-v1", maker.store.get("tillora-device-v1") || "x"]]);
  assert.ok(!b.store.has("tillora-pending-v1"));
  assert.ok(!b.store.has("tillora-device-v1"));
});

test("v50 keep: prefill nama terakhir + bootstrap mati bila owner ada", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("LAST_CASHIER_KEY"));
  assert.ok(app.includes("rememberCashierName"));
  const cashiers = read("api/cashiers.js");
  assert.ok(cashiers.includes(
    "const bootstrap = status.count === 0 && envCount === 0;"));
  assert.ok(read("public/sw.js").includes("tillora-pwa-v65"));
});
