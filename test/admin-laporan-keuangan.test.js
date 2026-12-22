"use strict";
/* Laporan keuangan Super Admin: pemilik login -> Data pegawai +
   Laporan keuangan di /admin. Angka dihitung server dan hanya
   dikirim ke role owner; kasir biasa ditolak 403 di API. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { parseRange, buildFinanceReport, financeCsv } =
  require("../lib/finance-report");

const TXS = [
  { id: "INV-1", receiptNo: "INV-20261222-0001",
    date: "2026-12-21T17:30:00.000Z", /* 22 Des 00:30 WIB */
    customer: "Maya", method: "QRIS", cashier: "Sari", user: "Sari",
    items: [{ name: "Kopi Susu", qty: 2, price: 18000 },
            { name: "Butter Croissant", qty: 1, price: 17000 }],
    subtotal: 53000, discount: 2650, total: 50350, status: "lunas" },
  { id: "INV-2", receiptNo: "INV-20261222-0002",
    date: "2026-12-22T03:00:00.000Z", customer: "=cmd",
    method: "Tunai", cashier: "Rico", user: "Rico",
    items: [{ name: "Kopi Susu", qty: 1, price: 18000 }],
    subtotal: 18000, discount: 0, total: 18000, status: "lunas" },
  { id: "INV-3", receiptNo: "INV-20261222-0003",
    date: "2026-12-22T04:00:00.000Z", customer: "Dedi",
    method: "Tunai", cashier: "Sari", user: "Sari",
    items: [{ name: "Matcha", qty: 1, price: 22000 }],
    subtotal: 22000, discount: 0, total: 22000, status: "void",
    voidBy: "Rico", voidReason: "Salah input" },
  { id: "INV-0", date: "2026-11-30T03:00:00.000Z", customer: "Lama",
    method: "Tunai", cashier: "Rico",
    items: [{ name: "Kopi Susu", qty: 9, price: 18000 }],
    subtotal: 162000, discount: 0, total: 162000, status: "lunas" }
];

test("agregat: void tidak masuk omzet, batas hari WIB, per metode/kasir/menu", () => {
  const r = buildFinanceReport(TXS,
    parseRange({ from: "2026-12-22", to: "2026-12-22" }));
  assert.equal(r.summary.omzet, 68350);
  assert.equal(r.summary.gross, 71000);
  assert.equal(r.summary.discount, 2650);
  assert.equal(r.summary.orders, 2);
  assert.equal(r.summary.average, 34175);
  assert.equal(r.summary.itemsSold, 4);
  assert.equal(r.summary.voidCount, 1);
  assert.equal(r.summary.voidTotal, 22000);
  assert.deepEqual(r.byMethod.map(m => [m.method, m.total]),
    [["QRIS", 50350], ["Tunai", 18000]]);
  const sari = r.byCashier.find(c => c.cashier === "Sari");
  assert.deepEqual([sari.orders, sari.total, sari.voidCount, sari.voidTotal],
    [1, 50350, 1, 22000]);
  assert.deepEqual(r.topItems[0], { name: "Kopi Susu", qty: 3, total: 54000 });
  assert.deepEqual(r.byDay, [{ day: "2026-12-22", orders: 2, total: 68350 }]);
  assert.equal(r.totalRows, 3);
  assert.equal(r.truncated, false);
});

test("rentang: default bulan berjalan WIB, tanggal rusak/terbalik/raksasa ditolak", () => {
  const now = new Date("2026-12-21T18:00:00.000Z"); /* 22 Des WIB */
  assert.deepEqual(parseRange({}, now),
    { from: "2026-12-01", to: "2026-12-22", spanDays: 22 });
  assert.match(parseRange({ from: "2026-02-30" }, now).error, /tidak valid/);
  assert.match(parseRange({ from: "2026-12-22", to: "2026-12-01" }, now).error,
    /tidak boleh sesudah/);
  assert.match(parseRange({ from: "2025-01-01", to: "2026-12-22" }, now).error,
    /366 hari/);
});

