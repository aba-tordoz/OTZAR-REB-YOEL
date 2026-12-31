/* Every address that is not a file: /tanya, /tanya/<chapter>, /s/<recording>, /library ...
   Sends the normal page with the right name, link preview and content already in it, so a shared link shows
   what it is and search engines can read it. The browser then takes over (js/app.js) with the same templates. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const V = require("../js/views.js");

const ROOT = join(__dirname, "..");
const SITE = "https://otzar-reb-yoel.vercel.app";
const NAME = "אוצר שיעורי ר׳ יואל";
const cache = new Map();
const text = file => { if (!cache.has(file)) cache.set(file, readFileSync(join(ROOT, file), "utf8")); return cache.get(file); };
function parsed(file, from) {
  const key = "json:" + file;
  if (!cache.has(key)) { const s = text(file); cache.set(key, JSON.parse(s.slice(s.indexOf(from), Math.max(s.lastIndexOf("}"), s.lastIndexOf('"')) + 1))); }
  return cache.get(key);
}
const boot = () => parsed("data/boot.js", "{");
const book = slug => parsed(`data/books/${slug}.js`, "{");

const at = (route, name) => ({ name, item: `${SITE}/${route}` });
/* The shared link of a lesson. The chapter is in it only when the link alone would lead to another one that has the same recording. */
function linkOf(t) {
  const f = find(t.id);
  return `s/${t.id}${f && f.unit.id !== t.unit ? `?in=${t.slug}/${t.unit}` : ""}`;
}
/* A lesson for search engines. An unknown length is left out. Its address is the shared link, which opens the player. */
const audio = t => ({ "@type": "AudioObject", name: V.fullTitle(t), url: `${SITE}/${linkOf(t)}`, ...(t.d > 0 ? { duration: `PT${t.d}S` } : {}),
  ...(t.langs ? { inLanguage: t.langs.split(",") } : {}), ...(t.slug === "nigunim" ? {} : { author: { "@type": "Person", name: "הרב יואל כהן" } }) });
const trackAt = (slug, b, unit, set, i) => ({ ...V.track(V.shelfOf(boot(), slug), b, unit, set, i), langs: b.s[set][1] });

const isShelf = slug => boot().shelves.some(s => s[0] === slug);
/* recording id -> place, in the chapter that the link names if it is there. The same rule as findId() in js/app.js */
function find(id, chapter = "") {
  if (!/^[\w-]{3,120}$/.test(id)) return null;
  const [home, only] = String(chapter).split("/");
  if (only && isShelf(home)) {
    const b = book(home), place = V.placeOf(b, V.holds(b, id), only);
    if (place) return { slug: home, book: b, ...place };
  }
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 65521;
  const rows = parsed(`data/ids/${n % 16}.js`, '"').split("\n"), row = rows.find(r => r.startsWith(id + " "));
  if (!row) return null;
  if (row.endsWith(" -")) return { gone: true };
  const [, shelf, lesson, part = 0] = row.split(" "), slug = boot().shelves[shelf][0], b = book(slug);
  const place = only && V.placeOf(b, V.holds(b, b.l[lesson][1][part][2]), only) || V.placeOf(b, l => l === +lesson);
  return place && { slug, book: b, ...place };
}
/* "שיעור באידיש ובעברית של ר׳ יואל כהן" */
const whose = (shelf, langs) => (shelf.voices === "songs" ? "" : `${shelf.voices === "parts" ? "הקלטה" : "שיעור"} ${langs ? langs.split(",").map(l => "ב" + V.LANG[l]).join(" ו") + " " : ""}של ר׳ יואל כהן`);
/* What a link to a lesson says under its name: what the name does not say yet */
function aboutLesson(shelf, unit, t) {
  const name = V.fullTitle(t), more = [shelf.name, unit.volume, t.topic].filter(x => x && !name.includes(x));
  return V.facts([...new Set(more), V.length(t.d), whose(shelf, t.langs)]);
}

const PLAIN = { library: ["ספרייה", "כל השיעורים של ר׳ יואל כהן, לפי ספר ונושא."], search: ["חיפוש", "חיפוש בכל שיעורי ר׳ יואל כהן."], my: ["שלי", ""], more: ["עוד", ""], feedback: ["יצירת קשר", ""], send: ["שליחת הקלטות", ""], about: ["על האתר", ""] };

const NOT_HIS = () => ({ status: 410, title: "ההקלטה הוסרה", about: "התברר שהדובר בהקלטה אינו ר׳ יואל.", html: V.NOT_HIS(), hidden: true });

