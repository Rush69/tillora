"use strict";
/* Salin public/ -> docs/ untuk GitHub Pages (Settings > Pages >
   Deploy from branch main, folder /docs). Jalankan tiap ubah public/. */
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const src = path.join(root, "public");
const dst = path.join(root, "docs");
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
fs.writeFileSync(path.join(dst, ".nojekyll"), "");
console.log("docs/ diperbarui dari public/ (static fallback, AI parser browser)");
