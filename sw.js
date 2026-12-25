/* אוצר שיעורי ר' יואל — Service Worker (Instant Repeat Loads & Chunk Caching) */
const BUILD_VERSION = "119e036be1";
const CACHE_NAME = `otzar-rebyoel-${BUILD_VERSION}`;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
        "./",
        "./index.html",
        "./assets/ashrei-favicon.png",
        "./assets/ashrei-banner.webp",
        "./manifest.webmanifest",
        ...["styles.css", "config.js", "data/boot.js", "app.js"].map((file) => `./${file}?v=${BUILD_VERSION}`),
      ]).catch(() => {})
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("otzar-rebyoel-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || req.headers.has("range")) return;

  // HTML navigations (including ?cat=... / ?shiur=...): bypass HTTP cache so deploys apply immediately
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          // Shared-shiur pages carry that shiur's title, so only the plain page is kept for offline use
          if (res && res.ok && /\/(?:index\.html)?$/.test(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html").then((c) => c || caches.match("./")))
    );
    return;
  }

  // Versioned JS/CSS/chunks & static assets: Cache-First with background refresh if unversioned
  const isVersionedChunk = url.search.includes(`v=${BUILD_VERSION}`) || url.pathname.includes("/data/chunks/");
  if (isVersionedChunk) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req).then((res) => {
        if (res && res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
