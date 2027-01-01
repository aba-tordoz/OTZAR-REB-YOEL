/* Keeps the pages a visitor already opened on the phone: the next visit is quick, and lists open without a connection.
   Recordings themselves are never stored. FILES (every file and its version) is written by scripts/build_views.js. */
const FILES = {"js/early.js":"ddf17a88","styles.css":"4e5d782a","js/text.js":"39767f8d","js/views.js":"7db4ae41","js/player.js":"df448809","js/app.js":"3eef69c1","js/search.js":"6cacbb9f","js/about.js":"076958f8","config.js":"fdf49fa4","data/find.js":"ac1b9ef0","data/old.js":"860deaaf","data/books/ayin-beis.js":"3917c0ef","data/books/chazaros.js":"db90fcae","data/books/derech-mitzvosecha.js":"d44b9ef6","data/books/farbrengens.js":"3a0cb261","data/books/hadranim.js":"8e8115d2","data/books/igeres-hakodesh.js":"16066fa9","data/books/igeres-hateshuvah.js":"1f83ac49","data/books/inyana.js":"a4cb2e75","data/books/likutei-sichos.js":"c2893f59","data/books/likutei-torah.js":"1643f1f3","data/books/maamarim.js":"7d1f4ef4","data/books/melukat.js":"d2f5706b","data/books/moadim.js":"e4af4491","data/books/nigunim.js":"7bcc4ced","data/books/parsha.js":"42ceddb1","data/books/rashab.js":"7ee9e4f4","data/books/rayatz.js":"6c4f3e1f","data/books/reshimos.js":"1ad2acb9","data/books/samech-vov.js":"29716c12","data/books/sefer-hasichos.js":"91f161f8","data/books/shaar-hayichud.js":"bb51f410","data/books/tanya.js":"dffe0b76","data/books/topics.js":"6598ef1e","data/books/torah-or.js":"66ba1184","data/ids/0.js":"f6c366bf","data/ids/1.js":"cd2d627a","data/ids/10.js":"d8b5b415","data/ids/11.js":"1e4140c6","data/ids/12.js":"2be5f173","data/ids/13.js":"82a1a634","data/ids/14.js":"7da711ef","data/ids/15.js":"018f2ca9","data/ids/2.js":"b4808c98","data/ids/3.js":"60350be7","data/ids/4.js":"1b308e62","data/ids/5.js":"eaec625b","data/ids/6.js":"3722bde5","data/ids/7.js":"330371c6","data/ids/8.js":"642e21f4","data/ids/9.js":"0e2ac0c1","data/more/ayin-beis.js":"1778f77e","data/more/chazaros.js":"fa40b110","data/more/derech-mitzvosecha.js":"19cf8a39","data/more/farbrengens.js":"5fc21f2e","data/more/hadranim.js":"9ea4e9f4","data/more/igeres-hakodesh.js":"3e26352f","data/more/igeres-hateshuvah.js":"2fc1e70b","data/more/inyana.js":"59cc9ed9","data/more/likutei-sichos.js":"5eb687b7","data/more/likutei-torah.js":"c99dcf3e","data/more/maamarim.js":"1e2749bb","data/more/melukat.js":"9b31c34a","data/more/moadim.js":"e95de207","data/more/nigunim.js":"1d4d5180","data/more/parsha.js":"a2bf665d","data/more/rashab.js":"43b00dda","data/more/rayatz.js":"0f405250","data/more/reshimos.js":"77a39283","data/more/samech-vov.js":"290414c8","data/more/sefer-hasichos.js":"fd40740c","data/more/shaar-hayichud.js":"f67deeaf","data/more/tanya.js":"0fef9338","data/more/topics.js":"e97fe2fa","data/more/torah-or.js":"efb8b029","data/boot.js":"39c79428"};
const CACHE = "otzar-files";
const address = file => `./${file}?v=${FILES[file]}`;
const FIRST = ["styles.css", "config.js", "data/boot.js", "js/early.js", "js/text.js", "js/views.js", "js/player.js", "js/app.js"];
const FIXED = ["./manifest.webmanifest", ...["heebo-hebrew", "heebo-signs", "frank-hebrew", "frank-signs"].map(f => `./assets/fonts/${f}.woff2`)];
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
  if (req.method !== "GET" || url.origin !== location.origin || req.headers.has("range") || /^\/(?:(?:api|_vercel)\/|upload(?:\.html)?$|js\/upload\.js$)/.test(url.pathname)) return;
  event.respondWith(req.mode === "navigate" ? openPage(req, url) : openFile(req, url));
});
