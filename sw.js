/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. FILES (every file and its version) is written by scripts/build_views.js. */
const FILES = {"js/early.js":"c39aa79d","styles.css":"0d5e028d","js/text.js":"1176b789","js/views.js":"6579f5b0","js/player.js":"ddf3e6d5","js/app.js":"82c18d14","js/search.js":"9d8d0cea","js/about.js":"54806812","config.js":"fdf49fa4","data/find.js":"acf1dc70","data/old.js":"48dc45e9","data/books/ayin-beis.js":"1387d4aa","data/books/bemishnas.js":"f51c174b","data/books/chazaros.js":"c03e405d","data/books/derech-mitzvosecha.js":"c4577fcd","data/books/farbrengens.js":"a23a1cdf","data/books/hadranim.js":"17fec08a","data/books/igeres-hakodesh.js":"a42d2feb","data/books/igeres-hateshuvah.js":"260f6bcc","data/books/inyana.js":"7b0b68de","data/books/likutei-sichos.js":"cbb7033e","data/books/likutei-torah.js":"581e668c","data/books/maamarim.js":"c838eb50","data/books/melukat.js":"bfed9f3f","data/books/moadim.js":"443881f2","data/books/nigunim.js":"e18ee0b1","data/books/parsha.js":"54a34c5b","data/books/rashab.js":"3b852172","data/books/rayatz.js":"2077f35d","data/books/reshimos.js":"d6426db2","data/books/samech-vov.js":"14add029","data/books/sefer-hasichos.js":"70fc1c7a","data/books/shaar-hayichud.js":"55c6789a","data/books/tanya.js":"3e58b508","data/books/topics.js":"401018fd","data/books/torah-or.js":"366f2cc2","data/ids/0.js":"ced11acb","data/ids/1.js":"b20e3a99","data/ids/10.js":"3faad6b1","data/ids/11.js":"47268988","data/ids/12.js":"8e8dbd47","data/ids/13.js":"03d8ac10","data/ids/14.js":"735f568b","data/ids/15.js":"f001076a","data/ids/2.js":"8b8608b0","data/ids/3.js":"0d4557f8","data/ids/4.js":"e5b0a8d8","data/ids/5.js":"6433147c","data/ids/6.js":"bff5ec9f","data/ids/7.js":"2eb2c99d","data/ids/8.js":"43f507fd","data/ids/9.js":"6044c0cd","data/more/ayin-beis.js":"9c360088","data/more/bemishnas.js":"a2f7a577","data/more/chazaros.js":"09f9be66","data/more/derech-mitzvosecha.js":"c063b90d","data/more/farbrengens.js":"2aa8d486","data/more/hadranim.js":"9ea4e9f4","data/more/igeres-hakodesh.js":"3e26352f","data/more/igeres-hateshuvah.js":"2fc1e70b","data/more/inyana.js":"59cc9ed9","data/more/likutei-sichos.js":"8e7abd98","data/more/likutei-torah.js":"c99dcf3e","data/more/maamarim.js":"1e2749bb","data/more/melukat.js":"6cc40dfa","data/more/moadim.js":"a7b8daa3","data/more/nigunim.js":"1d4d5180","data/more/parsha.js":"a2bf665d","data/more/rashab.js":"9b8f1267","data/more/rayatz.js":"0f405250","data/more/reshimos.js":"77a39283","data/more/samech-vov.js":"13397525","data/more/sefer-hasichos.js":"3e0035c7","data/more/shaar-hayichud.js":"b57b8218","data/more/tanya.js":"872469b7","data/more/topics.js":"a9ae7573","data/more/torah-or.js":"efb8b029","data/boot.js":"8968c0bf"};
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
