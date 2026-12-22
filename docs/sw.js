"use strict";
/* Tillora PWA service worker.
   Aman untuk data: /api/* dan request non-GET tidak pernah masuk cache.
   Navigasi + kode aplikasi network-first supaya deploy baru tidak basi;
   cache hanya cadangan saat offline. Ikon/gambar cache-first. */
const CACHE = "tillora-pwa-v65";
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.html",
  "./assets/admin.css",
  "./assets/admin.js",
  "./manifest.webmanifest",
  "./assets/styles.css",
  "./assets/items-data.js",
  "./assets/app.js",
  "./assets/local-parser.js",
  "./assets/voice-core.js",
  "./assets/ai.js",
  "./assets/pwa.js",
  "./assets/logo-t.svg",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/maskable-192.png",
  "./assets/icons/maskable-512.png",
  "./assets/icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return url.pathname.includes("/api/");
}

function isImageRequest(request, url) {
  return request.destination === "image" || /\.(?:png|jpe?g|svg|ico|webp)$/i.test(url.pathname);
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    /* no-cache: shell HTML selalu revalidasi ke server supaya salinan
       lama tanpa CSP/security headers tidak pernah dipakai lagi. */
    const response = await fetch(request, { cache: "no-cache" });
    if (response && response.ok) {
      const isHtml = (response.headers.get("content-type") || "")
        .includes("text/html");
      const hasCsp = !!response.headers.get("content-security-policy");
      /* HTML tanpa CSP (mis. dari cache CDN lama) tidak disimpan. */
      if (!isHtml || hasCsp) cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) return fallback;
    }
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (isApiRequest(url)) {
    /* API selalu ke jaringan dan tidak disimpan: health/AI tidak boleh basi. */
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request,
      /\/(admin|super-admin)(\.html)?\/?$/.test(url.pathname)
        ? "./admin.html" : "./index.html"));
    return;
  }
  if (isImageRequest(request, url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(networkFirst(request));
});
