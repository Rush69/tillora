"use strict";
/* Tillora Super Admin — halaman terpisah (/admin), bukan halaman kasir.
   Hanya pemilik yang bisa mengatur kasir/PIN; server tetap penjaga
   terakhir lewat /api/cashiers (bootstrap PIN bersama hanya sebelum
   Pemilik pertama dibuat). PIN tidak pernah ditampilkan/dikembalikan. */
const $ = s => document.querySelector(s);
const escHtml = s => String(s ?? "").replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let toastTimer;
function toast(msg){
  const el = $("#toast"); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3600);
}
let cashierState = null;
let cashiersLoading = false;
let sessionRole = null;
let sessionUser = "";
let adminTab = "data";
let bootstrapAvailable = false;
function renderLoginHint(){
  const hint = $("#admin-login-hint"); if(!hint) return;
  /* Instruksi bootstrap PIN bersama hanya selama server bilang
     belum ada akun sama sekali; sesudah itu hint netral saja. */
  hint.textContent = bootstrapAvailable
    ? "Pengaturan awal: masuk pakai nama bebas + PIN bersama " +
      "yang diatur pemilik server, lalu buat Pemilik pertama. " +
      "Sesudah itu masuk pakai nama + PIN pemilik sendiri."
    : "Masuk pakai nama + PIN pemilik sendiri.";
}
async function refreshBootstrapHint(){
  try{
    const res = await fetch("/api/session",
      { cache: "no-store", credentials: "same-origin" });
    const d = await res.json().catch(() => null);
    if(d && !d.authenticated){
      bootstrapAvailable = !!d.bootstrapAvailable;
      renderLoginHint();
    }
  }catch{ /* hint netral tetap aman */ }
}
function setCashiersLoading(on){
  cashiersLoading = on;
  const loading = $("#admin-loading");
  if(loading) loading.hidden = !on || adminTab !== "data";
  if(on){
    /* Selama /api/cashiers belum menjawab, jangan vonis dulu:
       kartu "bukan pemilik" hanya untuk penolakan definitif. */
    $("#admin-denied").hidden = true;
    if(!cashierState) $("#cashier-form").hidden = true;
  }
}
function showAdminDenied(definitiveNonOwner, message){
  setCashiersLoading(false);
  $("#cashier-form").hidden = true;
  const denied = $("#admin-denied");
  $("#admin-denied-title").textContent = definitiveNonOwner
    ? "Akun ini bukan pemilik"
    : "Data pegawai belum bisa dibuka";
  denied.querySelector("p").textContent = message ||
    "Data pegawai dan laporan keuangan hanya untuk pemilik. " +
    "Keluar, lalu masuk lagi pakai akun Pemilik.";
  denied.hidden = false;
}
function applyAdminTab(){
  const isOwner = sessionRole === "owner";
  document.querySelectorAll("[data-admin-tab]").forEach(a => {
    const on = a.dataset.adminTab === adminTab;
    a.classList.toggle("on", on);
    if(on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const loading = $("#admin-loading");
  if(loading) loading.hidden = !cashiersLoading || adminTab !== "data";
  if(isOwner){
    /* Form pegawai jangan tampil sebelum daftar kasir ter-render,
       supaya badge Pemilik tidak muncul terlambat/kosong sesaat. */
    $("#cashier-form").hidden = adminTab !== "data" || !cashierState;
    $("#report-card").hidden = adminTab !== "laporan";
  }
}
document.querySelectorAll("[data-admin-tab]").forEach(a => {
  a.onclick = e => {
    e.preventDefault();
    adminTab = a.dataset.adminTab;
    applyAdminTab();
    if(adminTab === "laporan") loadReport();
  };
});
document.querySelectorAll("[data-pin-toggle]").forEach(b => {
  b.onclick = () => {
    const input = document.getElementById(b.dataset.pinToggle);
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    b.textContent = show ? "Sembunyikan" : "Lihat";
    b.setAttribute("aria-label", show ? "Sembunyikan PIN" : "Tampilkan PIN");
    input.focus();
  };
});

async function loadCashiers(){
  const form = $("#cashier-form"), denied = $("#admin-denied");
  /* Muat pertama sesudah login: tampilkan loading, bukan vonis
     "bukan pemilik". Muat ulang sesudah simpan/hapus tetap
     menampilkan daftar lama supaya tidak berkedip. */
  if(!cashierState) setCashiersLoading(true);
  try{
    const res = await fetch("/api/cashiers",
      { cache: "no-store", credentials: "same-origin" });
    const d = await res.json().catch(() => null);
    if(res.status === 401){ setCashiersLoading(false); showLogin(); return; }
    if(!res.ok || !d || !d.ok){
      /* Hanya 403 khusus-pemilik yang definitif bukan pemilik;
         503/error lain adalah gangguan sementara. */
      const definitive = res.status === 403 &&
        ((d && d.reason === "khusus-pemilik") ||
         (sessionRole && sessionRole !== "owner"));
      if(definitive)
        $("#admin-session-role").textContent = "Kasir · bukan pemilik";
      showAdminDenied(definitive,
        (d && d.error) || "Pengaturan kasir belum bisa dibuka. Coba lagi ya.");
      return;
    }
    cashierState = d;
    /* Sesi bootstrap PIN bersama bukan "Kasir": dia calon pemilik
       yang sedang pengaturan awal (keluhan label Rico). */
    $("#admin-session-role").textContent = d.bootstrap
      ? "Pemilik · pengaturan awal"
      : sessionRole === "owner" ? "Pemilik / Super Admin"
      : "Kasir · bukan pemilik";
    if(!d.canManage){ showAdminDenied(true); return; }
    setCashiersLoading(false);
    denied.hidden = true; renderCashiers(); form.hidden = false; applyAdminTab();
  }catch{
    showAdminDenied(false,
      "Server belum terjangkau. Cek internet, lalu muat ulang halaman ini.");
  }
}
function renderCashiers(){
  const d = cashierState; if(!d) return;
  const hint = $("#cashier-hint");
  const list = d.cashiers || [];
  const owners = list.filter(c => c.role === "owner").length;
  $("#cashier-summary").textContent = list.length
    ? `${list.length} akun · ${owners} pemilik · ${list.length - owners} kasir`
    : "";
  if(d.bootstrap){
    hint.textContent = "Buat Pemilik pertama di sini. Sesudah itu keluar, lalu masuk pakai akun Pemilik untuk membuka Laporan keuangan.";
    $("#cashier-role").value = "owner";
    $("#cashier-save").textContent = "Buat Pemilik pertama";
  }else{
    hint.textContent = "PIN bersama sudah mati. Tambah kasir, ganti PIN lewat tombol Ganti PIN, atau hapus kasir di sini.";
    if(!$("#cashier-name").value) $("#cashier-role").value = "cashier";
    $("#cashier-save").textContent = "Simpan kasir";
  }
  $("#cashier-list").innerHTML = list.length
    ? list.map(c => {
        const soleOwner = c.role === "owner" && owners <= 1;
        const isSelf = sessionUser &&
          c.name.toLowerCase() === sessionUser.toLowerCase();
        const del = soleOwner
          ? '<span class="hint sole-owner">Pemilik terakhir</span>'
          : isSelf
            ? '<span class="hint sole-owner">Akun Anda</span>'
            : `<button type="button" class="btn danger" data-cashier-del="${escHtml(c.name)}">Hapus</button>`;
        return `<div class="cashier-row"><span class="avatar" aria-hidden="true">${escHtml((c.name || "?").trim().charAt(0).toUpperCase())}</span><span class="cashier-meta"><strong>${escHtml(c.name)}</strong><span class="role-badge${c.role === "owner" ? " owner" : ""}">${c.role === "owner" ? "Pemilik" : "Kasir"}</span></span><span class="cashier-actions"><button type="button" class="btn" data-cashier-edit="${escHtml(c.name)}" data-cashier-role="${escHtml(c.role)}">Ganti PIN</button>${del}</span></div>`;
      }).join("")
    : '<p class="hint">Belum ada kasir terdaftar.</p>';
  document.querySelectorAll("[data-cashier-edit]").forEach(b => {
    b.onclick = () => {
      $("#cashier-name").value = b.dataset.cashierEdit;
      $("#cashier-role").value = b.dataset.cashierRole;
      $("#cashier-pin").value = ""; $("#cashier-pin2").value = "";
      $("#cashier-error").hidden = true;
      $("#cashier-pin").focus();
      $("#cashier-pin").scrollIntoView({ behavior: "smooth", block: "center" });
      toast(`Isi PIN baru untuk ${b.dataset.cashierEdit}, dua kali ya.`);
    };
  });
  document.querySelectorAll("[data-cashier-del]").forEach(b => {
    b.onclick = async () => {
      if(!confirm(`Hapus kasir ${b.dataset.cashierDel}? Dia tidak bisa masuk lagi.`)) return;
      try{
        const res = await fetch("/api/cashiers", { method: "DELETE",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: b.dataset.cashierDel,
            currentPin: $("#cashier-current-pin").value.trim() }) });
        const r = await res.json().catch(() => null);
        if(res.ok && r && r.ok){ toast(`${b.dataset.cashierDel} sudah dihapus.`); loadCashiers(); }
        else toast((r && r.error) || "Gagal menghapus kasir.");
      }catch{ toast("Server belum terjangkau. Coba lagi ya."); }
    };
  });
}
$("#unlock-login").onclick = async () => {
  const btn = $("#unlock-login"); btn.disabled = true;
  try{
    const res = await fetch("/api/cashiers", { method: "POST",
      cache: "no-store", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "unlock-login" }) });
    const d = await res.json().catch(() => null);
    toast(res.ok && d && d.ok
      ? (d.message || "Kunci login dibuka.")
      : (d && d.error) || "Kunci login belum bisa dibuka. Coba lagi ya.");
  }catch{ toast("Server belum terjangkau. Coba lagi ya."); }
  btn.disabled = false;
};
$("#cashier-form").onsubmit = async e => {
  e.preventDefault();
  const name = $("#cashier-name").value.trim();
  const pin = $("#cashier-pin").value.trim();
  const pin2 = $("#cashier-pin2").value.trim();
  const role = $("#cashier-role").value;
  const wasBootstrap = !!(cashierState && cashierState.bootstrap);
  const er = $("#cashier-error"); er.hidden = true;
  if(!name || !/^[A-Za-z0-9@]{6,32}$/.test(pin)){
    er.textContent = "Nama wajib diisi, PIN wajib 6–32 huruf/angka/@.";
    er.hidden = false; return;
  }
  if(pin !== pin2){
    er.textContent = "PIN baru dan ulangannya belum sama. Cek lagi ya.";
    er.hidden = false; $("#cashier-pin2").focus(); return;
  }
  const btn = $("#cashier-save"); btn.disabled = true;
  try{
    const res = await fetch("/api/cashiers", { method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, pin, role,
        currentPin: $("#cashier-current-pin").value.trim() }) });
    const d = await res.json().catch(() => null);
    if(res.ok && d && d.ok){
      $("#cashier-pin").value = ""; $("#cashier-pin2").value = "";
      $("#cashier-current-pin").value = "";
      $("#cashier-name").value = ""; $("#cashier-role").value = "cashier";
      if(wasBootstrap) bootstrapAvailable = false;
      const notice = $("#cashier-notice");
      if(wasBootstrap){
        notice.textContent = `Pemilik ${name} sudah dibuat dan PIN bersama sudah mati. Tekan Keluar, lalu masuk lagi pakai nama + PIN pemilik ini supaya menu Laporan keuangan terbuka.`;
        notice.hidden = false;
        toast(`Pemilik ${name} dibuat. Keluar, lalu masuk pakai akun pemilik ya.`);
      }else{
        notice.hidden = true;
        toast(d.message || "Kasir disimpan.");
      }
      loadCashiers();
    }else{
      er.textContent = (d && d.error) || "Gagal menyimpan kasir.";
      er.hidden = false;
    }
  }catch{ er.textContent = "Server belum terjangkau. Coba lagi ya."; er.hidden = false; }
  btn.disabled = false;
};

