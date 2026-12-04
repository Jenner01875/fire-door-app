/* Jenner Fire Door Survey: offline support (GitHub version).
   Keeps the app on the device so it opens with no signal, and loads photos
   from the private data repo using the device's Jenner key. */
const VERSION = "fds-gh-04168ab781";
const BASE = new URL("./", self.location).href;
const SHELL = ["", "index.html", "hub.html", "config.js", "shim.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"].map(p => BASE + p);
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
  "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js",
];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    await Promise.all(LIBS.map(u => c.add(new Request(u, { mode: "cors" })).catch(() => {})));
    self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== "fds-blobs") await caches.delete(k);
    await self.clients.claim();
  })());
});

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
function conf() {
  return new Promise(res => {
    try {
      const r = indexedDB.open("jenner-gh", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("files"); r.result.createObjectStore("conf"); };
      r.onsuccess = () => { try { const q = r.result.transaction("conf").objectStore("conf").get("gh"); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch { res(null); } };
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", pdf: "application/pdf", mp4: "video/mp4", mov: "video/quicktime" };

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);

  // The app page: try the network briefly for updates, else the saved copy.
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const page = /\/hub\.html$/.test(u.pathname) ? BASE + "hub.html" : BASE;   // keep the hub and the app as separate saved pages
      try { const r = await timeout(fetch(req), 4000); if (r.ok) c.put(page, r.clone()); return r; }
      catch { return (await c.match(page)) || (page === BASE && await c.match(BASE + "index.html")) || Response.error(); }
    })());
    return;
  }

  // Photos: kept once loaded; fetched from the private data repo with this device's key.
  if (u.href.startsWith(BASE + "_blob/")) {
    e.respondWith((async () => {
      const c = await caches.open("fds-blobs"), key = u.origin + u.pathname;
      const hit = await c.match(key);
      if (hit) return hit;
      const g = await conf();
      if (!g || !g.key) return new Response("", { status: 401 });
      const id = decodeURIComponent(u.pathname.slice(new URL(BASE).pathname.length + 6));
      const r = await fetch(`${g.api}/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/files/${encodeURIComponent(id)}?ref=${encodeURIComponent(g.branch || "main")}`,
        { headers: { authorization: "Bearer " + g.key, accept: "application/vnd.github.raw" } });
      if (!r.ok) return new Response("", { status: r.status });
      const ext = (id.split(".").pop() || "").toLowerCase();
      const out = new Response(await r.blob(), { headers: { "content-type": TYPES[ext] || r.headers.get("content-type") || "application/octet-stream" } });
      c.put(key, out.clone());
      return out;
    })());
    return;
  }

  // App files, libraries and fonts: saved copy first.
  if (SHELL.includes(u.origin + u.pathname) || LIBS.includes(req.url) || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") c.put(req, r.clone());
      return r;
    })());
  }
});
