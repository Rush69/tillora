"use strict";
const test = require("node:test"), assert = require("node:assert/strict"),
  fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("pull-to-refresh Chrome mati: spinner tidak menimpa nav/judul", () => {
  const css = read("public/assets/styles.css");
  // Root + body dua-duanya: Chrome membaca overscroll dari viewport,
  // dan sebagian WebView hanya menghormatinya di body.
  assert.ok(css.includes("overscroll-behavior-y:none}"),
    "html overscroll-behavior-y:none");
  assert.match(css, /body\{[^}]*overscroll-behavior-y:none\}/);
  // Scroll sentuh biasa tetap hidup (bukan touch-action:none).
  assert.ok(css.includes("touch-action:pan-x pan-y"));
  assert.ok(!css.includes("touch-action:none"));
  // Mirror docs (GitHub Pages) identik dengan public.
  assert.equal(read("docs/assets/styles.css"), css);
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v65"'));
  assert.equal(read("docs/sw.js"), read("public/sw.js"));
});

test("data tetap segar tanpa pull-refresh: sync otomatis jalan", () => {
  const app = read("public/assets/app.js");
  assert.ok(app.includes("setInterval(()=>{if(!document.hidden&&authState.authenticated)syncPull(false);},5000)"));
  assert.ok(app.includes('window.addEventListener("online"'));
});