test("CSV lengkap + formula injection dinetralkan, void tercatat terpisah", () => {
  const r = buildFinanceReport(TXS,
    parseRange({ from: "2026-12-22", to: "2026-12-22" }));
  const csv = financeCsv(r, "Rico");
  assert.match(csv, /# Omzet lunas: 68350 \(2 pesanan\)/);
  assert.match(csv, /# Dibatalkan: 22000 \(1 struk, tidak masuk omzet\)/);
  assert.ok(csv.includes('"\'=cmd"'), "nama pelanggan =cmd dinetralkan");
  assert.match(csv, /INV-20261222-0003.*void.*Rico.*Salah input/);
});

test("API: tanpa sesi 401, kasir 403 tanpa angka, pemilik 200, CSV pemilik", async () => {
  const prevPin = process.env.TILLORA_PIN;
  const prevCashiers = process.env.TILLORA_CASHIERS;
  process.env.TILLORA_PIN = "999888";
  delete process.env.TILLORA_CASHIERS;
  try{
    const auth = require("../lib/auth");
    const { handleAdminReport } = require("../api/admin-report");
    const cookie = role => "tillora_session=" + encodeURIComponent(
      auth.createSession(role === "owner" ? "Rico" : "Sari",
        process.env, undefined, role));
    const deps = { getSharedState: async () => ({ ok: true,
      configured: true, empty: false, version: 7,
      state: { transactions: TXS } }) };
    const call = async (method, url, ck, d) => {
      let out = null;
      await handleAdminReport(
        { method, url, headers: ck ? { cookie: ck } : {} }, {},
        (res, code, obj) => { out = { code, obj }; }, d || deps);
      return out;
    };
    const url = "/api/admin-report?from=2026-12-22&to=2026-12-22";
    assert.equal((await call("GET", url, null)).code, 401);
    const cashier = await call("GET", url, cookie("cashier"));
    assert.equal(cashier.code, 403);
    assert.equal(cashier.obj.summary, undefined);
    assert.doesNotMatch(JSON.stringify(cashier.obj), /68350|omzet/i);
    const owner = await call("GET", url, cookie("owner"));
    assert.equal(owner.code, 200);
    assert.equal(owner.obj.summary.omzet, 68350);
    assert.equal(owner.obj._allRows, undefined, "baris CSV tidak bocor ke JSON");
    assert.equal((await call("POST", url, cookie("owner"))).code, 405);
    assert.equal((await call("GET",
      "/api/admin-report?from=2026-02-30", cookie("owner"))).code, 400);
    const noDb = await call("GET", url, cookie("owner"),
      { getSharedState: async () => ({ ok: false, configured: false }) });
    assert.equal(noDb.code, 503);
    let csvOut = null;
    await handleAdminReport(
      { method: "GET", url: url + "&format=csv",
        headers: { cookie: cookie("owner") } }, {},
      (res, code, obj) => { csvOut = { code, obj }; },
      { ...deps, sendCsv: (res, csv, filename) => {
          csvOut = { csv, filename }; } });
    assert.equal(csvOut.filename,
      "laporan-keuangan-2026-12-22-sd-2026-12-22.csv");
    assert.match(csvOut.csv, /Omzet lunas: 68350/);
  }finally{
    if(prevPin === undefined) delete process.env.TILLORA_PIN;
    else process.env.TILLORA_PIN = prevPin;
    if(prevCashiers === undefined) delete process.env.TILLORA_CASHIERS;
    else process.env.TILLORA_CASHIERS = prevCashiers;
  }
});

test("UI /admin: Data pegawai + Laporan keuangan, kasir tidak dimuatkan laporan", () => {
  const admin = read("public/admin.html");
  const js = read("public/assets/admin.js");
  assert.match(admin, /Data pegawai &amp; laporan keuangan/);
  assert.match(admin, /id="admin-nav"/);
  assert.match(admin, /href="#data-pegawai"[^>]*>Data pegawai</);
  assert.match(admin, /href="#laporan-keuangan"[^>]*>Laporan keuangan</);
  assert.match(admin, /id="report-card"/);
  for(const preset of ["today", "week", "month", "custom"])
    assert.ok(admin.includes(`data-report-preset="${preset}"`), preset);
  assert.match(admin, /id="report-csv"/);
  assert.match(js, /fetch\(`\/api\/admin-report\?from=/);
  assert.match(js, /sessionRole !== "owner"/);
  assert.match(js, /escHtml\(x\.customer\)/);
  assert.match(js, /escHtml\(m\.method\)/);
  assert.match(js, /Utama \(PIN lama\)" : c\.cashier/);
  /* Halaman kasir tetap bersih dari laporan admin. */
  assert.doesNotMatch(read("public/index.html"), /admin-report|Laporan keuangan/);
  assert.doesNotMatch(read("public/assets/app.js"), /admin-report/);
  /* Route lokal + mirror docs sama persis. */
  assert.match(read("server.js"), /\/api\/admin-report/);
  assert.equal(read("docs/admin.html"), admin);
  assert.equal(read("docs/assets/admin.js"), js);
  assert.equal(read("docs/assets/admin.css"),
    read("public/assets/admin.css"));
});