function view(path, query) {
  const b = boot(), [a = "", unit = "", course = ""] = path.split("/"), known = isShelf(a);
  // More than an address has: /tanya/<chapter>/junk goes to the chapter
  const clean = [a, unit, known && unit === "series" ? course : ""].filter(Boolean).join("/");
  if ((known || (a === "s" && unit)) && clean !== path) {
    const more = new URLSearchParams(Object.entries(query).filter(([k]) => ["in", "t", "open", "at", "all"].includes(k)));
    return { status: 301, to: "/" + clean.split("/").map(encodeURIComponent).join("/") + (more.size ? "?" + more : "") };
  }
  if (path === "share" || (a === "s" && unit)) {
    const f = find(a === "s" ? unit : String(query.shiur || ""), query.in);
    if (f?.gone) return NOT_HIS();
    if (!f) return { status: a === "s" ? 404 : 200, title: "", about: "", html: "", hidden: true };
    const t = trackAt(f.slug, f.book, f.unit, f.set, f.at), path = f.book.u.length > 1 ? `${f.slug}/${f.unit.id}` : f.slug;
    return { title: V.fullTitle(t), about: aboutLesson(V.shelfOf(b, f.slug), f.unit, t), html: V.unitPage(b, f.slug, f.book, f.unit.id, { open: f.set }),
      canonical: path, url: linkOf(t), slug: f.slug, trail: path === f.slug ? [] : [at(path, f.unit.title)], sounds: [audio(t)] };
  }
  if (Object.hasOwn(PLAIN, path)) return { title: PLAIN[path][0], about: PLAIN[path][1], html: path === "library" ? V.library(b) : "", canonical: path, hidden: ["my", "about"].includes(path) };
  if (parsed("data/old.js", "{").gone.includes(a)) return NOT_HIS();
  if (!known) return { status: 404, title: "העמוד לא נמצא", about: "", html: "", hidden: true };
  const data = book(a), series = unit === "series", u = !series && unit && V.unitOf(data, unit);
  if (unit && !u && !series) {
    const to = parsed("data/old.js", "{").moved[`${a}/${unit}`];
    if (to) return { status: 301, to: "/" + to };
  }
  if (series && !V.isSeries(a) && !data.c.some(c => c[0] === course)) return { status: 301, to: "/" + a };
  const m = V.meta(b, a, data, series ? "" : unit, series && (course || true));
  const html = unit === "series" ? (course ? V.coursePage(b, a, data, course) : V.shelfPage(b, a, data, { courses: true })) : unit ? V.unitPage(b, a, data, unit) : V.shelfPage(b, a, data);
  if (!html) return { ...V.meta(b, a, data), status: 404, html: V.MOVED + V.shelfPage(b, a, data), canonical: a, slug: a };
  const main = u && (u.sets[0] ?? u.wide[0]);
  return { ...m, html, canonical: u && data.u.length === 1 ? a : path, slug: a, trail: u && data.u.length > 1 ? [at(path, u.title)] : series && V.isSeries(a) ? [at(a + "/series", "סדרות")] : [],
    sounds: u ? data.s[main][2].slice(0, 20).map((_, i) => audio(trackAt(a, data, u, main, i))) : [] };
}

function render(path, query) {
  let html = text("index.html").replace(/\b(src|href)="(?!https?:|\/|#|data:)(?:\.\/)?([^"]*)"/g, '$1="/$2"');
  let v;
  V.setHref(route => "/" + route);
  // The file itself is the home page: its content is replaced on every other address
  const fill = content => { html = html.replace(/(<main id="page"[^>]*?)(?: data-server="1")?><!--page-->[^]*<!--\/page-->/, (_, tag) => `${tag}${content ? ' data-server="1"' : ""}>${content}`); };
  try { v = view(path, query); } catch (error) { console.warn("page", path, error.message); fill(""); return { status: 200, html }; }
  if (v.to) return { status: v.status, to: v.to };
  fill(v.html);
  const set = (pattern, value) => { html = html.replace(pattern, (_, before, after) => before + V.esc(value) + after); };
  if (v.title) {
    const title = `${v.title} | ${NAME}`;
    html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${V.esc(title)}</title>`);
    set(/(<meta property="og:title" content=")[^"]*(")/, v.title);
    if (v.about) { set(/(<meta property="og:description" content=")[^"]*(")/, v.about); set(/(<meta name="description" content=")[^"]*(")/, v.about); }
  }
  if (v.canonical) {
    set(/(<link rel="canonical" href=")[^"]*(")/, `${SITE}/${v.canonical}`);
    set(/(<meta property="og:url" content=")[^"]*(")/, `${SITE}/${v.url || v.canonical}`);
  }
  if (v.hidden) html = html.replace("</title>", '</title>\n  <meta name="robots" content="noindex">');
  if (v.slug) {
    const shelf = V.shelfOf(boot(), v.slug), file = `data/books/${v.slug}.js`, trail = [at("library", "ספרייה"), at(v.slug, shelf.name), ...(v.trail || [])];
    const graph = [{ "@type": "BreadcrumbList", itemListElement: trail.map((x, i) => ({ "@type": "ListItem", position: i + 1, ...x })) }, ...(v.sounds || [])];
    set(/(<meta property="og:image" content=")[^"]*(")/, `${SITE}/assets/covers/${v.slug}.png`);
    set(/(<meta property="og:image:width" content=")[^"]*(")/, "512");
    set(/(<meta property="og:image:height" content=")[^"]*(")/, "512");
    set(/(<meta property="og:image:alt" content=")[^"]*(")/, shelf.name);
    set(/(<meta name="twitter:card" content=")[^"]*(")/, "summary");
    html = html.replace("</head>", () => `  <link rel="preload" as="script" href="/${file}?v=${boot().files[file]}">
  <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>\n</head>`);
  }
  return { status: v.status || 200, html };
}

module.exports = (req, res) => {
  const url = new URL(req.url || "/", "http://localhost"), query = req.query || Object.fromEntries(url.searchParams);
  let path = typeof query.path === "string" ? query.path : url.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep it as it came */ }
  path = path.replace(/^\/+|\/+$/g, "");
  if (/\.\w{1,12}$/.test(path)) { res.statusCode = 404; res.setHeader("Content-Type", "text/plain; charset=utf-8"); return res.end("Not found"); }
  if (path === "basi5727") {
    let to = "/maamarim";
    try { to += "/" + parsed("data/old.js", "{").u.maamarim['באתי לגני - תשכ"ז']; } catch { /* the book itself is close enough */ }
    res.statusCode = 302; res.setHeader("Location", to); return res.end();
  }
  const page = render(path, query);
  if (page.to) { res.statusCode = page.status; res.setHeader("Location", page.to); res.setHeader("Cache-Control", "public, max-age=0, s-maxage=86400"); return res.end(); }
  res.statusCode = page.status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", page.status === 200 ? "public, max-age=0, s-maxage=86400" : "no-store");
  res.end(page.html);
};
