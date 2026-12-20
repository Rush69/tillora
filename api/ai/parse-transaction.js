"use strict";
const { aiParseTransaction } = require("../../lib/ai-service");
const { postHandler } = require("../../lib/vercel-handler");
module.exports = postHandler(aiParseTransaction);
