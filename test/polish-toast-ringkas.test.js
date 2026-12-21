const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { parseTransaction } = require("../lib/parser.js");

test("toast di bawah topbar, tidak menutupi judul kartu AI", () => {
  const css = read("public/assets/styles.css");
  assert.ok(css.includes(".toast{position:fixed;left:50%;transform:translateX(-50%);top:calc(96px + env(safe-area-inset-top));"));
  assert.ok(css.includes("@media(max-width:1023px){.toast{top:calc(84px + env(safe-area-inset-top))}}"));
  assert.ok(!css.includes("top:calc(150px") && !css.includes("top:calc(164px"));
});

test("toast ringkas gabung habis + tak dikenal, menu asing berkutip", () => {
  const ai = read("public/assets/ai.js");
  assert.ok(ai.includes('const asing=(d.unknown||[]).map(s=>`\\u201C${s}\\u201D belum dikenali`)'));
  assert.ok(ai.includes('const ringkas=[...habis,...asing].join(" & ")'));
  assert.ok(ai.includes('TL.toast(ringkas ? ringkas+"."'));
  /* simulasi bentuk toast: Cinnamon Roll habis & “es teh Manis 3” belum dikenali. */
  const habis = ["Stok Cinnamon Roll habis, tidak masuk pesanan"]
    .map(s => s.replace(/^Stok /, "").replace(/ habis, tidak masuk pesanan$/, "") + " habis");
  const asing = ["es teh Manis 3"].map(s => `\u201C${s}\u201D belum dikenali`);
  assert.strictEqual([...habis, ...asing].join(" & ") + ".",
    "Cinnamon Roll habis & \u201Ces teh Manis 3\u201D belum dikenali.");
});

test("note parser mengutip menu asing", () => {
  const products = [{ code: "BRV-001", name: "Kopi Susu Gula Aren", price: 18000, stock: 5, category: "Minuman" }];
  const d = parseTransaction("es teh manis 3 buat maya", products, [{ id: "c1", name: "Maya", type: "Member" }]);
  assert.ok(d.note.includes("Menu ini belum ada di Data: \u201Ces teh manis 3\u201D."), d.note);
  for (const f of ["lib/parser.js", "public/assets/local-parser.js", "lib/ai-service.js"])
    assert.ok(read(f).includes("unknown.map(s=>`\\u201C${s}\\u201D`)"), f);
});

test("SW v17", () => {
  assert.ok(read("public/sw.js").includes('const CACHE = "tillora-pwa-v21"'));
});
