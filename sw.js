/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. BUILD_VERSION is written by scripts/build_views.js. */
const BUILD_VERSION = "f788afbd2d";
const CACHE = "otzar-rebyoel-" + BUILD_VERSION;
const FIRST = ["styles.css", "config.js", "data/boot.js", "js/early.js", "js/text.js", "js/views.js", "js/player.js", "js/app.js"].map(f => `./${f}?v=${BUILD_VERSION}`);
const FIXED = ["./index.html", "./manifest.webmanifest", "./assets/logo.webp", "./assets/fonts/heebo-hebrew.woff2", "./assets/fonts/heebo-latin.woff2", "./assets/fonts/frank-hebrew.woff2"];

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(c => c.addAll([...FIRST, ...FIXED])).catch(() => {}));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("otzar-rebyoel-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const keep = (key, res) => { if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)).catch(() => {}); } return res; };

self.addEventListener("message", event => {
  if (Array.isArray(event.data)) event.waitUntil(caches.open(CACHE).then(c => c.addAll(event.data)).catch(() => {}));
});

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || req.headers.has("range") || /^\/(?:api|_vercel)\//.test(url.pathname)) return;
  if (req.mode === "navigate") {
    const home = /^\/(?:index\.html)?$/.test(url.pathname);
    // Without a connection every address opens from the stored home page, as /#/address
    event.respondWith(fetch(req, { cache: "no-store" }).then(res => (home ? keep("./index.html", res) : res))
      .catch(() => (home ? caches.match("./index.html").then(r => r || Response.error()) : Response.redirect("/#" + url.pathname + url.search, 302))));
    return;
  }
  const same = url.searchParams.get("v") === BUILD_VERSION;
  event.respondWith(caches.match(req).then(hit => {
    if (hit && same) return hit;                             // the version is in the address, so it can never be old
    const fresh = fetch(req).then(res => keep(req, res));
    if (!hit) return fresh;
    fresh.catch(() => {});
    return hit;
  }));
});