function clearPinFields(){
  /* PIN baru tidak boleh terisi autofill saat halaman dibuka. */
  $("#cashier-pin").value = ""; $("#cashier-pin2").value = "";
}
const LAST_OWNER_KEY = "tillora-last-owner-name";
function rememberOwnerName(name){ try{ const n=String(name||"").trim(); if(n)localStorage.setItem(LAST_OWNER_KEY,n); }catch{} }
function lastOwnerName(){ try{ return localStorage.getItem(LAST_OWNER_KEY)||""; }catch{ return ""; } }
function clearLoginFields(){
  /* Nama pemilik terakhir yang berhasil masuk diingat (nama saja,
     PIN tidak pernah disimpan); PIN selalu kosong. */
  const u=$("#admin-user"),p=$("#admin-pass"); if(u)u.value=lastOwnerName(); if(p)p.value="";
}
window.addEventListener("pageshow",()=>{if(!$("#admin-login").hidden)clearLoginFields();});
function showLogin(){
  clearPinFields(); clearLoginFields(); renderLoginHint();
  refreshBootstrapHint();
  sessionRole = null; sessionUser = ""; adminTab = "data";
  setCashiersLoading(false);
  $("#admin-denied").hidden = true;
  $("#cashier-form").hidden = true;
  $("#admin-panel").hidden = true;
  $("#admin-login").hidden = false;
  $("#admin-nav").hidden = true;
  $("#report-card").hidden = true;
}
function showPanel(session){
  if(session && session.user) rememberOwnerName(session.user);
  clearPinFields(); clearLoginFields();
  $("#admin-login").hidden = true;
  $("#admin-panel").hidden = false;
  sessionUser = session.user || "";
  $("#admin-session-user").textContent = session.user || "Pemilik";
  $("#admin-session-role").textContent =
    session.role === "owner" ? "Pemilik / Super Admin" : "Kasir";
  sessionRole = session.role || "cashier";
  /* Laporan keuangan + menu admin hanya untuk pemilik; server
     /api/admin-report tetap menolak kasir biasa (403) walau UI
     ini diakali. Bootstrap PIN bersama: buat Pemilik dulu. */
  const isOwner = sessionRole === "owner";
  $("#admin-nav").hidden = !isOwner;
  $("#report-card").hidden = true;
  adminTab = "data";
  /* Panel baru dibuka: mulai dari loading sampai server menjawab,
     kartu "bukan pemilik" sisa sesi sebelumnya tidak ikut tampil. */
  $("#admin-denied").hidden = true;
  if(!cashierState) setCashiersLoading(true);
  applyAdminTab();
  loadCashiers();
}
$("#admin-login-form").onsubmit = async e => {
  e.preventDefault();
  const user = $("#admin-user").value.trim();
  const pin = $("#admin-pass").value;
  const er = $("#admin-login-error"); er.hidden = true;
  try{
    const res = await fetch("/api/login", { method: "POST",
      cache: "no-store", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ user, pin }) });
    const d = await res.json().catch(() => null);
    $("#admin-pass").value = "";
    if(res.ok && d && d.authenticated){
      rememberOwnerName(d.user || user); showPanel({ user: d.user || user, role: d.role || "cashier" });
      return;
    }
    er.textContent = res.status === 401
        ? "Nama atau PIN pemilik salah. Coba lagi ya."
        : (d && d.error) || "Nama atau PIN pemilik salah. Coba lagi ya.";
    er.hidden = false;
  }catch{
    $("#admin-pass").value = "";
    er.textContent = "Server belum terjangkau. Cek internet, lalu coba lagi ya.";
    er.hidden = false;
  }
};
$("#admin-logout").onclick = async () => {
  try{
    await fetch("/api/logout", { method: "POST",
      credentials: "same-origin", cache: "no-store" });
  }catch{ /* sesi lokal tetap ditutup di bawah */ }
  cashierState = null; $("#report-body").innerHTML = ""; const ap=$("#admin-pass"); if(ap)ap.value=""; showLogin();
  toast("Sudah keluar dari Super Admin.");
};

