"use strict";
/* Laporan keuangan Super Admin: agregat server dari transaksi data
   bersama (Turso). Hanya pemilik yang boleh membuka (api/admin-report.js
   penjaga terakhir) — endpoint agregat ini menolak kasir; /api/state tetap menyinkronkan data operasional POS ke staf login demi offline-first,
   bukan sekadar disembunyikan di UI. Batas hari selalu WIB
   (Asia/Jakarta), sama dengan Laporan di halaman kasir, supaya angka
   admin dan kasir cocok. Transaksi batal (void) TIDAK masuk omzet;
   nilainya dilaporkan terpisah sebagai dana dikembalikan. */

const TZ = "Asia/Jakarta";
const wibFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ,
  year: "numeric", month: "2-digit", day: "2-digit" });
function wibKey(date){
  const d = date instanceof Date ? date : new Date(date);
  if(isNaN(d)) return null;
  const p = {};
  for(const x of wibFmt.formatToParts(d)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
function addDaysKey(key, n){
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function isRealKey(key){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ""))) return false;
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d;
}
const MAX_SPAN_DAYS = 366;
/* Rentang dari query ?from=&to= (tanggal WIB). Default: bulan ini
   berjalan (tanggal 1 s.d. hari ini WIB). Rentang tidak masuk akal
   ditolak jujur, bukan diam-diam diganti. */
function parseRange(query, now){
  const today = wibKey(now || new Date());
  const q = query || {};
  const from = q.from ? String(q.from) : today.slice(0, 8) + "01";
  const to = q.to ? String(q.to) : today;
  if(!isRealKey(from) || !isRealKey(to))
    return { error: "Tanggal laporan tidak valid. Pakai format YYYY-MM-DD ya." };
  if(from > to)
    return { error: "Tanggal mulai tidak boleh sesudah tanggal akhir." };
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if(span > MAX_SPAN_DAYS)
    return { error: "Rentang laporan maksimal 366 hari. Persempit tanggalnya ya." };
  return { from, to, spanDays: span };
}
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cleanText = (v, max) => String(v ?? "").slice(0, max || 120);

function normalizeTx(tx){
  const items = Array.isArray(tx.items) ? tx.items : [];
  const itemsSubtotal = items.reduce((a, i) =>
    a + Math.max(0, num(i && i.qty)) * Math.max(0, num(i && i.price)), 0);
  const total = Math.max(0, num(tx.total));
  const subtotal = tx.subtotal != null ? Math.max(0, num(tx.subtotal))
    : itemsSubtotal || total + Math.max(0, num(tx.discount));
  const discount = tx.discount != null ? Math.max(0, num(tx.discount))
    : Math.max(0, subtotal - total);
  return {
    id: cleanText(tx.id, 80),
    receiptNo: cleanText(tx.receiptNo || tx.id, 80),
    date: cleanText(tx.date, 40),
    day: wibKey(tx.date),
    customer: cleanText(tx.customer || "Pelanggan umum", 80),
    method: cleanText(tx.method || "Lainnya", 40),
    cashier: cleanText(tx.cashier || tx.user || "Tidak tercatat", 60),
    status: tx.status === "void" ? "void"
      : tx.status === "lunas" ? "lunas" : cleanText(tx.status || "lunas", 20),
    subtotal, discount, total,
    voidBy: cleanText(tx.voidBy || "", 60),
    voidReason: cleanText(tx.voidReason || "", 160),
    items: items.map(i => ({
      code: cleanText(i && i.code || "", 64),
      name: cleanText(i && i.name || "Menu", 80),
      qty: Math.max(0, num(i && i.qty)),
      price: Math.max(0, num(i && i.price)) }))
  };
}

