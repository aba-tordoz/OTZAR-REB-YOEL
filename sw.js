/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. FILES (every file and its version) is written by scripts/build_views.js. */
const FILES = {"js/early.js":"c39aa79d","styles.css":"59cf2940","js/text.js":"da8802f4","js/views.js":"dde67a9c","js/player.js":"aca0fa8c","js/app.js":"1bd1fc2a","js/search.js":"a5ca09bf","js/about.js":"54806812","config.js":"fdf49fa4","data/find.js":"1a9e0b3c","data/old.js":"1786161b","data/books/ayin-beis.js":"1387d4aa","data/books/bemishnas.js":"f51c174b","data/books/chazaros.js":"44225a5f","data/books/derech-mitzvosecha.js":"cde85458","data/books/farbrengens.js":"e028764d","data/books/hadranim.js":"abada975","data/books/igeres-hakodesh.js":"5b57259e","data/books/igeres-hateshuvah.js":"38e0cffa","data/books/inyana.js":"39a8d086","data/books/likutei-sichos.js":"a6a5c946","data/books/likutei-torah.js":"354592da","data/books/maamarim.js":"c838eb50","data/books/melukat.js":"9ba08a0c","data/books/moadim.js":"1fcf7876","data/books/nigunim.js":"9a260999","data/books/parsha.js":"3933d02a","data/books/rashab.js":"77d45cd7","data/books/rayatz.js":"2077f35d","data/books/reshimos.js":"d6426db2","data/books/samech-vov.js":"923edd6c","data/books/sefer-hasichos.js":"70fc1c7a","data/books/shaar-hayichud.js":"8a4e16bc","data/books/tanya.js":"3377596c","data/books/topics.js":"9c14779e","data/books/torah-or.js":"366f2cc2","data/ids/0.js":"62efed7f","data/ids/1.js":"baf92ca6","data/ids/10.js":"a3642150","data/ids/11.js":"42fcbf72","data/ids/12.js":"d075a0a9","data/ids/13.js":"ae07be3c","data/ids/14.js":"dfd3368d","data/ids/15.js":"4c03f9ce","data/ids/2.js":"899bdc1e","data/ids/3.js":"dec69050","data/ids/4.js":"417566a8","data/ids/5.js":"a054bf2e","data/ids/6.js":"91969b1c","data/ids/7.js":"4524d98e","data/ids/8.js":"dcc9eca5","data/ids/9.js":"96adfb35","data/more/ayin-beis.js":"9c360088","data/more/bemishnas.js":"a2f7a577","data/more/chazaros.js":"09f9be66","data/more/derech-mitzvosecha.js":"b201abc2","data/more/farbrengens.js":"3b065ddc","data/more/hadranim.js":"2ed4f62a","data/more/igeres-hakodesh.js":"b8b03a34","data/more/igeres-hateshuvah.js":"25ee5f8f","data/more/inyana.js":"b8a58e75","data/more/likutei-sichos.js":"a6a1dcf3","data/more/likutei-torah.js":"e3143a65","data/more/maamarim.js":"1e2749bb","data/more/melukat.js":"db89db55","data/more/moadim.js":"90d63ae7","data/more/nigunim.js":"950642f7","data/more/parsha.js":"407bc06c","data/more/rashab.js":"eb0de4da","data/more/rayatz.js":"b7ac05c5","data/more/reshimos.js":"77a39283","data/more/samech-vov.js":"0af3959b","data/more/sefer-hasichos.js":"3e0035c7","data/more/shaar-hayichud.js":"207c8228","data/more/tanya.js":"716cc57e","data/more/topics.js":"49b2de73","data/more/torah-or.js":"efb8b029","data/boot.js":"64c1074f"};
const CACHE = "otzar-files";
const address = file => `./${file}?v=${FILES[file]}`;
const FIRST = ["styles.css", "config.js", "data/boot.js", "js/early.js", "js/text.js", "js/views.js", "js/player.js", "js/app.js"];
const FIXED = ["./manifest.webmanifest", "./assets/logo.webp", ...["heebo-hebrew", "heebo-signs", "frank-hebrew", "frank-signs"].map(f => `./assets/fonts/${f}.woff2`)];
const PATIENCE = 3000;                                       // how long a page may take to answer when a copy is on the phone

const fileOf = url => decodeURIComponent(new URL(url).pathname.slice(1));
const current = url => FILES[fileOf(url)] === new URL(url).searchParams.get("v");

/* A new version downloads only what changed. The home page comes last, so it never points at files that are not here yet. */
async function install() {
  const cache = await caches.open(CACHE), had = (await cache.keys()).map(r => fileOf(r.url));
  const add = async url => (await cache.match(url)) || cache.add(url);
  await Promise.all([...FIRST.map(address), ...FIXED].map(add));
  await cache.add(new Request("./index.html", { cache: "reload" }));
  await Promise.allSettled([...new Set(had)].filter(f => FILES[f]).map(f => add(address(f))));
  return self.skipWaiting();
}
self.addEventListener("install", event => event.waitUntil(install()));

async function clean() {
  for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);   // also those of the previous site
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) if (new URL(req.url).searchParams.has("v") && !current(req.url)) await cache.delete(req);
  return self.clients.claim();
}
self.addEventListener("activate", event => event.waitUntil(clean()));

/* A page tells what it loaded before this worker took over. The answer tells the page whether it is out of date. */
self.addEventListener("message", event => {
  if (!Array.isArray(event.data)) return;
  event.source.postMessage(FILES["data/boot.js"]);
  event.waitUntil(caches.open(CACHE).then(cache => Promise.allSettled(event.data.filter(current).map(async url => (await cache.match(url)) || cache.add(url)))));
});

/* The network first. With no connection, or one that hardly answers, the page is drawn from what the phone has. */
async function openPage(req, url) {
  const stored = await caches.match("./index.html"), stop = new AbortController();
  const timer = stored && setTimeout(() => stop.abort(), PATIENCE);
  try {
    const res = await fetch(req, { cache: "no-store", signal: stop.signal });
    if (res.status < 500 || !stored) return res;
  } catch (error) { if (!stored) throw error; } finally { clearTimeout(timer); }
  if (/^\/(?:index\.html)?$/.test(url.pathname)) return stored;
  const html = (await stored.text()).replace(/\b(src|href)="(?!https?:|\/|#|data:)(?:\.\/)?/g, '$1="/').replace(/ data-server="1"([^>]*)><!--page-->[^]*<!--\/page-->/, "$1>");
  return new Response(html, { headers: stored.headers });
}

async function openFile(req, url) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  if (hit && url.searchParams.has("v")) return hit;          // the version is in the address, so it can never be old
  const fresh = fetch(req).then(res => { if (res.status === 200) cache.put(req, res.clone()).catch(() => {}); return res; });
  if (!hit) return fresh;
  fresh.catch(() => {});
  return hit;
}

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || req.headers.has("range") || /^\/(?:api|_vercel)\//.test(url.pathname)) return;
  event.respondWith(req.mode === "navigate" ? openPage(req, url) : openFile(req, url));
});
