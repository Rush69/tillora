"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function pngSize(file) {
  const data = fs.readFileSync(path.join(root, file));
  assert.equal(data.subarray(1, 4).toString("ascii"), "PNG", file);
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

test("PWA manifest: nama launcher Tillora terbaca + ikon 192/512 maskable", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  assert.equal(manifest.name, "Tillora");
  assert.equal(manifest.short_name, "Tillora");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, ".");
  assert.equal(manifest.scope, ".");
  assert.equal(manifest.theme_color, "#1B4332");
  assert.equal(manifest.background_color, "#F4F3EF");

  const byPurpose = Object.fromEntries(manifest.icons.map((icon) => [`${icon.purpose}-${icon.sizes}`, icon]));
  for (const key of ["any-192x192", "any-512x512", "maskable-192x192", "maskable-512x512"]) {
    assert.ok(byPurpose[key], key);
    assert.equal(byPurpose[key].type, "image/png");
    const [width, height] = pngSize(path.join("public", byPurpose[key].src));
    assert.deepEqual([width, height], key.includes("512") ? [512, 512] : [192, 192]);
  }
  assert.deepEqual(pngSize("public/assets/icons/apple-touch-icon.png"), [180, 180]);
});

test("PWA HTML: manifest, theme, apple icon, tombol Install tersembunyi", () => {
  const html = read("public/index.html");
  assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest">'));
  assert.ok(html.includes('<meta name="theme-color" content="#1B4332">'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="Tillora">'));
  assert.ok(html.includes('rel="apple-touch-icon" sizes="180x180"'));
  assert.equal([...html.matchAll(/data-install-app hidden/g)].length, 2);
  assert.ok(html.includes("Install aplikasi Tillora"));
  assert.ok(html.includes('<script src="assets/pwa.js"></script>'));
});

test("PWA service worker: API no-store, non-GET bypass, shell offline", () => {
  const sw = read("public/sw.js");
  assert.ok(sw.includes('const CACHE = "tillora-pwa-v65"'));
  assert.ok(sw.includes('"./manifest.webmanifest"'));
  assert.ok(sw.includes('"./assets/icons/maskable-512.png"'));
  assert.ok(sw.includes('if (request.method !== "GET") return;'));
  assert.ok(sw.includes('url.pathname.includes("/api/")'));
  assert.ok(sw.includes('fetch(request, { cache: "no-store" })'));
  assert.ok(sw.includes('request.mode === "navigate"'));
  assert.ok(sw.includes('networkFirst(request,'));
  assert.ok(sw.includes('"./admin.html" : "./index.html"'));
  assert.ok(!sw.includes('cache.put(request, response.clone())\n    return response;\n  }\n\nasync function cacheFirst') || sw.includes("isApiRequest"));
});

test("PWA install prompt: tombol hanya saat beforeinstallprompt", () => {
  const pwa = read("public/assets/pwa.js");
  assert.ok(pwa.includes('window.addEventListener("beforeinstallprompt"'));
  assert.ok(pwa.includes("event.preventDefault()"));
  assert.ok(pwa.includes("deferredInstallPrompt.prompt()"));
  assert.ok(pwa.includes("deferredInstallPrompt.userChoice"));
  assert.ok(pwa.includes('window.addEventListener("appinstalled"'));
  assert.ok(pwa.includes('navigator.serviceWorker.register("sw.js", { scope: "./" })'));
  assert.ok(pwa.includes("setInstallVisible(false)"));
});

test("Pesanan fokus nama pelanggan dulu, HP tanpa keyboard paksa", () => {
  const app = read("public/assets/app.js");
  const css = read("public/assets/styles.css");
  assert.ok(app.includes("function focusCustomerFirst()"));
  assert.ok(app.includes('const input=$("#cust-input")'));
  assert.ok(app.includes('window.matchMedia("(pointer: coarse)")'));
  assert.ok(app.includes('if(!touchFirst)input.focus({preventScroll:true});'));
  assert.ok(app.includes('if(options.focus!=="item")setTimeout(focusCustomerFirst,30);'));
  assert.ok(!app.includes('setTimeout(()=>$("#item-input").focus(),30)'));
  // sesudah pelanggan dipilih / ditambah, barulah lanjut ke menu
  assert.ok(app.includes('S.draft.customer=c;$("#cust-input").value=c.name;autosave();renderTicket();$("#item-input").focus();'));
  assert.ok(css.includes("#cust-input.next-focus"));
});
