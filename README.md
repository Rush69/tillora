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

Tanpa dependency npm — Node ≥18 stdlib saja. Login demo: pengguna apa
pun + kata sandi apa pun (auth sungguhan belum ada).

## Mode AI (jujur di UI)

- `NEBIUS_API_KEY` terisi → **Nebius live**: OpenAI-compatible
  `POST https://api.tokenfactory.nebius.com/v1/chat/completions`,
  model default `nvidia/Nemotron-3_5-Lightning` (env `NEBIUS_MODEL`).
  ⚠️ Verifikasi nama model persis di katalog Token Factory akunmu
  sebelum demo — katalog bisa berubah.
- Key kosong / timeout / error / JSON rusak → **fallback lokal**
  deterministik. Badge di header + meta tiap panel menampilkan mode,
  model, latensi, dan token bila ada. Tidak pernah diklaim live
  bila fallback.

## Arsitektur

```
public/            UI Tillora — konsep Tactile Ledger (login/dashboard/master/transaksi/report)
  manifest.webmanifest + sw.js  PWA installable (nama launcher: Tillora)
  assets/icons/    ikon launcher 192/512 any + maskable + Apple touch
  assets/app.js    state demo localStorage, ticket, report, export CSV
  assets/ai.js     panel AI copilot (draft transaksi, master, insight)
  assets/pwa.js    service worker + tombol Install saat prompt tersedia
server.js          HTTP stdlib: static + /api/health + /api/ai/*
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

Endpoint: `GET /api/health`, `POST /api/ai/parse-transaction`,
`POST /api/ai/parse-master`, `POST /api/ai/insight`.
AI tidak mengarang harga: item hasil AI dicocokkan ulang ke katalog,
harga selalu dari master.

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
transkrip server Nebius Whisper (bahasa Indonesia). Tanpa
`NEBIUS_API_KEY` transkrip suara **belum aktif** — UI mengatakannya
terus terang dan kasir tetap ketik manual; jangan klaim suara live
sebelum key terpasang dan nama model Whisper terverifikasi di katalog
Token Factory. Hasil transkrip hanya mengisi kolom AI; kasir cek lalu
tekan Isi pesanan.

Tanpa `NEBIUS_API_KEY` app tetap jalan dengan fallback lokal (badge
jujur di UI) — key hanya diisi di dashboard platform, tidak di repo.

| Env | Wajib | Keterangan |
|---|---|---|
| `PORT` | tidak | Disuntik platform (Render/Railway); lokal 4173 |
| `HOST` | tidak | Default `0.0.0.0` |
| `NEBIUS_API_KEY` | untuk AI live | Token Factory; kosong = fallback lokal |
| `NEBIUS_MODEL` | tidak | Default `nvidia/Nemotron-3_5-Lightning`, verifikasi katalog |
| `NEBIUS_BASE_URL` | tidak | Default `https://api.tokenfactory.nebius.com/v1` |
| `NEBIUS_TIMEOUT_MS` | tidak | Default 12000 |
| `NEBIUS_WHISPER_MODEL` | tidak | Default `openai/whisper-large-v3`, verifikasi katalog; suara butuh `NEBIUS_API_KEY` |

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
fallback lokal + adapter. Deploy publik, video, auth sungguhan, stok
berkurang sungguhan, pajak, dan export Excel/PDF belum ada.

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
