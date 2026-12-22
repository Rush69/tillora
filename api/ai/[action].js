"use strict";
/* Satu serverless function untuk semua endpoint AI (batas Hobby
   12 function): /api/ai/parse-transaction, parse-master, insight,
   transcribe, owner-copilot. URL + perilaku tiap endpoint sama
   persis seperti file terpisah sebelumnya. */
const { aiParseTransaction, aiParseMaster, aiInsight, aiTranscribe } =
  require("../../lib/ai-service");
const { postHandler, send } = require("../../lib/vercel-handler");
const { handleOwnerCopilot } = require("../../lib/owner-copilot-handler");

const ROUTES = {
  "parse-transaction": postHandler(aiParseTransaction),
  "parse-master": postHandler(aiParseMaster),
  "insight": postHandler(aiInsight),
  /* Audio base64 rekaman pendek (maks ~20 detik): limit body lebih besar. */
  "transcribe": postHandler(aiTranscribe, 4*1024*1024),
  "owner-copilot": (req, res) => handleOwnerCopilot(req, res, send),
};

function actionOf(req){
  if(req.query && typeof req.query.action === "string")
    return req.query.action;
  try{
    const parts = new URL(req.url || "", "http://localhost")
      .pathname.split("/").filter(Boolean);
    return decodeURIComponent(parts[parts.length - 1] || "");
  }catch{ return ""; }
}

module.exports = (req, res) => {
  const handler = ROUTES[actionOf(req)];
  if(!handler)
    return send(res, 404, { error: "endpoint tidak dikenal" });
  return handler(req, res);
};
module.exports.ROUTES = ROUTES;
