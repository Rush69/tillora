# Tillora

AI copilot untuk operasional bisnis (kasir UMKM satu layar) untuk **Nebius AI Builder Hackathon**
($50.000, deadline 12 Mar 2027 03:00 WIB). Ketik bahasa natural —
*"2 kopi 1 croissant untuk Ibu Rina"* — draft transaksi terisi di Live
Ticket. AI juga memberi insight report (terlaris, stok menipis, saran
promo) dan mengisi draft master dari teks bebas.

**Prinsip keamanan:** AI hanya membuat draft/insight. Bayar, simpan
final, dan void selalu keputusan manusia. Harga yang diubah dari master
ditandai badge **Edited** + snapshot harga asli. Transaksi lunas tidak
bisa di-undo, hanya **Void** dengan alasan wajib.

Konsep UI: **Tactile Ledger** (tanpa sidebar, Live Ticket). Nama produk: **Tillora** — tidak membatasi produk hanya aplikasi kasir, AI sebagai inti.

## Cara jalan

```bash
cp .env.example .env   # isi NEBIUS_API_KEY bila punya; kosong = fallback lokal
npm start              # http://localhost:4173
npm test               # 8 test parser + endpoint
```

Tanpa dependency npm — Node ≥18 stdlib saja. Login kasir memakai
PIN server (env `TILLORA_PIN`, lihat bagian Kunci PIN).

## Mode AI (jujur di UI)

- `NEBIUS_API_KEY` terisi → **Nebius live**: OpenAI-compatible
  `POST https://api.tokenfactory.nebius.com/v1/chat/completions`,
  model default `nvidia/Nemotron-3_5-Lightning` (env `NEBIUS_MODEL`).
  ⚠️ Verifikasi nama model persis di katalog Token Factory akunmu
  sebelum demo — katalog bisa berubah.
- `NEBIUS_API_KEY` kosong tapi `GEMINI_API_KEY` terisi → **Gemini
  live** (cadangan demo, AI Studio free tier): `POST
  generativelanguage.googleapis.com/v1beta/models/<GEMINI_MODEL>:
  generateContent`, model default `gemini-2.5-flash`. Prioritas
  **Nebius > Gemini > lokal**; Nebius gagal pun Gemini dicoba.
  ⚠️ Gemini BUKAN pengganti Nebius untuk submit — Token Factory
  tetap wajib, label UI menyebut provider apa adanya.
- Semua key kosong / timeout / error / JSON rusak → **fallback lokal**
  deterministik. Badge di header + meta tiap panel menampilkan mode,
  model, latensi, dan token bila ada. Tidak pernah diklaim live
  bila fallback.

## Arsitektur

```
public/            UI Tillora — konsep Tactile Ledger (login/dashboard/master/transaksi/report)
  manifest.webmanifest + sw.js  PWA installable (nama launcher: Tillora)
  assets/icons/    ikon launcher 192/512 any + maskable + Apple touch
  assets/app.js    state + sinkron database bersama, ticket, report, CSV
  assets/ai.js     panel AI copilot (draft transaksi, master, insight)
  assets/pwa.js    service worker + tombol Install saat prompt tersedia
server.js          HTTP stdlib: static + /api/health + /api/state + /api/ai/*
lib/auth.js        kunci PIN server + cookie sesi HttpOnly
lib/turso.js       database bersama Turso (Hrana HTTP, tanpa dependency)
lib/parser.js      parser lokal + insight lokal (fallback)
lib/nebius.js      adapter Token Factory, timeout, validasi JSON
test/              node --test
```

## PWA / Install aplikasi

Tillora bisa dipasang ke launcher HP sebagai aplikasi **Tillora**
(`name` + `short_name` manifest sama-sama `Tillora`, ikon logo T
192/512 `any` + `maskable`, tema `#1B4332`, latar `#F4F3EF`).
Tombol **Install aplikasi Tillora** hanya muncul bila browser
mengirim `beforeinstallprompt`; setelah terpasang tombol hilang.
Service worker menyimpan app shell untuk buka offline, tetapi
`/api/*` selalu network `no-store` dan request non-GET tidak
pernah masuk cache, jadi health/AI tidak basi.

Endpoint: `GET /api/health` (publik, status saja),
`POST /api/login`, `GET /api/session`, `POST /api/logout`,
`GET|PUT /api/state` (wajib sesi PIN),
`POST /api/ai/parse-transaction`, `POST /api/ai/parse-master`,
`POST /api/ai/insight`, `POST /api/ai/transcribe` (wajib sesi PIN).
AI tidak mengarang harga: item hasil AI dicocokkan ulang ke katalog,
harga selalu dari master.

