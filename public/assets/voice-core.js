"use strict";
/* Inti transkrip suara Tillora v42 — murni, bisa dites dengan mock.
   Utama: Web Speech API perangkat (id-ID, interim live).
   Cadangan: rekam MediaRecorder -> transkrip server (Gemini).
   Nebius Token Factory tidak punya rute audio; parse tetap Nebius.
   Hasil transkrip hanya teks editable; tidak pernah auto-submit/bayar. */
(function (root) {
  function pickEngine(env) {
    env = env || {};
    if (env.hasSpeech) return "browser";
    if (env.hasRecorder) return "server";
    return "none";
  }
  /* Label jujur: provider transkrip terpisah dari provider parse. */
  function transcriptLabel(provider, parseProvider) {
    const who = provider === "perangkat ini" ? "perangkat ini"
      : provider === "Gemini" ? "Gemini (cadangan server)"
      : provider || "server";
    return "Transkrip suara: " + who +
      (parseProvider ? " \u00b7 Isi pesanan: AI " + parseProvider : "") +
      ". Cek dulu, lalu tekan Isi pesanan.";
  }
  /* Klasifikasi error SpeechRecognition -> aksi berikutnya.
     denied: izin mikrofon, cadangan server juga akan ditolak -> pesan.
     aborted: kasir membatalkan sendiri -> diam, tanpa cadangan.
     sisanya (no-speech/network/audio-capture/service-not-allowed/
     language-not-supported): satu kali coba cadangan server. */
  function classifyError(code) {
    const c = String(code || "").toLowerCase();
    if (c === "not-allowed") return { kind: "denied", fallback: false };
    if (c === "aborted") return { kind: "aborted", fallback: false };
    if (c === "no-speech") return { kind: "no-speech", fallback: true };
    if (c === "network") return { kind: "network", fallback: true };
    if (c === "audio-capture") return { kind: "no-mic", fallback: true };
    if (c === "language-not-supported") return { kind: "unsupported", fallback: true };
    if (c === "service-not-allowed") return { kind: "unsupported", fallback: true };
    return { kind: "other", fallback: true };
  }
  function joinTranscript(finalText, interimText) {
    return [String(finalText || "").trim(), String(interimText || "").trim()]
      .filter(Boolean).join(" ");
  }
  /* Sesi dengar satu kali. Recognition = konstruktor mock/nyata.
     onInterim(text) live, onFinal(text) sekali, onError({kind,fallback})
     sekali. stop() = kasir selesai bicara (hasil interim ikut dipakai),
     abort() = batalkan tanpa hasil. Timeout: berhenti, hasil yang ada
     dipakai; kosong = no-speech (cadangan server). */
  function createSession(opts) {
    opts = opts || {};
    const Recognition = opts.Recognition;
    const timeoutMs = opts.timeoutMs || 20000;
    const setT = opts.setTimeout || setTimeout;
    const clearT = opts.clearTimeout || clearTimeout;
    let rec = null, state = "idle", finalText = "", interimText = "";
    let timer = null, settled = false, stopRequested = false;
    function settle(fn, arg) {
      if (settled) return;
      settled = true; state = "idle";
      if (timer) { clearT(timer); timer = null; }
      if (fn) fn(arg);
    }
    function finishWithText() {
      const text = joinTranscript(finalText, interimText);
      if (text) settle(opts.onFinal, text);
      else settle(opts.onError, { kind: "no-speech", fallback: true });
    }
    return {
      get state() { return state; },
      start() {
        if (state !== "idle" || !Recognition) return false;
        settled = false; stopRequested = false;
        finalText = ""; interimText = "";
        try { rec = new Recognition(); } catch {
          settle(opts.onError, { kind: "unsupported", fallback: true });
          return false;
        }
        rec.lang = "id-ID";
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;
        rec.onresult = (e) => {
          let interim = "";
          const results = (e && e.results) || [];
          for (let i = (e && e.resultIndex) || 0; i < results.length; i++) {
            const r = results[i];
            const t = r && r[0] && r[0].transcript ? r[0].transcript : "";
            if (!t) continue;
            if (r.isFinal) finalText = joinTranscript(finalText, t);
            else interim = joinTranscript(interim, t);
          }
          interimText = interim;
          if (opts.onInterim) opts.onInterim(joinTranscript(finalText, interimText));
        };
        rec.onerror = (e) => {
          const info = classifyError(e && e.error);
          /* no-speech sesudah ada teks final = selesai normal. */
          if (info.kind === "no-speech" && joinTranscript(finalText, interimText))
            return finishWithText();
          settle(opts.onError, info);
        };
        rec.onend = () => { if (!settled) finishWithText(); };
        state = "listening";
        timer = setT(() => {
          if (settled) return;
          stopRequested = true;
          try { rec.stop(); } catch { finishWithText(); }
          /* Browser yang tidak memicu onend sesudah stop: paksa selesai. */
          timer = setT(() => { if (!settled) finishWithText(); }, 1200);
        }, timeoutMs);
        try { rec.start(); } catch {
          settle(opts.onError, { kind: "unsupported", fallback: true });
          return false;
        }
        return true;
      },
      stop() {
        if (state !== "listening" || !rec) return;
        stopRequested = true;
        try { rec.stop(); } catch { finishWithText(); }
        if (timer) clearT(timer);
        timer = setT(() => { if (!settled) finishWithText(); }, 1200);
      },
      abort() {
        if (state !== "listening" || !rec) return;
        try { rec.abort(); } catch {}
        settle(opts.onError, { kind: "aborted", fallback: false });
      },
      get stopRequested() { return stopRequested; }
    };
  }
  const api = { pickEngine, transcriptLabel, classifyError,
    joinTranscript, createSession };
  root.TilloraVoiceCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
