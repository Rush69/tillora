"use strict";
const { aiTranscribe } = require("../../lib/ai-service");
const { postHandler } = require("../../lib/vercel-handler");
/* Audio base64 rekaman pendek (maks ~20 detik): limit body lebih besar. */
module.exports = postHandler(aiTranscribe, 4*1024*1024);