## Database bersama (Turso)

Produk, pelanggan, transaksi, dan nomor invoice (`seq`) disimpan di
Turso (SQLite/libSQL) lewat `GET|PUT /api/state`, jadi browser dan
PWA melihat data yang sama. Tabel dibuat otomatis saat pertama
dipakai: `tillora_state` (versi + seq), `tillora_products`,
`tillora_customers`, `tillora_transactions`. Database kosong pertama
kali diisi dari data lokal/seed perangkat pertama yang membuka app
(migrasi seed). Dua perangkat menulis bersamaan: server menggabung
(union) transaksi/pelanggan/menu, status batal menang, stok tidak
hidup lagi — tidak menimpa buta. Draft pesanan belum dibayar dan
user kasir tetap per perangkat.

Aktifkan: buat database gratis di turso.tech (tanpa kartu), lalu di
Vercel project → Settings → Environment Variables isi
`TURSO_DATABASE_URL` (Database URL dari halaman Connect) dan
`TURSO_AUTH_TOKEN` (Create Token, Read & Write), Production, Save,
lalu redeploy. `GET /api/health` menunjukkan `dbConfigured`,
`dbMissing`, `dbMode` dengan jujur; selama env belum lengkap app
tetap jalan localStorage dan Beranda berlabel data lokal. Token
tidak pernah dikirim ke browser.

## Kunci PIN server

Data bersama hanya bisa dibaca/diubah kasir yang masuk. Pemilik
mengisi `TILLORA_PIN` sendiri di Vercel project → Settings →
Environment Variables (Production, Secret) lalu redeploy — PIN
tidak pernah diminta/ditampilkan di chat atau repo. Login benar
memberi cookie sesi `HttpOnly; SameSite=Lax; Secure` (di HTTPS)
12 jam; `GET|PUT /api/state` dan `/api/ai/*` tanpa sesi ditolak
401. PIN diganti = sesi lama otomatis mati. `GET /api/health`
jujur menampilkan `pinConfigured` + `authMode` tanpa membocorkan
PIN. Untuk demo/juri, bagikan PIN demo terpisah lewat jalur
privat (mis. kolom catatan submission), jangan tulis di repo/README.
Selama `TILLORA_PIN` belum diatur, data bersama **terkunci** (503)
dan app hanya jalan localStorage per perangkat dengan label
"belum aman" — fallback lokal, bukan demo terbuka.

## Demo flow 3 menit

1. Login → Dashboard headline omzet + activity tape (15 dtk).
2. Transaksi: ketik `2 kopi 1 croissant untuk Ibu Rina` di AI Copilot
   → draft masuk Live Ticket, badge mode/model/latensi terlihat (45 dtk).
3. Ubah satu harga → badge Edited; tekan **F8** → struk LUNAS (30 dtk).
4. Master: `produk Kopi Susu harga 18000 kategori Minuman` → draft
   3 field terisi → Simpan (30 dtk).
5. Report: chip Bulan Ini → **Minta insight** → terlaris/stok/promo →
   Export CSV 1 klik dengan metadata (45 dtk).
6. Tutup: approval manusia + audit void/edited (15 dtk).

## Deploy

Server membaca `PORT` (default 4173) dan `HOST` (default `0.0.0.0`)
dari env. Health check: `GET /api/health` → JSON `ok`, mode AI, model.
Input suara memakai MediaRecorder di browser: tombol **Suara** mulai
merekam, **Berhenti** mengirim rekaman ke `/api/ai/transcribe` untuk
transkrip server (Nebius Whisper, atau Gemini audio inline bila hanya
`GEMINI_API_KEY` yang terpasang; bahasa Indonesia). Tanpa key AI
transkrip suara **belum aktif** — UI mengatakannya terus terang dan
kasir tetap ketik manual; jangan klaim suara live sebelum key
terpasang dan teruji di HP (format webm/opus bisa ditolak Gemini). Hasil transkrip hanya mengisi kolom AI; kasir cek lalu
tekan Isi pesanan.

Tanpa key AI app tetap jalan dengan fallback lokal (badge jujur di
UI) — key hanya diisi di dashboard platform, tidak di repo/chat.
Di Vercel: Settings > Environment Variables (Production) tambah
`GEMINI_API_KEY` (dan `GEMINI_MODEL` bila mau), lalu redeploy;
`/api/health` harus menunjukkan `aiMode:"gemini-live"`.

