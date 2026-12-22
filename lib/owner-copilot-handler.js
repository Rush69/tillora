"use strict";
/* Owner Copilot (/admin, read-only): POST {question, from, to}.
   Penjaga di server: tanpa sesi 401, kasir biasa 403 (angka tidak
   pernah dikirim), database belum terhubung 503 jujur. Data
   penjualan/stok dibaca server dari data bersama — browser hanya
   mengirim pertanyaan + periode, tidak bisa mengarang angka. */
const { getSharedState, guardLive } = require("./turso");
const { parseRange } = require("./finance-report");
const { aiOwnerCopilot } = require("./ai-service");
const { send, readBody } = require("./vercel-handler");
const { checkOrigin } = require("./auth");

async function handleOwnerCopilot(req, res, sendFn, deps){
  const sendJson = sendFn || send;
  deps = deps || {};
  const getState = deps.getSharedState || getSharedState;
  const copilot = deps.aiOwnerCopilot || aiOwnerCopilot;
  const guard = deps.guardLive || guardLive;
  const read = deps.readBody || readBody;
  if(req.method !== "POST")
    return sendJson(res, 405, { ok:false, error:"method tidak diizinkan" });
  if(!(deps.checkOrigin || checkOrigin)(req))
    return sendJson(res, 403, { ok:false, error:"origin tidak diizinkan" });
  const { denied, session } = await guard(req);
  if(denied) return sendJson(res, denied.status, denied.body);
  if(!session || session.role !== "owner")
    return sendJson(res, 403, { ok:false, reason:"khusus-pemilik",
      error:"Owner Copilot hanya untuk Pemilik / Super Admin." });
  let body;
  try{ body = await read(req); }
  catch{ return sendJson(res, 400, { ok:false, error:"request tidak valid" }); }
  const question = String((body && body.question) || "").trim();
  if(!question)
    return sendJson(res, 400, { ok:false,
      error:"Tulis dulu pertanyaannya ya." });
  if(question.length > 500)
    return sendJson(res, 400, { ok:false, reason:"pertanyaan-kepanjangan",
      error:"Pertanyaannya kepanjangan, maks 500 karakter ya." });
  const range = parseRange(body || {});
  if(range.error)
    return sendJson(res, 400, { ok:false, error:range.error });
  let r;
  try{ r = await getState(); }catch{ r = null; }
  if(!r || !r.configured)
    return sendJson(res, 503, { ok:false, configured:false,
      error:"Database bersama belum terhubung, Owner Copilot " +
        "belum bisa membaca penjualan/stok." });
  const answer = await copilot(
    { question, range, state:r.state || {} },
    { sessionUser:session.user, env:deps.env, fetchImpl:deps.fetchImpl });
  return sendJson(res, 200, { ok:true, ...answer });
}

module.exports = (req, res) => handleOwnerCopilot(req, res, send);
module.exports.handleOwnerCopilot = handleOwnerCopilot;
