"use strict";
const { aiParseMaster } = require("../../lib/ai-service");
const { postHandler } = require("../../lib/vercel-handler");
module.exports = postHandler(aiParseMaster);
