# SUBMIT-PACK — Nebius AI Builder (draft, belum submit)

- **Nama:** Tillora
- **Tagline:** Kasir UMKM satu layar — ketik seperti ngomong, AI isi draft, manusia yang bayar.
- **Track:** ⚠️ tebakan — Coding and Agentic Engineering / AI app.
  Verifikasi nama track resmi di halaman Devpost sebelum submit.
- **Deadline:** 12 Mar 2027 03:00 WIB · Prize $50.000 (grand $20.000)

## Deskripsi (draft Devpost, Inggris)

Tillora is an AI-first operations copilot with a one-screen point-of-sale for Indonesian small
businesses with an AI copilot powered by Nebius Token Factory running
an NVIDIA Nemotron model. Cashiers type naturally — "2 kopi 1
croissant untuk Ibu Rina" — and the draft fills the Live Ticket.
The AI also drafts master data from free text and explains the
monthly report: best sellers, low stock, and a concrete promo idea.

AI never finalizes money. Every AI output is a draft a human approves:
payment, saving, and voiding stay human decisions. Edited prices carry
an audit badge with the original master-price snapshot; paid receipts
can only be voided with a mandatory reason. When the Nebius key is
absent or a call fails, a deterministic local parser takes over and
the UI honestly labels the mode, model, and latency — never claiming
live AI it did not run.

## Tech stack

Node.js stdlib server (zero dependencies), vanilla JS UI
(Tactile Ledger UI concept), Nebius Token Factory OpenAI-compatible API,
NVIDIA Nemotron (default `nvidia/Nemotron-3_5-Lightning`, env-configurable),
localStorage demo data, CSV export with audit metadata.

## Yang harus dilengkapi sebelum submit

URL demo deploy, repo publik, video <3 menit, bukti Nebius live
(key + kredit + nama model terverifikasi), track resmi.
