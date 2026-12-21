"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { transcribeAudio, config } = require("../lib/nebius");
const { aiTranscribe, health } = require("../lib/ai-service");

const AUDIO_B64 = Buffer.from("fake-audio-bytes").toString("base64");

test("transcribe tanpa key: fallback jujur, fetch tidak dipanggil", async ()=>{
  let called = false;
  const r = await transcribeAudio({ audioBase64:AUDIO_B64, mimeType:"audio/webm",
    env:{}, fetchImpl: async ()=>{ called = true; throw new Error("tidak boleh"); } });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "no-key");
  assert.equal(called, false);
  const d = await aiTranscribe({ audioBase64:AUDIO_B64, mimeType:"audio/webm" });
  // env proses test tanpa key (atau key kosong): tidak klaim live
  if(!process.env.NEBIUS_API_KEY){
    assert.equal(d.ok, false);
    assert.equal(d.mode, "fallback-lokal");
    assert.match(d.note, /key AI \(Nebius\/Gemini\) belum terpasang/);
    assert.match(d.note, /Ketik pesanan saja/);
  }
});

test("transcribe dengan key: multipart ke /audio/transcriptions bahasa id", async ()=>{
  let seen = null;
  const fetchImpl = async (url, opts)=>{
    seen = { url, opts };
    return { ok:true, status:200,
      json: async ()=>({ text:" dua kopi susu, satu roti buat Bu Rina " }) };
  };
  const r = await transcribeAudio({ audioBase64:AUDIO_B64, mimeType:"audio/webm",
    env:{ NEBIUS_API_KEY:"test-key", NEBIUS_WHISPER_MODEL:"openai/whisper-large-v3" },
    fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.text, "dua kopi susu, satu roti buat Bu Rina");
  assert.equal(seen.url, "https://api.tokenfactory.nebius.com/v1/audio/transcriptions");
  assert.equal(seen.opts.headers.authorization, "Bearer test-key");
  assert.equal(seen.opts.body.get("model"), "openai/whisper-large-v3");
  assert.equal(seen.opts.body.get("language"), "id");
  assert.ok(seen.opts.body.get("file"));
});

test("transcribe endpoint/model tidak tersedia: reason http, bukan klaim live", async ()=>{
  const r = await transcribeAudio({ audioBase64:AUDIO_B64, mimeType:"audio/mp4",
    env:{ NEBIUS_API_KEY:"test-key" },
    fetchImpl: async ()=>({ ok:false, status:404, json: async ()=>({}) }) });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "http-404");
});

test("health: voiceConfigured jujur mengikuti key", ()=>{
  const h = health();
  assert.equal(h.voiceConfigured, !!process.env.NEBIUS_API_KEY);
  assert.ok(h.whisperModel);
  assert.equal(config({}).whisperModel, "openai/whisper-large-v3");
  assert.equal(config({ NEBIUS_WHISPER_MODEL:"x/y" }).whisperModel, "x/y");
});
