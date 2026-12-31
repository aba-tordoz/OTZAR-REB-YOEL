/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. FILES (every file and its version) is written by scripts/build_views.js. */
const FILES = {"js/early.js":"c39aa79d","styles.css":"c90928ed","js/text.js":"1176b789","js/views.js":"140cd060","js/player.js":"ff6c7024","js/app.js":"56efc6c4","js/search.js":"651c51e4","js/about.js":"54806812","config.js":"fdf49fa4","data/find.js":"cb421f5b","data/old.js":"48dc45e9","data/books/ayin-beis.js":"c482adc9","data/books/bemishnas.js":"f51c174b","data/books/chazaros.js":"4f77c1b5","data/books/derech-mitzvosecha.js":"c61b299f","data/books/farbrengens.js":"aebe7091","data/books/hadranim.js":"5c3b047a","data/books/igeres-hakodesh.js":"87fd200d","data/books/igeres-hateshuvah.js":"260f6bcc","data/books/inyana.js":"95f2281d","data/books/likutei-sichos.js":"c876fefa","data/books/likutei-torah.js":"ef4881af","data/books/maamarim.js":"1ef3cb7a","data/books/melukat.js":"77706996","data/books/moadim.js":"f4dd408c","data/books/nigunim.js":"3cb97f9c","data/books/parsha.js":"54a34c5b","data/books/rashab.js":"d8d112be","data/books/rayatz.js":"50eb2d6f","data/books/reshimos.js":"08978d38","data/books/samech-vov.js":"fcf61833","data/books/sefer-hasichos.js":"6a50c8b2","data/books/shaar-hayichud.js":"a40e74df","data/books/tanya.js":"5829ba1d","data/books/topics.js":"26c214a1","data/books/torah-or.js":"58313471","data/ids/0.js":"460091a2","data/ids/1.js":"4ffd83c0","data/ids/10.js":"fd6ee86b","data/ids/11.js":"ce6d1f1d","data/ids/12.js":"298bd2fe","data/ids/13.js":"c6b3112c","data/ids/14.js":"0dc58265","data/ids/15.js":"ee4f1c02","data/ids/2.js":"882ec1a2","data/ids/3.js":"4d4e2a73","data/ids/4.js":"63f5ad97","data/ids/5.js":"22cc1005","data/ids/6.js":"2fe65b40","data/ids/7.js":"8c0844dd","data/ids/8.js":"1a20086f","data/ids/9.js":"bfba542f","data/more/ayin-beis.js":"c8a13c04","data/more/bemishnas.js":"a2f7a577","data/more/chazaros.js":"fa40b110","data/more/derech-mitzvosecha.js":"c063b90d","data/more/farbrengens.js":"1dc971cc","data/more/hadranim.js":"9ea4e9f4","data/more/igeres-hakodesh.js":"3e26352f","data/more/igeres-hateshuvah.js":"2fc1e70b","data/more/inyana.js":"59cc9ed9","data/more/likutei-sichos.js":"8e7abd98","data/more/likutei-torah.js":"c99dcf3e","data/more/maamarim.js":"1e2749bb","data/more/melukat.js":"5d560995","data/more/moadim.js":"e95de207","data/more/nigunim.js":"1d4d5180","data/more/parsha.js":"a2bf665d","data/more/rashab.js":"9b8f1267","data/more/rayatz.js":"0f405250","data/more/reshimos.js":"77a39283","data/more/samech-vov.js":"1e5a3e43","data/more/sefer-hasichos.js":"3e0035c7","data/more/shaar-hayichud.js":"b57b8218","data/more/tanya.js":"506c3ad4","data/more/topics.js":"e97fe2fa","data/more/torah-or.js":"efb8b029","data/boot.js":"4705b175"};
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