const ROW_CAP = 100;
function buildFinanceReport(transactions, range){
  const all = (Array.isArray(transactions) ? transactions : [])
    .map(normalizeTx);
  const rows = all.filter(x => x.day && x.day >= range.from && x.day <= range.to)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const lunas = rows.filter(x => x.status === "lunas");
  const voids = rows.filter(x => x.status === "void");
  const omzet = lunas.reduce((a, x) => a + x.total, 0);
  const gross = lunas.reduce((a, x) => a + x.subtotal, 0);
  const discount = lunas.reduce((a, x) => a + x.discount, 0);
  const itemsSold = lunas.reduce((a, x) =>
    a + x.items.reduce((b, i) => b + i.qty, 0), 0);

  const byMethodMap = new Map(), byCashierMap = new Map(),
    byDayMap = new Map(), itemMap = new Map();
  for(const x of lunas){
    const m = byMethodMap.get(x.method) ||
      { method: x.method, orders: 0, total: 0 };
    m.orders++; m.total += x.total; byMethodMap.set(x.method, m);
    const c = byCashierMap.get(x.cashier) ||
      { cashier: x.cashier, orders: 0, total: 0, voidCount: 0, voidTotal: 0 };
    c.orders++; c.total += x.total; byCashierMap.set(x.cashier, c);
    const d = byDayMap.get(x.day) || { day: x.day, orders: 0, total: 0 };
    d.orders++; d.total += x.total; byDayMap.set(x.day, d);
    for(const i of x.items){
      const key = i.code || i.name;
      const it = itemMap.get(key) || { code: i.code || null, name: i.name, qty: 0, total: 0 };
      it.name = i.name; it.qty += i.qty; it.total += i.qty * i.price; itemMap.set(key, it);
    }
  }
  for(const x of voids){
    const c = byCashierMap.get(x.cashier) ||
      { cashier: x.cashier, orders: 0, total: 0, voidCount: 0, voidTotal: 0 };
    c.voidCount++; c.voidTotal += x.total; byCashierMap.set(x.cashier, c);
  }
  /* Rentang ≤31 hari: semua tanggal tampil (hari kosong = nol) supaya
     grafik admin tidak melompat; rentang panjang: hari berpenjualan saja. */
  let byDay;
  if(range.spanDays <= 31){
    byDay = [];
    for(let i = 0; i < range.spanDays; i++){
      const day = addDaysKey(range.from, i);
      byDay.push(byDayMap.get(day) || { day, orders: 0, total: 0 });
    }
  }else byDay = [...byDayMap.values()].sort((a, b) => a.day.localeCompare(b.day));

  const publicRow = x => ({ receiptNo: x.receiptNo, date: x.date,
    day: x.day, customer: x.customer, method: x.method,
    cashier: x.cashier, subtotal: x.subtotal, discount: x.discount,
    total: x.total, status: x.status,
    voidBy: x.voidBy || null, voidReason: x.voidReason || null });
  return {
    range: { from: range.from, to: range.to, timezone: TZ },
    summary: {
      omzet, gross, discount,
      orders: lunas.length,
      average: lunas.length ? Math.round(omzet / lunas.length) : 0,
      itemsSold,
      customers: new Set(lunas.map(x => x.customer)).size,
      voidCount: voids.length,
      voidTotal: voids.reduce((a, x) => a + x.total, 0),
      otherCount: rows.length - lunas.length - voids.length
    },
    byMethod: [...byMethodMap.values()].sort((a, b) => b.total - a.total),
    byCashier: [...byCashierMap.values()].sort((a, b) => b.total - a.total),
    byDay,
    topItems: [...itemMap.values()].sort((a, b) => b.qty - a.qty || b.total - a.total)
      .slice(0, 5).map(i => i.code ? i : { name:i.name, qty:i.qty, total:i.total }),
    transactions: rows.slice(0, ROW_CAP).map(publicRow),
    totalRows: rows.length,
    truncated: rows.length > ROW_CAP,
    /* Baris lengkap hanya untuk CSV server; tidak ikut JSON. */
    _allRows: rows.map(publicRow)
  };
}
/* Sel CSV: kutip + netralkan formula injection (=,+,-,@ di awal),
   sama dengan ekspor Laporan halaman kasir. */
const csvCell = v => { let t = String(v ?? "");
  if(/^\s*[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"'; };
function financeCsv(report, actor){
  const s = report.summary;
  const head = [
    "# Laporan keuangan Tillora (Super Admin)",
    `# Waktu (WIB): ${report.range.from} sampai ${report.range.to}`,
    `# Diunduh oleh: ${cleanText(actor || "pemilik", 60).replace(/[\r\n]+/g, " ")}`,
    `# Omzet lunas: ${s.omzet} (${s.orders} pesanan)`,
    `# Dibatalkan: ${s.voidTotal} (${s.voidCount} struk, tidak masuk omzet)`,
    "no_struk,tanggal_wib,pelanggan,metode,kasir,subtotal,diskon,total,status,dibatalkan_oleh,alasan_batal"];
  const body = (report._allRows || report.transactions).map(x =>
    [csvCell(x.receiptNo), x.day, csvCell(x.customer), csvCell(x.method),
     csvCell(x.cashier), x.subtotal, x.discount, x.total,
     csvCell(x.status), csvCell(x.voidBy || ""),
     csvCell(x.voidReason || "")].join(","));
  return head.concat(body).join("\n") + "\n";
}
module.exports = { wibKey, addDaysKey, parseRange, buildFinanceReport,
  financeCsv, csvCell, ROW_CAP, MAX_SPAN_DAYS };