(async () => {
  try{
    const res = await fetch("/api/session",
      { cache: "no-store", credentials: "same-origin" });
    const d = await res.json().catch(() => null);
    bootstrapAvailable = !!(d && d.bootstrapAvailable);
    if(d && d.authenticated) showPanel(d);
    else showLogin();
  }catch{ showLogin(); }
})();

/* ---------- Laporan keuangan (khusus pemilik) ----------
   Angka dihitung server (/api/admin-report) dari data bersama;
   halaman ini hanya menampilkan. Batas hari WIB sama dengan
   Laporan kasir supaya angkanya cocok. */
const rp = n => "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID");
const wibFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta",
  year: "numeric", month: "2-digit", day: "2-digit" });
function wibKey(d){
  const p = {};
  for(const x of wibFmt.formatToParts(d)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}
const addDaysKey = (key, n) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const fmtDay = key => new Date(key + "T12:00:00+07:00")
  .toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta",
    day: "numeric", month: "short", year: "numeric" });
const fmtTxTime = iso => new Date(iso).toLocaleString("id-ID",
  { timeZone: "Asia/Jakarta", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
let reportPreset = "month";
function reportRange(){
  const today = wibKey(new Date());
  if(reportPreset === "today") return { from: today, to: today };
  if(reportPreset === "week") return { from: addDaysKey(today, -6), to: today };
  if(reportPreset === "custom") return {
    from: $("#report-from").value || today,
    to: $("#report-to").value || today };
  return { from: today.slice(0, 8) + "01", to: today };
}
document.querySelectorAll("[data-report-preset]").forEach(chip => {
  chip.onclick = () => {
    reportPreset = chip.dataset.reportPreset;
    document.querySelectorAll("[data-report-preset]").forEach(x =>
      x.classList.toggle("on", x === chip));
    $("#report-custom").hidden = reportPreset !== "custom";
    if(reportPreset === "custom"){
      const today = wibKey(new Date());
      if(!$("#report-from").value) $("#report-from").value = today.slice(0, 8) + "01";
      if(!$("#report-to").value) $("#report-to").value = today;
    }else loadReport();
  };
});
$("#report-custom").onsubmit = e => { e.preventDefault(); loadReport(); };
$("#report-refresh").onclick = () => loadReport();

async function loadReport(){
  if(sessionRole !== "owner") return;
  const { from, to } = reportRange();
  const body = $("#report-body");
  $("#report-period").textContent =
    (from === to ? fmtDay(from) : `${fmtDay(from)} sampai ${fmtDay(to)}`) + " (WIB)";
  $("#report-csv").href =
    `/api/admin-report?from=${from}&to=${to}&format=csv`;
  body.innerHTML = '<p class="hint">Memuat laporan…</p>';
  try{
    const res = await fetch(`/api/admin-report?from=${from}&to=${to}`,
      { cache: "no-store", credentials: "same-origin" });
    const d = await res.json().catch(() => null);
    if(res.status === 401){ showLogin(); return; }
    if(!res.ok || !d || !d.ok){
      body.innerHTML = `<p class="field-error">${escHtml(
        (d && d.error) || "Laporan belum bisa dibuka. Coba lagi ya.")}</p>`;
      return;
    }
    renderReport(d);
  }catch{
    body.innerHTML = '<p class="field-error">Server belum terjangkau. ' +
      'Cek internet, lalu tekan Perbarui ya.</p>';
  }
}
function kpi(label, value, sub){
  return `<div class="kpi"><span>${escHtml(label)}</span>` +
    `<strong>${escHtml(value)}</strong>` +
    (sub ? `<small>${escHtml(sub)}</small>` : "") + "</div>";
}
/* Label batang tanpa "Rp": ribuan (175), juta jadi 1,5jt. */
function fmtDayVal(total){
  if(!total) return "";
  const ribu = Math.round(total / 1000);
  if(ribu >= 1000)
    return (ribu / 1000).toFixed(1).replace(".", ",").replace(/,0$/, "") + "jt";
  return String(ribu);
}
function renderReport(d){
  const s = d.summary || {};
  const maxDay = Math.max(1, ...(d.byDay || []).map(x => x.total));
  const list = (title, rows, empty, sub) =>
    `<h3>${escHtml(title)}` +
    (sub ? ` <small class="h3-sub">${escHtml(sub)}</small>` : "") +
    `</h3>` + (rows.length ? rows.join("") :
      `<p class="hint">${escHtml(empty)}</p>`);
  $("#report-body").innerHTML =
    `<div class="kpi-grid">` +
      kpi("Omzet lunas", rp(s.omzet), `${s.orders || 0} pesanan dibayar`) +
      kpi("Rata-rata pesanan", rp(s.average)) +
      kpi("Item terjual", String(s.itemsSold || 0),
        `${s.customers || 0} pelanggan`) +
      kpi("Dibatalkan", rp(s.voidTotal),
        `${s.voidCount || 0} struk · tidak masuk omzet`) +
    `</div>` +
    `<p class="hint">Subtotal kotor ${rp(s.gross)} · diskon member ` +
      `${rp(s.discount)} · omzet bersih ${rp(s.omzet)}.</p>` +
    list("Per cara bayar", (d.byMethod || []).map(m =>
      `<p class="fin-row"><strong>${escHtml(m.method)}</strong>` +
      `<span class="hint">${m.orders} pesanan</span>` +
      `<strong class="fin-num">${rp(m.total)}</strong></p>`),
      "Belum ada penjualan pada periode ini.") +
    list("Per kasir", (d.byCashier || []).map(c =>
      `<p class="fin-row"><strong>${escHtml(
        c.cashier === "Utama" ? "Utama (PIN lama)" : c.cashier)}</strong>` +
      `<span class="hint">${c.orders} pesanan` +
      (c.voidCount ? ` · batal ${c.voidCount} (${rp(c.voidTotal)})` : "") +
      `</span><strong class="fin-num">${rp(c.total)}</strong></p>`),
      "Belum ada penjualan pada periode ini.") +
    list("Menu terlaris", (d.topItems || []).map(i =>
      `<p class="fin-row top-row"><strong class="top-name">${escHtml(i.name)}</strong>` +
      `<span class="hint top-qty">${i.qty} terjual</span>` +
      `<strong class="fin-num">${rp(i.total)}</strong></p>`),
      "Belum ada menu terjual pada periode ini.", "sebelum diskon member") +
    `<h3>Penjualan per hari <small class="h3-sub">(ribu rupiah)</small></h3>` +
    ((d.byDay || []).some(x => x.total > 0)
      ? `<div class="day-scroll"><div class="day-bars">` + d.byDay.map(x =>
          `<div class="day-bar" title="${escHtml(fmtDay(x.day))}: ${rp(x.total)}">` +
          `<span class="day-val">${fmtDayVal(x.total)}</span>` +
          `<div class="day-fill" style="height:${x.total ? Math.max(6, x.total / maxDay * 100) : 2}%"></div>` +
          `<span class="day-date">${escHtml(x.day.slice(8))}</span></div>`).join("") +
        `</div></div>`
      : '<p class="hint">Belum ada penjualan untuk ditampilkan.</p>') +
    list("Transaksi terakhir", (d.transactions || []).map(x =>
      `<p class="fin-row tx-row${x.status === "void" ? " voided" : ""}">` +
      `<span><strong>${escHtml(x.customer)}</strong>` +
      `<small class="tx-meta">` +
      `<span class="tx-line">${escHtml(x.receiptNo)} · ` +
      `${escHtml(fmtTxTime(x.date))} WIB</span>` +
      `<span class="tx-line">${escHtml(x.method)} · Kasir ` +
      `${escHtml(x.cashier)} · ` +
      (x.status === "void"
        ? `Dibatalkan${x.voidReason ? ": " + escHtml(x.voidReason) : ""}`
        : "Lunas") + `</span></small></span>` +
      `<strong class="fin-num">${rp(x.total)}</strong></p>`),
      "Belum ada transaksi pada periode ini.") +
    ((d.transactions || []).length
      ? `<p class="hint tx-note">Lihat struk atau batalkan transaksi ` +
        `lewat halaman kasir.</p>`
      : "") +
    (d.truncated
      ? `<p class="hint">Menampilkan ${d.transactions.length} dari ` +
        `${d.totalRows} transaksi. Unduh CSV untuk daftar lengkapnya.</p>`
      : "") +
    (d.note ? `<p class="hint">${escHtml(d.note)}</p>` : "");
  /* Grafik sebulan digeser ke tanggal terbaru. */
  const dayScroll = document.querySelector(".day-scroll");
  if(dayScroll) dayScroll.scrollLeft = dayScroll.scrollWidth;
}

/* Owner Copilot: tanya penjualan/stok periode laporan terpilih.
   Server penjaga terakhir (kasir 403); angka dari fakta server. */
document.querySelectorAll("[data-copilot-q]").forEach(b => {
  b.onclick = () => { $("#copilot-q").value = b.dataset.copilotQ;
    $("#copilot-form").requestSubmit(); };
});
$("#copilot-form").onsubmit = async e => {
  e.preventDefault();
  if(sessionRole !== "owner") return;
  const q = $("#copilot-q").value.trim();
  const box = $("#copilot-answer");
  if(!q){ box.innerHTML = '<p class="field-error">Tulis dulu pertanyaannya ya.</p>'; return; }
  const btn = $("#copilot-send"); btn.disabled = true;
  box.innerHTML = '<p class="hint">Copilot lagi membaca data periode ini…</p>';
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try{
    const { from, to } = reportRange();
    const res = await fetch("/api/ai/owner-copilot", { method:"POST",
      cache:"no-store", credentials:"same-origin",
      headers:{ "content-type":"application/json" }, signal:ctrl.signal,
      body:JSON.stringify({ question:q, from, to }) });
    const d = await res.json().catch(() => null);
    if(res.status === 401){ showLogin(); return; }
    if(!res.ok || !d || !d.ok){
      box.innerHTML = `<p class="field-error">${escHtml(
        (d && d.error) || "Copilot belum bisa menjawab. Coba lagi ya.")}</p>`;
      return;
    }
    const eyebrow = $("#copilot-eyebrow");
    if(eyebrow) eyebrow.textContent = "OWNER COPILOT" +
      (d.provider ? " · AI " + String(d.provider).toUpperCase() : " · LOKAL");
    const provider = (d.provider ? `dibantu AI ${d.provider}` : "bantuan lokal") +
      (d.provider && d.sentenceSource === "lokal" ? " · kalimat lokal" : "");
    const secs = ((d.latencyMs || (Date.now()-started))/1000).toFixed(1).replace(".",",");
    box.innerHTML =
      `<p class="hint">${escHtml(provider)} · ${secs} dtk · read-only</p>` +
      `<p>${escHtml(d.summary || "")}</p>` +
      (d.facts || []).map(f =>
        `<p class="fin-row copilot-fact${f.tone==="warning"?" warn":""}">` +
        `<strong>${escHtml(f.label)}</strong>` +
        `<span>${escHtml(f.text)}</span></p>`).join("") +
      (d.recommendation
        ? `<p class="notice${d.warning?" warn":""}">${escHtml(d.recommendation)}</p>` : "");
  }catch(err){
    box.innerHTML = '<p class="field-error">' + (err && err.name === "AbortError"
      ? "Copilot kelamaan menjawab (8 detik). Coba lagi ya."
      : "Server belum terjangkau. Cek internet, lalu coba lagi ya.") + '</p>';
  }finally{
    clearTimeout(timer);
    btn.disabled = false;
  }
};
