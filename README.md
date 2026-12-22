# Tillora

**Nebius powers the language. Tillora guards the math.**

Tillora is an AI checkout and owner copilot for busy Indonesian cafes,
built for the Nebius AI Builder Hackathon. A cashier types or speaks an
order in natural Indonesian — *"2 kopi 1 croissant untuk Ibu Rina"* —
and **NVIDIA Nemotron on Nebius Token Factory** turns that sentence into
cart items, quantities, and the customer name. Owners get a separate
super-admin with financial reports and a read-only **Owner Copilot** that
answers questions like *"what sells and what should I restock?"*

On the live demo store (figures below are a recorded snapshot of
demo data on 22 Dec 2026 — they change as demo transactions are
added and are not a real cafe's results), across its quick
questions ("Menu laris & restok" and "Omzet periode ini"),
Owner Copilot connects signals
a plain report does not: best seller #3 (Croissant Mentega) and #5 (Cinnamon Roll)
are sold out, #1 (Kopi Susu Gula Aren) has 2 left, member discounts
are 4.0% of gross, and one peak day contributed 51.1% of period
revenue — every figure server-computed, Nemotron only selects which
facts to surface.

- Live demo: https://tillora-seven.vercel.app (login required, see
  [Judge access](#judge-access))
- Repository: https://github.com/Rush69/tillora
- Demo video: __YOUTUBE_PUBLIC_URL__ (1:49, recorded phone run)

## The core idea: AI proposes, code decides

A language model should never be trusted with money. Tillora splits the
work strictly:

| Layer | Who | What it may do |
|---|---|---|
| Language | Nemotron (Nebius Token Factory) | Pick SKUs + quantities from the catalog, pick fact IDs for owner answers, draft summaries |
| Money & stock | Deterministic server code | Prices from the catalog only, member discount, totals, change, stock caps, receipt numbers |
| Final decision | Human | Payment, saving, voiding (owner-only, reason required) |

Concretely:

- The model returns **SKUs and quantities only** — never prices. Every
  item is re-matched against the live catalog; unknown or ambiguous
  items are flagged, not guessed (asking for "roti" asks back instead
  of picking a bread).
- Totals, the 5% member discount, change, and stock caps are recomputed
  server-side. Client-sent amounts are not trusted.
- Owner Copilot is **read-only**: Nemotron selects which server-computed
  facts to show (best sellers, critical stock, peak day, per-cashier
  averages, payment-method mix — cash / QRIS / bank transfer,
  whichever methods appear in the data). Any AI sentence containing a number is
  rejected and replaced with a deterministic summary, so displayed
  figures always come from store data. Unsupported claims (e.g. "QRIS is
  faster/safer") are also rejected — Tillora only states what it records.
- Every AI answer is labelled with the **actual provider and latency**
  (Nebius / Gemini fallback / local). Fallback is never dressed up as
  live AI.

## Nebius / Nemotron architecture

```
Cashier phone (PWA, Indonesian UI)
  │  type or speak (on-device Web Speech; Gemini audio fallback)
  ▼
Vercel serverless API (Node.js, zero npm dependencies)
  ├─ POST https://api.tokenfactory.nebius.com/v1/chat/completions
  │    model: nvidia/Nemotron-3_5-Lightning  (env: NEBIUS_MODEL)
  │    direct Token Factory call, no third-party router
  ├─ deterministic guardrails: SKU re-match, stock caps, totals,
  │  number-free AI sentences, provider/latency labels
  ├─ local Indonesian parser (instant fill + offline fallback)
  └─ Turso (libSQL) shared store: menu, customers, transactions,
     cashier accounts (scrypt-hashed PINs), append-only audit log
```

Provider priority is **Nebius → Gemini → local**, with short timeouts so
the checkout line never waits on a model: a confident local parse fills
the cart instantly and Nebius verifies in the background; if AI is
offline, the local parser takes over and the UI says so honestly.

Phone-proved on the live deployment (22 Dec 2026): warm Nebius order
parsing and Owner Copilot answers at **0.5–0.8 s**, labelled
"AI Nebius" in the UI. A cold/first parse can take several seconds
(~9 s observed in the recorded demo run, within the 12 s budget) —
the video labels this honestly ("Cold parse: seconds · warm
0.5-0.8 s"), and a confident local parse fills the cart instantly
while Nebius verifies in the background.

### Why Nemotron, why Token Factory

Checkout extraction is a short, strict JSON task, not open-ended chat.
We chose NVIDIA Nemotron-3.5-Lightning on Nebius Token Factory because
it is a small, fast model that fits that contract: phone-proved
warm 0.5–0.8 s responses on the live deployment (cold/first parse
can take several seconds) keep the checkout line
moving, and a direct OpenAI-compatible Token Factory call (no
third-party router) keeps the integration auditable — one endpoint,
one model ID, server-side key. Larger reasoning models would add
latency and cost without adding safety here, because safety comes
from the deterministic guardrails, not from model size.

### Why not just the local parser?

The local Indonesian parser is a safety net, not the product. It
handles known phrasings instantly and offline, but every new slang
word, typo pattern, mixed-language order, or implicit quantity
needs another hand-written rule, and it cannot answer free-form
owner questions at all. Nemotron handles novel language variation
without rule additions and selects facts for open-ended Copilot
questions; the parser stays as instant-fill and offline fallback,
labelled honestly. On the 36 known regression cases the local parser
still leads (36/36 vs raw Nemotron 26/36 and 32/36 with guardrails,
measured live 22 Dec 2026); Nemotron is kept for language variation
the parser has never seen and for free-form Owner Copilot questions,
not for a measured accuracy gap on known phrasings.

### Two strict output contracts

1. **Order parsing** — the model may return only
   `{"customerName": string|null, "items": [{"code": string, "qty": number}], "unknown": [string]}`.
   `code` is the catalog SKU: codes must come from the catalog sent
   in the prompt; prices are
   never in the contract. Ambiguous items (e.g. bare "roti") go to
   `unknown` and the cashier is asked, not guessed for.
2. **Owner Copilot** — the model may return only
   `{"factIds": [string], "sentence": string}`: 2–5 IDs copied from
   the server-computed fact list, plus one optional number-free
   sentence. Figures are rendered by the server from those facts.

### Actual call parameters (from code, not marketing)

- `POST https://api.tokenfactory.nebius.com/v1/chat/completions`,
  model `nvidia/Nemotron-3_5-Lightning` (env-overridable).
- `temperature: 0`, `chat_template_kwargs: {enable_thinking: false}`
  on every Nebius call — short JSON, no reasoning detour.
- `max_tokens`: 500 for order parsing, 160 for Owner Copilot
  (hard-capped at 900 in the adapter).
- Timeouts: 8 s per parse attempt (12 s total Nebius budget, one
  retry only on fast failures); Copilot 5 s attempt / 6 s budget.
  On timeout or bad JSON the chain falls back Nebius → Gemini →
  local, labelled honestly in the UI.
- No `response_format` is sent; JSON is requested by prompt
  contract, recovered by a tolerant extractor
  (fences/prose/trailing commas), and then strictly validated
  server-side. We do not claim a structured-output mode: whether
  Token Factory offers one for this model is not something we
  verified or rely on.

### A rejected answer, concretely

This actually happened: an earlier live Copilot answer claimed QRIS
was more popular *"because it is faster and safer"* — Tillora
records no payment duration or security incidents, so the claim was
unsupported. The validator now rejects it
(`copilotTextIssue(...) === "klaim-tidak-berdasar"`), along with any
sentence containing a number, invented menu names, or superlatives;
the deterministic summary is shown instead while valid factIds still
display. Covered by [`test/v57-copilot-gemini.test.js`](test/v57-copilot-gemini.test.js) (mocked model
reply *"QRIS lebih cepat dan lebih aman"* → `sentenceSource:
"lokal"`, claim absent from summary). See `lib/owner-copilot.js`.

Separately, Owner Copilot adversarial checks passed **11/11** on the live
deployment (22 Dec 2026, phone-tested): cross-language prompt
injection blocked read-only before the model (0.0 s, no PIN/stock/
price change), dual-intent questions (unrecorded net-profit margin
refusal + slowest menu; busiest day + fewest-order cashier),
discount-permission refusal, highest-average (not highest-total)
cashier, and explicit declines for unrecorded profit/payment-speed
claims. These were live phone checks, not unit tests in the file above.

### Where to verify in code

- Nebius adapter + call params: [`lib/nebius.js`](lib/nebius.js)
- Order/Copilot contracts + provider chain: [`lib/ai-service.js`](lib/ai-service.js)
- Copilot facts + sentence validator: [`lib/owner-copilot.js`](lib/owner-copilot.js)
- Rejection test: [`test/v57-copilot-gemini.test.js`](test/v57-copilot-gemini.test.js)
- Guardrail regression eval: [`eval/mini-eval.js`](eval/mini-eval.js),
  results [`eval/EVAL-REPORT.md`](eval/EVAL-REPORT.md)

### Screenshots

Real frames from the recorded phone run in the demo video (no
mockups; demo-store data as recorded on 22 Dec 2026, totals such
as Rp55.100 / Rp1.784.200 are that snapshot, not live figures):

![AI order input: "dibantu AI Nebius" with the spoken order sentence](docs/screenshots/ai-order-input.png)
![Checkout: AI-filled cart, member discount, Rp55.100 total](docs/screenshots/checkout-ai-nebius.png)
![Owner Copilot: "dibantu AI Nebius · 0,7 dtk · read-only", best sellers with critical stock](docs/screenshots/owner-copilot.png)
![Report: Bulan ini Rp1.784.200 with "Ringkasan otomatis · AI Nebius" badge](docs/screenshots/super-admin-report.png)

## Evaluation — honest scope

`eval/mini-eval.js` runs **36 Indonesian order sentences** against the
demo catalog (21 menu items). Results in `eval/EVAL-REPORT.md`:

| Path | Exact cases | SKU precision/recall | Price hallucinations | Avg latency | p95 latency |
|---|---|---|---|---|---|
| Deterministic local parser + guardrails | 36/36 | 100% / 100% | 0 (structural: prices come from catalog code) | 0.41 ms | 1.09 ms |
| Nebius Nemotron raw | 26/36 | 90.7% / 94.2% | 0 (SKU-only output) | 2.46 s | 2.68 s |
| Nebius Nemotron + Tillora guardrails | 32/36 | 92.9% / 100% | 0 (prices from catalog code) | 2.46 s | 2.68 s |

Latency scope: Nebius rows are the eval harness on our VM
(proxy included; both rows share the same model calls, guardrails
are local post-processing, so latency is identical by
construction). On the production phone, warm Nebius parse/Copilot
measured 0.5–0.8 s; a cold/first parse can take several seconds
(~9 s observed in the recorded run, within the 12 s budget).
Local-parser latency is in-process.

Please read this honestly:

- The 36/36 row in the demo video is a **guardrail regression test**
  of the deterministic code path — it is **not** a live Nemotron accuracy
  claim.
- The cases were written by the Tillora team, not a third-party
  benchmark. The first run scored 34/36; two real misses were fixed in
  the parser before the 36/36 re-run.
- Live Nebius run (22 Dec 2026, 36/36 calls succeeded, production prompt,
  temperature 0): raw Nemotron 26/36 exact; with Tillora guardrails
  32/36, SKU recall 100%, price hallucinations 0. Guardrails fixed
  stock caps, ambiguity, and customer matching; the 4 misses in that
  run were wrong extra items added by the model. That run predates
  the v60/v61 lexical-evidence drop (extra AI items with no lexical
  evidence in the cashier's sentence are now dropped,
  regression-tested). The live Nebius eval has not been re-run since
  that fix, so 32/36 stays the historical measured figure — no
  improved score is claimed.
  Eval-harness latency averaged 2.46 s (VM proxy included); on the
  production phone warm calls measured 0.5-0.8 s (cold/first parse
  can take several seconds, ~9 s observed in the recorded run). The local parser still wins
  on these known cases — Nemotron earns its place on novel phrasing
  and free-form Owner Copilot questions, inside the guardrails.

## Features

- One-screen checkout (Tactile Ledger UI): customer name first, menu
  grid, live ticket, cash/QRIS/bank transfer (method recorded on the receipt only;
  Tillora never moves money — no payment gateway; Copilot payment
  mix covers whichever methods appear in the data), exact change, receipt
  print/share (locked until the official receipt number arrives).
- Natural-language order entry (typed or voice), ambiguous-item
  clarification, sold-out items flagged and kept out of the cart.
- Per-cashier accounts with individual PINs; owner-only super-admin
  (`/admin`): staff management + financial reports (revenue, payment
  mix, per-cashier, best sellers, daily chart, CSV export).
- Owner Copilot (owner-only, read-only): best sellers × critical stock,
  period revenue with peak day and discount share, per-cashier averages,
  payment-method mix (cash / QRIS / bank transfer when present)
  — all figures server-computed. Four quick-question chips
  ("Menu laris & restok", "Omzet periode ini", "Per kasir",
  "QRIS vs tunai") send the same free-form question path as typed
  questions — no separate canned answers; deterministic slots only
  guarantee the core facts are always included.
- Security: HttpOnly session cookie, session revocation (in-memory per instance; PIN change revokes everywhere),
  cashiers cannot edit menu prices or delete menu items, owner-only
  void with mandatory reason, append-only audit log, login throttling
  (account + network), origin checks, AES-GCM-encrypted offline pending
  queue (7-day retention), PWA with network-only `/api/*`.
- 343 automated tests (`npm test`), zero npm dependencies, Node ≥ 18.

## Run locally

```bash
cp .env.example .env   # fill NEBIUS_API_KEY for live AI; empty = local fallback
# Local login: set TILLORA_PIN (session key) and either
# TILLORA_CASHIERS=OwnerName:YourPIN:owner,CashierName:YourPIN
# in .env, or leave TILLORA_CASHIERS empty and create the first
# owner account from the app's bootstrap screen on first run.
npm start              # http://localhost:4173
# No manual seeding: the demo cafe catalog ships as default state
# and appears on first run; replace it from the owner account.
npm test
node eval/mini-eval.js --write
```

Key environment variables (values never committed):

| Env | Purpose |
|---|---|
| `NEBIUS_API_KEY` | Nebius Token Factory key (primary AI) |
| `NEBIUS_MODEL` | Default `nvidia/Nemotron-3_5-Lightning` |
| `NEBIUS_BASE_URL` | Default `https://api.tokenfactory.nebius.com/v1` |
| `GEMINI_API_KEY` | Optional fallback provider |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Shared store (empty = per-device local) |
| `TILLORA_PIN` | Session-signing key / first-owner bootstrap (keep set) |
| `TILLORA_CASHIERS` | Optional env accounts `Name:PIN:owner,Name2:PIN2` (local runs) |

## Nebius Token Factory feedback (from building this)

- No audio/transcription route on Token Factory, so voice uses
  on-device Web Speech with a Gemini audio fallback, labelled
  honestly — a native transcription endpoint would remove that
  dependency.
- `chat_template_kwargs: {enable_thinking: false}` works as
  documented for short JSON extraction; without it, reasoning
  tokens would eat the small `max_tokens` budget.
- JSON consistency without `response_format` was good enough at
  `temperature: 0` for strict SKU/factId contracts. If a
  structured-output mode is available for this model on Token
  Factory, clearer documentation of it would let us drop the
  tolerant extractor; we did not verify or use one.
- Live latency from Indonesia, phone-proved on the production
  deployment: warm parse and Copilot calls 0.5–0.8 s; a cold/first
  parse can take several seconds (~9 s observed in the recorded
  demo run, within the 12 s budget).

## Judge access

The live demo requires login. Dedicated judge credentials are provided
in the Devpost submission's private testing notes — not in this repo:

- Owner (super-admin, reports + Copilot): name `__JUDGE_OWNER_NAME__`,
  PIN provided privately in the submission notes.
- Cashier (checkout only): name `__JUDGE_CASHIER_NAME__`,
  PIN provided privately in the submission notes.

## Honest limits

- Single-store scope today; multi-store (per-store remembered login) is
  designed but not shipped.
- The offline pending queue protects against storage inspection, not
  against someone holding an already logged-in device.
- Blob-style state sync cannot absolutely prevent two devices selling
  the last item simultaneously; stock caps are enforced per checkout
  and conflicts surface on merge.
- `GET /api/state` syncs operational POS history to any logged-in
  staff session for offline-first use; only the aggregate report and
  Owner Copilot endpoints are owner-only. Per-shift data scoping is
  production roadmap, not shipped.
- Logout revocation is in-memory per serverless instance; changing a
  PIN (token_version) revokes that cashier everywhere.
- Voice transcription is on-device Web Speech with a Gemini audio
  fallback; Nebius Token Factory has no audio route, and the UI labels
  the actual provider.

## License

MIT — see [LICENSE](LICENSE).
