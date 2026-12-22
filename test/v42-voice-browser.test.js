"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../public/assets/voice-core.js");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function mockRecognition(script) {
  return class {
    constructor() { this.lang = ""; this.interimResults = false; }
    start() { script(this); }
    stop() { if (this.onend) this.onend(); }
    abort() { if (this.onerror) this.onerror({ error: "aborted" }); }
  };
}
const result = (transcript, isFinal) => {
  const r = [{ transcript }]; r.isFinal = isFinal; return r;
};

test("v42 pilihan mesin: perangkat utama, server cadangan, none jujur", () => {
  assert.equal(core.pickEngine({ hasSpeech: true, hasRecorder: true }), "browser");
  assert.equal(core.pickEngine({ hasSpeech: false, hasRecorder: true }), "server");
  assert.equal(core.pickEngine({ hasSpeech: false, hasRecorder: false }), "none");
});

test("v42 label jujur: perangkat vs Gemini cadangan, parse Nebius", () => {
  assert.equal(core.transcriptLabel("perangkat ini", "Nebius"),
    "Transkrip suara: perangkat ini \u00b7 Isi pesanan: AI Nebius. Cek dulu, lalu tekan Isi pesanan.");
  assert.match(core.transcriptLabel("Gemini", "Nebius"),
    /Transkrip suara: Gemini \(cadangan server\) \u00b7 Isi pesanan: AI Nebius/);
});

test("v42 interim live lalu final editable, lang id-ID, tanpa auto-submit", () => {
  const interims = []; let final = null, err = null, seen = null;
  const Recognition = mockRecognition(rec => {
    seen = rec;
    rec.onresult({ resultIndex: 0, results: [result("dua kopi", false)] });
    rec.onresult({ resultIndex: 0, results: [result("dua kopi susu, satu kroisan buat Bu Rina", true)] });
    rec.onend();
  });
  const s = core.createSession({ Recognition,
    onInterim: t => interims.push(t), onFinal: t => { final = t; },
    onError: e => { err = e; } });
  assert.equal(s.start(), true);
  assert.equal(seen.lang, "id-ID");
  assert.equal(seen.interimResults, true);
  assert.deepEqual(interims, ["dua kopi", "dua kopi susu, satu kroisan buat Bu Rina"]);
  assert.equal(final, "dua kopi susu, satu kroisan buat Bu Rina");
  assert.equal(err, null);
  assert.equal(s.state, "idle");
});

test("v42 stop kasir: interim ikut dipakai sebagai teks final", () => {
  let final = null;
  const Recognition = mockRecognition(rec => {
    rec.onresult({ resultIndex: 0, results: [result("satu matcha latte", false)] });
  });
  const s = core.createSession({ Recognition,
    onFinal: t => { final = t; }, onError: () => {} });
  s.start(); s.stop();
  assert.equal(final, "satu matcha latte");
});

test("v42 error: no-speech/network fallback, denied/aborted tidak", () => {
  assert.deepEqual(core.classifyError("no-speech"), { kind: "no-speech", fallback: true });
  assert.deepEqual(core.classifyError("network"), { kind: "network", fallback: true });
  assert.deepEqual(core.classifyError("not-allowed"), { kind: "denied", fallback: false });
  assert.deepEqual(core.classifyError("aborted"), { kind: "aborted", fallback: false });
  assert.equal(core.classifyError("language-not-supported").fallback, true);

  let err = null;
  const Recognition = mockRecognition(rec => rec.onerror({ error: "no-speech" }));
  core.createSession({ Recognition, onError: e => { err = e; } }).start();
  assert.deepEqual(err, { kind: "no-speech", fallback: true });
});

test("v42 timeout tanpa suara = no-speech fallback, bukan nyangkut", () => {
  let err = null; const timers = [];
  const Recognition = mockRecognition(() => {});
  const s = core.createSession({ Recognition, timeoutMs: 20000,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {}, onError: e => { err = e; }, onFinal: () => {} });
  s.start();
  assert.equal(timers[0].ms, 20000);
  timers[0].fn(); /* timeout -> stop -> onend mock -> kosong */
  assert.deepEqual(err, { kind: "no-speech", fallback: true });
});

test("v42 UI: browser utama, fallback server sekali, SW v42", () => {
  const ai = read("public/assets/ai.js"), html = read("public/index.html"),
    sw = read("public/sw.js");
  assert.ok(ai.includes("window.SpeechRecognition || window.webkitSpeechRecognition"));
  assert.ok(ai.includes('lastVoiceProvider = "perangkat ini"'));
  assert.ok(ai.includes("voiceFallbackTried"));
  assert.ok(ai.includes("voiceStartServer()"));
  assert.ok(ai.includes("voiceSession.stop()"));
  assert.ok(!ai.includes("requestSubmit") || ai.indexOf("voiceStartBrowser") < ai.indexOf("txForm.onsubmit"));
  assert.ok(html.indexOf("assets/voice-core.js") < html.indexOf("assets/ai.js"));
  assert.ok(sw.includes("tillora-pwa-v65"));
  assert.ok(sw.includes("./assets/voice-core.js"));
});
