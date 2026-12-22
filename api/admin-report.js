"use strict";
/* Laporan keuangan Super Admin (/admin): agregat omzet dari data
   bersama server, KHUSUS pemilik. Penjaga di server, bukan UI:
   tanpa sesi 401, kasir biasa 403 (angka tidak pernah dikirim),
   PIN belum diatur 503 terkunci, database belum terhubung 503 jujur
   (transaksi lokal perangkat yang belum sinkron memang tidak masuk).
   ?from=YYYY-MM-DD&to=YYYY-MM-DD (WIB, default bulan berjalan),
   ?format=csv untuk unduh CSV lengkap periode itu. */
const { getSharedState, guardLive } = require("../lib/turso");
const { parseRange, buildFinanceReport, financeCsv } =
  require("../lib/finance-report");
const { send } = require("../lib/vercel-handler");
const { checkOrigin } = require("../lib/auth");

async function handleAdminReport(req, res, sendFn, deps){
  const sendJson = sendFn || send;
  const getState = (deps && deps.getSharedState) || getSharedState;
  /* Origin gate sama seperti /api/state + /api/cashiers: laporan
     keuangan tidak boleh dibuka request cross-origin, walau sesi
     pemilik valid (defense-in-depth di atas SameSite=Lax). */
  if(!checkOrigin(req))
    return sendJson(res, 403, { ok: false,
      error: "origin tidak diizinkan" });
  if(req.method !== "GET" && req.method !== "HEAD")
    return sendJson(res, 405, { ok: false,
      error: "method tidak diizinkan" });
  const { denied, session } = await guardLive(req);
  if(denied) return sendJson(res, denied.status, denied.body);
  if(!session || session.role !== "owner")
    return sendJson(res, 403, { ok: false, reason: "khusus-pemilik",
      error: "Laporan keuangan hanya untuk Pemilik / Super Admin. " +
        "Masuk pakai akun Pemilik ya (buat dulu di Data pegawai " +
        "kalau belum ada)." });
  let query = {};
  try{ query = Object.fromEntries(
    new URL(req.url || "/", "http://localhost").searchParams); }catch{}
  const range = parseRange(query);
  if(range.error)
    return sendJson(res, 400, { ok: false, error: range.error });
  let r;
  try{ r = await getState(); }
  catch{ r = null; }
  if(!r || !r.configured)
    return sendJson(res, 503, { ok: false, configured: false,
      error: "Database bersama belum terhubung, laporan keuangan " +
        "belum bisa dibuka. Transaksi lokal perangkat tidak masuk " +
        "laporan admin." });
  const state = r.state || {};
  const report = buildFinanceReport(state.transactions, range);
  if(String(query.format || "").toLowerCase() === "csv"){
    const csv = financeCsv(report, session.user);
    const filename = `laporan-keuangan-${range.from}-sd-${range.to}.csv`;
    if(deps && deps.sendCsv) return deps.sendCsv(res, csv, filename);
    res.statusCode = 200;
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.setHeader("content-disposition",
      `attachment; filename="${filename}"`);
    return res.end(req.method === "HEAD" ? undefined : csv);
  }
  const { _allRows, ...publicReport } = report;
  return sendJson(res, 200, { ok: true, configured: true,
    empty: !!r.empty, version: r.version,
    updatedAt: r.updatedAt || null,
    note: "Dari data bersama server. Transaksi lokal yang belum " +
      "sinkron tidak masuk laporan ini.",
    ...publicReport });
}

module.exports = (req, res) => handleAdminReport(req, res, send);
module.exports.handleAdminReport = handleAdminReport;