| Env | Wajib | Keterangan |
|---|---|---|
| `PORT` | tidak | Disuntik platform (Render/Railway); lokal 4173 |
| `HOST` | tidak | Default `0.0.0.0` |
| `NEBIUS_API_KEY` | untuk AI live | Token Factory; prioritas pertama |
| `GEMINI_API_KEY` | cadangan demo | AI Studio free tier; dipakai bila Nebius kosong/gagal |
| `GEMINI_MODEL` | tidak | Default `gemini-2.5-flash` |
| `NEBIUS_MODEL` | tidak | Default `nvidia/Nemotron-3_5-Lightning`, verifikasi katalog |
| `NEBIUS_BASE_URL` | tidak | Default `https://api.tokenfactory.nebius.com/v1` |
| `NEBIUS_TIMEOUT_MS` | tidak | Default 12000 |
| `NEBIUS_WHISPER_MODEL` | tidak | Default `openai/whisper-large-v3`, verifikasi katalog; suara butuh `NEBIUS_API_KEY` |
| `TURSO_DATABASE_URL` | untuk data bersama | Database URL Turso (`libsql://...`); kosong = localStorage per perangkat |
| `TURSO_AUTH_TOKEN` | untuk data bersama | Token database Turso, hanya env server; jangan commit/kirim chat |
| `TILLORA_PIN` | untuk data bersama | PIN kasir server, diisi pemilik di Vercel; kosong=data bersama terkunci, app lokal saja belum aman |

**Render (Blueprint, `render.yaml` sudah siap):** push repo → Render
Dashboard → New → Blueprint → pilih repo → isi `NEBIUS_API_KEY` saat
diminta (`sync: false`) → Apply. Health check `/api/health` otomatis.
Catatan: plan free bisa tidur saat idle, request pertama lambat.

**Docker (`Dockerfile` sudah siap):**

```bash
docker build -t tillora .
docker run --rm -p 4173:4173 -e NEBIUS_API_KEY=... tillora
curl http://localhost:4173/api/health
```

**Railway/Heroku-style (`Procfile` sudah siap):** `web: node server.js`,
set env di dashboard platform, `PORT` disuntik otomatis.

Verifikasi setelah deploy: buka URL publik, `GET /api/health` harus
`ok:true` dan `aiMode` sesuai key, lalu jalankan demo flow di atas.

## Submission checklist Devpost

- [ ] Akun Nebius + API key Token Factory + kredit/Builder Program
- [ ] Verifikasi nama model NVIDIA persis + bukti call live (screenshot meta)
- [ ] Deploy publik (server Node ini / Nebius AI Cloud) + URL demo
- [ ] Repo publik + README ini + .env.example (tanpa key)
- [ ] Video demo <3 menit (flow di atas, label mode AI jujur)
- [ ] Isi Devpost dari SUBMIT-PACK.md, verifikasi track resmi
- [ ] Submit sebelum 12 Mar 2027 03:00 WIB

## Belum live (jujur)

Key/kredit Nebius belum ada di workspace ini — yang terverifikasi baru
fallback lokal + adapter. Video, stok berkurang sungguhan, pajak,
dan export Excel/PDF belum ada. Auth = satu PIN kasir bersama
(bukan akun per kasir); cukup demo/toko kecil, bukan multi-tenant.

## Deploy alternatif tanpa kartu

### Vercel (serverless, disarankan untuk Nebius live)
Repo ini siap Vercel: `public/` static + `api/health.js` dan
`api/ai/{parse-transaction,parse-master,insight}.js` (reuse
`lib/ai-service.js` → parser + adapter Nebius), `vercel.json` maxDuration 30.
Langkah: vercel.com → Add New Project → Import `Rush69/tillora` →
Framework Preset: Other → Environment Variables: `NEBIUS_API_KEY`
(+ opsional `NEBIUS_MODEL`) → Deploy. Tanpa key tetap jalan mode
fallback lokal jujur. Verifikasi `GET /api/health`.

### GitHub Pages (static fallback)
`docs/` adalah salinan `public/` (+ `.nojekyll`). Aktifkan:
repo Settings → Pages → Deploy from a branch → `main` / `/docs`.
URL: `https://rush69.github.io/tillora/`. Di Pages tidak ada `/api`,
jadi AI otomatis fallback parser browser dan UI berlabel
"Fallback lokal (static) · parser browser — Nebius tidak terhubung"
(bukan Nebius live). Setelah mengubah `public/`, jalankan
`node scripts/build-docs.js` lalu commit `docs/` lagi.
