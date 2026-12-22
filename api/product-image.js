"use strict";
/* Foto menu unggahan dari tabel foto Turso (di luar state sinkron).
   Wajib login PIN server sama seperti /api/state: foto menu bukan
   publik. URL berversi hash (?v=) jadi cache privat boleh lama. */
const { getProductImage, guardLive } = require("../lib/turso");
const { send } = require("../lib/vercel-handler");

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD")
    return send(res, 405, { error: "method tidak diizinkan" });
  const { denied } = await guardLive(req);
  if (denied) return send(res, denied.status, denied.body);
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const dataUri = await getProductImage(url.searchParams.get("id"));
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUri || "");
    if (!m) return send(res, 404, { error: "foto tidak ditemukan" });
    const buf = Buffer.from(m[2], "base64");
    res.statusCode = 200;
    res.setHeader("content-type", "image/" + m[1]);
    res.setHeader("content-length", String(buf.length));
    res.setHeader("cache-control", "private, max-age=31536000, immutable");
    res.setHeader("x-content-type-options", "nosniff");
    return res.end(req.method === "HEAD" ? undefined : buf);
  } catch {
    return send(res, 502, { error: "foto belum bisa diambil" });
  }
};
