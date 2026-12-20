"use strict";
const { aiInsight } = require("../../lib/ai-service");
const { postHandler } = require("../../lib/vercel-handler");
module.exports = postHandler(aiInsight);
