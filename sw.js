/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. FILES (every file and its version) is written by scripts/build_views.js. */
const FILES = {"js/early.js":"c39aa79d","styles.css":"581d97bb","js/text.js":"d35ece9a","js/views.js":"e69ac359","js/player.js":"3dc02fa1","js/app.js":"56e7c850","js/search.js":"25cf0cce","js/about.js":"54806812","config.js":"fdf49fa4","data/find.js":"4dce9ba1","data/old.js":"f0f4e769","data/books/ayin-beis.js":"a247c450","data/books/bemishnas.js":"f51c174b","data/books/chazaros.js":"73c31e17","data/books/derech-mitzvosecha.js":"cde85458","data/books/farbrengens.js":"5b90abe1","data/books/hadranim.js":"abada975","data/books/igeres-hakodesh.js":"87c757d6","data/books/igeres-hateshuvah.js":"38e0cffa","data/books/inyana.js":"39a8d086","data/books/likutei-sichos.js":"e9225fe5","data/books/likutei-torah.js":"a0937a94","data/books/maamarim.js":"c838eb50","data/books/melukat.js":"03395796","data/books/moadim.js":"1fcf7876","data/books/nigunim.js":"6d398dce","data/books/parsha.js":"7ab2e831","data/books/rashab.js":"7589e1ab","data/books/rayatz.js":"0d85b323","data/books/reshimos.js":"d6426db2","data/books/samech-vov.js":"6c58ed2b","data/books/sefer-hasichos.js":"0137c2d5","data/books/shaar-hayichud.js":"c02dd172","data/books/tanya.js":"38a2f77a","data/books/topics.js":"9c14779e","data/books/torah-or.js":"7890a332","data/ids/0.js":"bc1809f2","data/ids/1.js":"dd08c71c","data/ids/10.js":"7a0aa210","data/ids/11.js":"2f0d1f07","data/ids/12.js":"f724b1b0","data/ids/13.js":"22a0a72a","data/ids/14.js":"fecd364a","data/ids/15.js":"8d2869c7","data/ids/2.js":"2d459f24","data/ids/3.js":"faa4b181","data/ids/4.js":"b1e895a4","data/ids/5.js":"b7e109a2","data/ids/6.js":"85f1e8c7","data/ids/7.js":"52223baf","data/ids/8.js":"daf7364b","data/ids/9.js":"ee2e3d93","data/more/ayin-beis.js":"9c360088","data/more/bemishnas.js":"a2f7a577","data/more/chazaros.js":"301c5a9a","data/more/derech-mitzvosecha.js":"b201abc2","data/more/farbrengens.js":"3b065ddc","data/more/hadranim.js":"2ed4f62a","data/more/igeres-hakodesh.js":"b8b03a34","data/more/igeres-hateshuvah.js":"25ee5f8f","data/more/inyana.js":"b8a58e75","data/more/likutei-sichos.js":"a6a1dcf3","data/more/likutei-torah.js":"e3143a65","data/more/maamarim.js":"1e2749bb","data/more/melukat.js":"30334f7c","data/more/moadim.js":"90d63ae7","data/more/nigunim.js":"950642f7","data/more/parsha.js":"407bc06c","data/more/rashab.js":"42d34fa8","data/more/rayatz.js":"bc7af0e5","data/more/reshimos.js":"77a39283","data/more/samech-vov.js":"0af3959b","data/more/sefer-hasichos.js":"3e0035c7","data/more/shaar-hayichud.js":"0bb9e906","data/more/tanya.js":"7d025fd2","data/more/topics.js":"49b2de73","data/more/torah-or.js":"efb8b029","data/boot.js":"134ed7ca"};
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
