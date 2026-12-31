/* The site itself: addresses, loading, pages, the player's screens and the visitor's own lists.
   Templates are in js/views.js, playing is in js/player.js, the search page is in js/search.js. */
(function () {
  "use strict";
  const V = window.OtzarViews, P = window.OtzarPlayer, BOOT = window.OTZAR_BOOT, CONFIG = window.SITE_CONFIG || {};
  const { esc, icon, length, clock, facts } = V;
  const $ = id => document.getElementById(id);
  const page = $("page");
  const SITE = "https://otzar-reb-yoel.vercel.app", NAME = "אוצר שיעורי ר׳ יואל";
  const KEYS = { saved: "reb_yoel_bookmarks_v1", history: "reb_yoel_history_v1", theme: "reb_yoel_theme_v2", lang: "otzar_lang_v1", cards: "otzar_cards_v1" };
  const ROOT = new URL("../", document.currentScript.src);
  // Real addresses (/tanya/...) need our server. A copy opened from the computer uses #/tanya/... instead.
  const PATHS = location.protocol.startsWith("http") && !/\.github\.io$/.test(location.hostname);
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };

  /* ================= loading data files ================= */
  const waiting = new Map(), loaded = new Map();
  const arrive = (key, data) => {
    loaded.set(key, data);
    if (window.OTZAR.v && window.OTZAR.v !== BOOT.files[`data/${key}.js`]) outdated = true;
    window.OTZAR.v = "";
  };
  window.OTZAR = {
    book: (slug, data) => arrive("books/" + slug, data), more: (slug, data) => arrive("more/" + slug, data),
    ids: (n, data) => arrive("ids/" + n, data), find: data => arrive("find", data), old: data => arrive("old", data),
    about: html => arrive("about", html), search: page => arrive("search", page),
  };
  function load(key, file = `data/${key}.js`) {
    if (loaded.has(key)) return Promise.resolve(loaded.get(key));
    if (!waiting.has(key)) {
      waiting.set(key, new Promise((done, fail) => {
        const tag = document.createElement("script");
        const end = error => { clearTimeout(limit); waiting.delete(key); error ? fail(new Error(`${error} ${key}`)) : done(loaded.get(key)); };
        let late = false;                                  // a weak signal: say so after 15 seconds, and still open the page if the file comes
        const limit = setTimeout(() => { late = true; end("offline"); }, 15000);
        tag.src = new URL(`${file}?v=${BOOT.files[file] || BOOT.v}`, ROOT).href;
        tag.onload = () => {
          tag.remove();
          if (renew()) return;
          end(loaded.has(key) ? "" : "empty");
          if (late && page.querySelector("[data-act=again]")) open();
        };
        tag.onerror = () => { tag.remove(); end("offline"); };
        document.head.append(tag);
      }));
    }
    return waiting.get(key);
  }

  /* A new version of the site while this page is open: it starts with the next move between pages, never while something plays. */
  let outdated = false;
  function renew() {
    if (!outdated || ["playing", "loading"].includes(P.state.status) || P.isVideoOnly()) return false;
    try {
      if (Date.now() - JSON.parse(sessionStorage.getItem("otzar_renewed") || "[0]")[0] < 12e4) return false;
      sessionStorage.setItem("otzar_renewed", JSON.stringify([Date.now()]));
    } catch { return false; }
    location.reload();
    return true;
  }
  /* The lesson in the player and its minute, kept as long as this tab lives. Phones reload a tab that slept, and then
     the lesson waits in the player as it did, also one that came by a shared link and was not played yet. */
  const NOW = "otzar_now";
  let notedAt = 0;
  function note() {
    const t = P.current();
    notedAt = P.time();
    try {
      const over = P.state.status === "ended";             // the place is kept inside the file that plays, with that file's own id
      if (t) sessionStorage.setItem(NOW, JSON.stringify([t.id, over ? 0 : Math.floor(P.position()), t.slug, t.unit, t.set, t.course, t.parts[over ? 0 : P.state.part][2]]));
      else sessionStorage.removeItem(NOW);
    } catch { /* no storage */ }
  }
  function noted() { try { return JSON.parse(sessionStorage.getItem(NOW)); } catch { return null; } }
  P.bus.addEventListener("track", note);
  P.bus.addEventListener("time", () => { if (P.current() && Math.abs(P.time() - notedAt) >= 5) note(); });
  for (const name of ["pagehide", "visibilitychange"]) addEventListener(name, () => { if (P.current()) note(); });
  async function reopen() {
    const [id, at, slug, unit, set, course, file] = noted() || [];
    if (!id || P.current()) return;
    const b = BOOT.shelves.some(s => s[0] === slug) && await book(slug), u = b && V.unitOf(b, unit);
    const place = u ? (b.s[set]?.[2] || []).findIndex(l => b.l[l][1][0][2] === id) : -1;
    // The same recording it was heard in. If the book has changed since, wherever the lesson is now.
    const f = place >= 0 ? { slug, book: b, unit: u, set, at: place } : await findId(id, slug, unit);
    if (f && !P.current()) P.play(...queueOf(f.slug, f.book, f.unit, f.set, f.at, course), { paused: true, waited: true, at, part: Math.max(0, f.book.l[f.book.s[f.set][2][f.at]][1].findIndex(p => p[2] === file)) });
  }
  function watchVersions() {
    const worker = navigator.serviceWorker, mine = new URL(document.querySelector('script[src*="data/boot.js"]').src).searchParams.get("v");
    worker.addEventListener("message", e => { if (e.data !== mine) outdated = true; });
    // The worker did not see the lists that were loaded before it took over: it is asked to keep them too
    worker.addEventListener("controllerchange", () => worker.controller?.postMessage(performance.getEntriesByType("resource").map(e => e.name).filter(u => u.startsWith(new URL("data/", ROOT).href))));
    worker.register(new URL("sw.js", ROOT).href).then(registration => {
      let last = Date.now();
      const look = () => { if (document.visibilityState === "visible" && Date.now() - last > 6e5) { last = Date.now(); registration.update().catch(() => {}); } };
      document.addEventListener("visibilitychange", look);
      setInterval(look, 18e5);
    }).catch(() => {});
  }
  const book = slug => load("books/" + slug);

  /* recording id -> its lesson. A lesson on two chapters stands in both: slug and unit say in which one it was heard, saved or shared.
     Without them, or when it is no longer there, the first one. The same rule as idFile() in scripts/build_views.js */
  async function idRow(id) {                               // recording id -> shelf, lesson, part, second it begins at; "-" for a recording of another speaker
    if (!/^[\w-]{3,120}$/.test(id)) return null;
    let n = 0;
    for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 65521;
    const rows = await load("ids/" + (n % 16)), at = ("\n" + rows).indexOf("\n" + id + " ");
    return at < 0 ? null : rows.slice(at, (rows + "\n").indexOf("\n", at)).split(" ");
  }
  const notHis = async id => (await idRow(id).catch(() => null))?.[1] === "-";
  async function findId(id, slug = "", unit = "") {
    if (!/^[\w-]{3,120}$/.test(id)) return null;
    if (unit && BOOT.shelves.some(s => s[0] === slug)) {
      const b = await book(slug), place = V.placeOf(b, V.holds(b, id), unit);
      if (place) return { slug, book: b, ...place, part: b.l[b.s[place.set][2][place.at]][1].findIndex(p => p[2] === id) };
    }
    const [, shelf = "-", lesson, part = 0, from = 0] = await idRow(id) || [];
    if (shelf === "-") return null;
    const home = BOOT.shelves[shelf][0], b = await book(home), own = b.l[lesson][1][part][2];      // a copy answers with the id of its main recording
    if (unit && V.placeOf(b, V.holds(b, own), unit)) return findId(own, home, unit);
    const place = V.placeOf(b, l => l === +lesson);
    return place && { slug: home, book: b, ...place, part: +part, from: +from };
  }
  const trackAt = (slug, b, unit, set, at, series) => V.track(V.shelfOf(BOOT, slug), b, unit, set, at, series);
  async function trackById(id, slug, unit) { const f = await findId(id, slug, unit); return f && trackAt(f.slug, f.book, f.unit, f.set, f.at); }

  /* ================= what the visitor keeps on this phone ================= */
  const list = key => { const v = P.read(key, []); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; };
  let saved = list(KEYS.saved), history40 = list(KEYS.history), cards = P.read(KEYS.cards, {});
  // Another open tab may have written meanwhile: read again before every change
  const reread = () => { saved = list(KEYS.saved); history40 = list(KEYS.history); cards = P.read(KEYS.cards, {}); };
  addEventListener("storage", e => {
    if (![KEYS.saved, KEYS.history, KEYS.cards].includes(e.key)) return;
    reread();
    drawPlayer();
    if (e.key === KEYS.cards) return;
    if (route.name === "my") render({ y: scrollY }); else resumeCard();
  });
  /* What a list shows of a lesson, with the chapter it was heard in. A saved lesson has a card of its own ("+" before the id):
     it keeps the chapter it was saved from, also when it is heard later in another one. */
  const cardFrom = t => [t.slug, t.unit, t.title, t.sub, t.parts.map(p => ["", p[1], p[2]])];
  function putCards(more) {
    const keep = new Set([...saved.map(id => "+" + id), ...history40]);
    cards = Object.fromEntries(Object.entries({ ...cards, ...more }).filter(([key]) => key in more || keep.has(key)));
    P.save(KEYS.cards, cards);
  }
  function readCard(id, kept) {
    const card = kept ? cards["+" + id] || cards[id] : cards[id] || cards["+" + id];
    if (card?.[4]?.[0]?.[2] !== id) return null;
    const [slug, unit, title, sub, parts] = card;
    return { id, slug, unit, title, sub, parts, d: parts.reduce((n, p) => n + p[1], 0) };
  }
  /* Lists of the previous version of the site hold only ids, also of a second tape side or of a copy. Each is changed once to the id of
     its lesson, so that a lesson stands in the list once and can be taken off it. An id that is not found now stays as it is. */
  async function settle(ids) {
    const names = new Map();
    await Promise.all([...new Set(ids)].filter(id => !readCard(id)).map(async id => { const t = await trackById(id).catch(() => null); if (t) names.set(id, t); }));
    rename(names);
  }
  function rename(names) {
    if (!names.size) return;
    reread();
    const to = list => [...new Set(list.map(id => names.get(id)?.id || id))], more = {};
    for (const [id, t] of names) {
      if (saved.includes(id)) more["+" + t.id] = cards["+" + t.id] || cardFrom(t);
      if (history40.includes(id)) more[t.id] = cards[t.id] || cardFrom(t);
    }
    saved = to(saved);
    history40 = to(history40);
    P.save(KEYS.saved, saved);
    P.save(KEYS.history, history40);
    putCards(more);
    drawPlayer();
  }
  async function cardOf(id) {
    if (!readCard(id)) {
      const t = await trackById(id);
      if (!t) return null;
      rename(new Map([[id, t]]));
      return t;
    }
    return readCard(id);
  }
  /* A recording that is not on the site any more */
  function forget(id) {
    reread();
    saved = saved.filter(x => x !== id);
    history40 = history40.filter(x => x !== id);
    P.save(KEYS.saved, saved);
    P.save(KEYS.history, history40);
    putCards({});
    render({ y: scrollY });
  }
  const isSaved = track => track.parts.some(p => saved.includes(p[2]));
  function keep(track) {
    reread();
    const on = !isSaved(track), was = saved;
    saved = on ? [track.id, ...saved] : saved.filter(id => !track.parts.some(p => p[2] === id));
    if (!P.save(KEYS.saved, saved)) { saved = was; return toast("הדפדפן לא מאפשר לאתר לשמור במכשיר הזה. אולי נגמר המקום, או שהגלישה פרטית."); }
    putCards(on ? { ["+" + track.id]: cardFrom(track) } : {});
    toast(on ? "השיעור נשמר. הוא מחכה ב״שלי״." : "השיעור הוסר מהשמורים");
    drawPlayer();
    if (route.name === "my") render({ y: scrollY });
    else settle(saved);                                    // it may already be there as a copy
  }
  let language = P.read(KEYS.lang, "");
  const tongue = () => (route.unit && V.LANG[route.query?.get("lang")] ? route.query.get("lang") : language);      // whoever searched for lessons in Hebrew gets them in the chapter too

  /* ================= addresses ================= */
  const TABS = { "": "home", library: "library", search: "search", my: "my", more: "more" };
  let route = { name: "" };
  const addressOf = r => (PATHS ? ROOT.pathname + r : r ? "#/" + r : ROOT.pathname.endsWith("/") && location.protocol !== "file:" ? "./" : "#/");
  V.setHref(addressOf);

  function readAddress() {
    const hash = location.hash.startsWith("#/") ? location.hash.slice(2) : null;
    const text = hash ?? (PATHS ? location.pathname.slice(ROOT.pathname.length) + location.search : "");
    const [path, query = ""] = text.split("?");
    return { path: decodeURIComponent(path).replace(/^index\.html$/, "").replace(/\/+$/, ""), query: new URLSearchParams(query) };
  }
  function parse(path, query) {
    const [a = "", b = "", c = ""] = path.split("/");
    if (a in TABS && !b) return { name: TABS[a] === "home" ? "" : a, query };
    if (["feedback", "send", "about"].includes(a) && !b) return { name: a, query };
    if (a === "s" && b) return { name: "s", id: b, query };
    if (BOOT.shelves.some(s => s[0] === a)) return { name: "shelf", slug: a, unit: b && b !== "series" ? b : "", series: b === "series" ? c || true : false, query };
    return { name: "lost", query };
  }

  /* Links of the previous version: ?cat=...&b=...&v=... , ?shiur=... , ?view=catalog&q=... , /share , /basi5727 */
  const OLD = ["cat", "r", "b", "v", "sec", "ma", "bm", "tm", "ts", "sgid", "view", "shiur", "go"];
  async function oldAddress() {
    const q = new URLSearchParams(location.hash.startsWith("#/") ? "" : location.hash.slice(1));
    new URLSearchParams(location.search).forEach((v, k) => q.set(k, v));
    const { path } = readAddress();
    if (path === "basi5727" || q.get("go") === "basi5727") { const old = await load("old"); return "maamarim/" + old.u.maamarim['באתי לגני - תשכ"ז']; }
    if (path && path !== "share") return null;
    if (!OLD.some(k => q.has(k))) return null;
    if (q.get("shiur")) return `s/${q.get("shiur")}${/^\d+$/.test(q.get("t") || "") ? "?t=" + q.get("t") : ""}`;
    const view = q.get("view");
    if (view === "saved") return "my";
    if (view === "feedback") return "feedback";
    if (view === "submitArchive" || view === "submit") return "send";
    if (view === "portals") return "more";
    if (view === "catalog") {
      const to = new URLSearchParams();
      if (q.get("q")) to.set("q", q.get("q"));
      if (["yi", "he"].includes(q.get("lang"))) to.set("lang", q.get("lang"));
      if (q.get("q") || !q.get("b")) return "search" + (to.size ? "?" + to : "");
    }
    const go = { tanya: "tanya", samechvov: "samech-vov", ayenbeis: "ayin-beis", sichos: "likutei-sichos", chazaros: "chazaros" }[q.get("go")];
    if (go) return go;
    const old = await load("old"), cat = q.get("cat") || "ספרים", b = q.get("b") || "";
    const books = { "ספר השיחות ורשימות": "ספר השיחות", 'המשך תרס"ו (ס"ו)': 'המשך תרס"ו', 'המשך תער"ב (ע"ב)': 'המשך תער"ב' };
    const key = Object.keys(old.cat).find(k => { const [c, r, name] = k.split("|"); return c === cat && (cat !== "ספרים" || (name === (books[b] || b) && (!q.get("r") || r === q.get("r")))); });
    if (!key) return "library";
    const slug = old.cat[key], v = q.get("v");
    for (const k of ["ma", "sec", "v", ...(cat === "ספרים" ? [] : ["b"])]) for (const name of [`${v}|${q.get(k)}`, q.get(k)]) {
      const to = old.u[slug][name];                        // written by scripts/views/old.js
      if (to !== undefined) return typeof to === "number" ? `${slug}?open=${to}` : to[0] === "/" ? to.slice(1) : `${slug}/${to}`;
    }
    return slug;
  }

  /* ---- moving between pages ---- */
  function go(to, replace) {
    leaveLayers(() => {
      replace ||= new URL(addressOf(to), location.href).href === location.href;      // already here: no second step for Back
      const { path, query } = readAddress(), from = replace ? history.state?.from : path + (`${query}` && `?${query}`);
      if (!replace) history.replaceState({ ...history.state, y: scrollY }, "");
      history[replace ? "replaceState" : "pushState"]({ n: (history.state?.n || 0) + (replace ? 0 : 1), from }, "", addressOf(to));
      shown = open();
    });
  }
  let turn = 0, shown = null;                              // shown: the page that go() is opening
  async function open(restore) {
    if (renew()) return;
    const mine = ++turn;
    try {
      const { path, query } = readAddress();
      route = parse(path, query);
      await render(restore, mine);
      if (mine === turn && !restore && query.has("open") && !query.has("at")) toVolume(+query.get("open"));
    } catch (error) {
      if (mine !== turn) return;
      console.warn(error);
      const offline = /^offline /.test(error.message);      // raised by load(); anything else is not the visitor's connection
      show(V.head("הדף לא נטען", offline ? "כנראה אין כרגע חיבור לאינטרנט." : "משהו השתבש אצלנו. אפשר לנסות שוב, או להתחיל מדף הבית.") + `<p><button type="button" class="btn" data-act="again">לנסות שוב</button>${offline ? "" : " " + V.link("", "btn ghost", "לדף הבית")}</p>`, offline ? "אין חיבור" : "הדף לא נטען");
    }
  }
  /* A link to a volume (melukat?open=2) shows that volume, not the top of the book */
  function toVolume(n) {
    const name = loaded.get("books/" + route.slug)?.v[n]?.[0];
    if (name) [...page.querySelectorAll(".vol")].find(x => x.querySelector("h2").textContent === name)?.scrollIntoView();
  }
  function show(html, title, options = {}) {
    page.innerHTML = html;
    page.removeAttribute("aria-busy");
    document.title = title ? `${title} | ${NAME}` : `${NAME} | שיעורי חסידות להאזנה`;
    const link = document.querySelector('link[rel="canonical"]');
    if (link) link.href = `${SITE}/${options.canonical ?? readAddress().path}`;
    document.querySelector('meta[name="robots"]')?.remove();
    if (options.hidden) document.head.insertAdjacentHTML("beforeend", '<meta name="robots" content="noindex">');
    for (const a of document.querySelectorAll("[data-tab]")) {
      const on = a.dataset.tab === (options.tab ?? "library");
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
    mark();
  }
  const skeleton = `<div class="wait" role="status"><span class="spin"></span><span class="sr">טוען</span></div>`;
  let first = true;

  async function render(restore, mine = ++turn) {
    const r = route, slow = setTimeout(() => { if (mine === turn && !(first && page.dataset.server)) page.innerHTML = skeleton; page.setAttribute("aria-busy", "true"); }, 250);
    const still = () => mine === turn;
    try {
      if (r.name === "") {
        document.documentElement.classList.remove("asked");
        show(V.home(BOOT, { lang: language, week: weekHtml(), resume: "", askLang: P.read(KEYS.lang, null) === null || !!restore?.ask }), "", { tab: "home", canonical: "" });
        resumeCard();
      } else if (r.name === "library") show(V.library(BOOT), "ספרייה", { tab: "library" });
      else if (r.name === "my") { const html = await myPage(); if (!still()) return; show(html, "שלי", { tab: "my" }); }
      else if (r.name === "more") show(morePage(), "עוד", { tab: "more" });
      else if (r.name === "feedback" || r.name === "send") show(formPage(r.name, r.query), r.name === "send" ? "שליחת הקלטות" : "יצירת קשר", { tab: "more" });
      else if (r.name === "about") { const html = await load("about", "js/about.js"); if (!still()) return; show(html, "על האתר", { tab: "more", hidden: true }); }
      else if (r.name === "search") {
        const [find] = await Promise.all([load("search", "js/search.js"), load("find")]);
        if (!still()) return;
        show(find.page(r.query), "חיפוש", { tab: "search", canonical: "search" });
        find.start(r.query, restore);
      } else if (r.name === "s") {
        const f = await findId(r.id, ...(r.query.get("in") || "").split("/"));
        if (!still()) return;
        const other = !f && await notHis(r.id);
        if (!still()) return;
        if (other) show(V.NOT_HIS(), "ההקלטה הוסרה", { hidden: true });
        else if (!f) { show(V.head("השיעור לא נמצא", "ייתכן שהקישור לא הועתק עד הסוף.") + `<p>${V.link("search", "btn", "לחיפוש באוצר")}</p>`, "השיעור לא נמצא", { hidden: true }); }
        else {
          const at = /^\d{1,6}$/.test(r.query.get("t") || "") ? (f.from || 0) + +r.query.get("t") : f.from || undefined;      // the minute is counted inside this file
          history.replaceState(history.state, "", addressOf(`${f.slug}/${f.unit.id}`));
          route = { name: "shelf", slug: f.slug, unit: f.unit.id, query: new URLSearchParams() };
          drawShelf(f.book, { open: f.set });
          if (P.current()?.id !== f.book.l[f.book.s[f.set][2][f.at]][1][0][2]) P.play(...queueOf(f.slug, f.book, f.unit, f.set, f.at), { at, part: f.part, paused: true });
          openFull();
        }
      } else if (r.name === "shelf") {
        const b = await book(r.slug), gone = r.unit && !V.unitOf(b, r.unit);
        const to = gone && (await load("old").catch(() => null))?.moved[`${r.slug}/${r.unit}`];
        if (!still()) return;
        if (to) return go(to, true);
        drawShelf(b, { all: r.query.get("all") === "1", open: r.query.has("open") ? +r.query.get("open") : undefined });
      } else if ((await load("old").catch(() => null))?.gone.includes(r.slug || readAddress().path.split("/")[0])) { if (still()) show(V.NOT_HIS(), "ההקלטה הוסרה", { hidden: true, tab: "" }); }
      else show(V.head("העמוד לא נמצא", "ייתכן שהקישור שגוי או שהעמוד הועבר.") + `<p>${V.link("", "btn", "לדף הבית")} ${V.link("search", "btn ghost", "לחיפוש")}</p>`, "העמוד לא נמצא", { hidden: true, tab: "" });
    } finally { clearTimeout(slow); if (still()) page.removeAttribute("aria-busy"); }
    if (!still()) return;
    if (!first || restore) {
      scrollTo(0, restore?.y || 0);
      if (r.name !== "search") (page.querySelector(restore?.focus || "h1") || page.querySelector("h1"))?.focus({ preventScroll: true });
    }
    const at = r.name === "shelf" && !r.unit && r.query.get("at"), row = at && !restore && page.querySelector(`[data-go="${r.slug}/${CSS.escape(at)}"]`);
    if (row) {                                             // back from a maamar: show its place in the list
      row.scrollIntoView({ block: "center" });
      row.focus({ preventScroll: true });
    }
    first = false;
    delete page.dataset.server;
  }

  function drawShelf(b, options) {
    const { slug, unit, series } = route, m = V.meta(BOOT, slug, b, unit, series);
    let html;
    const u = unit && V.unitOf(b, unit), now = u && heldIn(slug, b, u), stopped = u && !now ? placeIn(slug, b, u) : null;
    if (unit) html = V.unitPage(BOOT, slug, b, unit, { lang: tongue(), back: backOf(b), ...options, open: options.open ?? (now ? now.set : stopped?.begun ? stopped.set : undefined) });
    else if (series && !V.isSeries(slug) && !b.c.some(c => c[0] === series)) html = "";      // a list of series that is not on this shelf any more
    else if (series && series !== true) html = V.coursePage(BOOT, slug, b, series);
    else html = V.shelfPage(BOOT, slug, b, { ...options, lang: language, courses: series === true, week: weekHtml(new Date(), slug) });
    if (!html) {
      history.replaceState(history.state, "", addressOf(slug));
      route = { name: "shelf", slug, unit: "", query: new URLSearchParams() };
      html = V.MOVED + V.shelfPage(BOOT, slug, b, { lang: language });
    }
    show(html, m.title, b.u.length === 1 && unit ? { canonical: slug } : {});
  }
  /* The link above a chapter goes back to where the visitor came from: the search results, or the same place in the list */
  function backOf(b) {
    const { slug, unit } = route, name = V.shelfOf(BOOT, slug).name, from = history.state?.from || "", [path] = from.split("?");
    if (path === "search" || path === slug) return [from, path === slug ? name : "תוצאות החיפוש", true];
    const u = V.unitOf(b, unit);
    return [u ? `${slug}?open=${u.vol}&at=${unit}` : slug, name];
  }

  /* ================= layers: the full player and the sheets. The phone's Back button closes them. ================= */
  const layers = [];
  let afterLayers = null;
  /* A computer or a wide tablet, the same line as in styles.css: menus open at the button, not from the bottom of the screen */
  const WIDE = matchMedia("(min-width: 900px) and (min-height: 461px)"), TOUCH = matchMedia("(pointer: coarse)");
  let press = null;                                        // where the last button stood, or the mouse at a right click
  const pressed = (r, keys) => { press = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, keys, scroll: scrollY }; };
  /* Hebrew: from the right edge of the button to the left, or the other way where there is no room. Below it, or else above it. */
  function place() {
    const box = $("sheet"), edge = 8, w = box.offsetWidth, h = box.offsetHeight, fits = (v, max) => Math.max(edge, Math.min(v, max - edge));
    const below = press.bottom + 6, above = press.top - 6 - h, right = press.right - w, side = below + h > innerHeight - edge && above < edge;
    let x = right >= edge ? right : press.left;
    if (side) x = press.right + 6 + w < innerWidth - edge ? press.right + 6 : press.left - 6 - w;      // no room above or below: beside it
    box.style.left = fits(x, innerWidth - w) + "px";
    box.style.top = fits(below + h <= innerHeight - edge ? below : side ? press.top : above, innerHeight - h) + "px";
  }
  const atButton = () => $("sheet").open && $("sheet").classList.contains("menu");
  addEventListener("scroll", () => { if (atButton() && Math.abs(scrollY - press.scroll) > 8) closeLayer(); }, { passive: true });
  addEventListener("resize", () => { if (atButton()) closeLayer(); });
  function layer(el) {
    if (el.open) return;
    const back = document.activeElement;
    el.showModal ? el.showModal() : el.setAttribute("open", "");
    layers.push({ el, back });
    placeToast();
    history.pushState({ ...history.state, layer: layers.length }, "");
  }
  /* One step back closes one layer, and it takes a moment: a second tap meanwhile must not take a second step, off the page */
  let closing = 0;
  function closeLayer() {
    if (!layers.length || closing) return;
    closing = setTimeout(() => { closing = 0; }, 1000);
    history.back();
  }
  /* And a second tap a moment later must not press what was under the button */
  let spot = null;
  addEventListener("click", e => {
    if (!e.detail) return;                                 // the keyboard
    if (spot && performance.now() < spot.until && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) < 40) { e.preventDefault(); e.stopImmediatePropagation(); }
    else spot = layers.length ? { x: e.clientX, y: e.clientY, at: performance.now(), until: 0 } : null;
  }, true);
  function leaveLayers(then) {
    if (!layers.length) return then();
    if (closing) { afterLayers = () => leaveLayers(then); return; }
    afterLayers = then;
    history.go(-layers.length);
  }
  function shut(want) {
    clearTimeout(closing);
    closing = 0;
    const now = performance.now();
    if (spot && now - spot.at < 600) spot.until = now + 500;                 // closed by that tap, not by the Back button later on
    while (layers.length > want) {
      const { el, back } = layers.pop();
      placeToast();
      el.close ? el.close() : el.removeAttribute("open");
      if (back?.isConnected) back.focus({ preventScroll: true });
    }
  }
  /* The step of a player or sheet that is no longer open, after a reload or the browser's Forward button, is passed over.
     Otherwise the next Back would do nothing. */
  let passed = null;
  function passOver(steps) {
    return new Promise(done => {
      const end = passed = () => { clearTimeout(timer); passed = null; done(); };
      const timer = setTimeout(() => { if (passed === end) end(); }, 1000);
      history.go(-steps);
    });
  }
  addEventListener("popstate", e => {
    const want = e.state?.layer || 0;
    if (want > layers.length) return void passOver(want - layers.length);
    if (passed) return passed();
    if (layers.length) {
      shut(want);
      const then = afterLayers;
      afterLayers = null;
      if (then) then();
      return;
    }
    open(e.state || {});
  });
  // A page that did not load for lack of a connection opens by itself when it returns
  addEventListener("online", () => { if (page.querySelector("[data-act=again]")) open(); });
  addEventListener("hashchange", () => { if (!layers.length && !history.state) open(); });
  for (const el of [$("full"), $("sheet")]) {
    el.addEventListener("cancel", e => { e.preventDefault(); closeLayer(); });
    el.addEventListener("click", e => { if (e.target === el) closeLayer(); });
  }
  /* kind: "menu" or "panel" opens at the button on a wide screen; without it the middle of the screen */
  function sheet(title, html, kind = "") {
    const near = kind && kind !== "cinema" && WIDE.matches && press;
    $("sheet").className = near ? `menu ${kind}` : kind === "cinema" ? kind : "";
    $("sheet").removeAttribute("style");
    $("sheet").innerHTML = `<div class="sheet-in"><header><h2 id="sheetTitle" tabindex="-1">${esc(title)}</h2><button type="button" class="round" data-act="close" aria-label="סגירה">${icon("close")}</button></header>${html}</div>`;
    placeToast();
    layer($("sheet"));
    if (near) place();
    const first = near && press.keys && ($("sheet").querySelector("[aria-pressed=true], [aria-current]") || $("sheet").querySelector(".option"));
    (first || $("sheet").querySelector("h2")).focus({ preventScroll: true });
  }

  const toastBox = $("toast");
  let toastTimer = 0;
  /* An open dialog covers and disables everything outside it, so the messages move into the top one */
  function placeToast() {
    const home = layers[layers.length - 1]?.el || document.body;
    if (toastBox.parentNode === home) return false;
    home.append(toastBox);
    return true;
  }
  function toast(text, action = "") {                     // action: a ready button
    const say = () => {
      toastBox.innerHTML = `<span>${esc(text)}</span>${action}`;
      toastBox.classList.add("on");
      toastTimer = setTimeout(hideToast, action ? 9000 : 4500);
    };
    clearTimeout(toastTimer);
    if (placeToast()) toastTimer = setTimeout(say, 60); else say();   // screen readers miss text that arrives together with its box
  }
  const hideToast = () => { clearTimeout(toastTimer); toastBox.classList.remove("on"); };

  /* ================= playing ================= */
  /* A lesson plays inside its recording; a recording that goes on through the whole book keeps going. */
  function queueOf(slug, b, unit, set, at, course) {
    const shelf = V.shelfOf(BOOT, slug), all = [];
    let index = 0;
    const add = (u, s) => b.s[s][2].forEach((_, k) => { if (s === set && k === at && (u.id === unit.id || !all.found)) { index = all.length; all.found = u.id === unit.id || !all.found; } all.push(trackAt(slug, b, u, s, k)); });
    const c = b.c.find(x => x[0] === course && x[3].includes(set)) || b.c.find(x => x[3].includes(set));
    if (shelf.voices === "songs") b.u.forEach((_, i) => { const u = V.readUnit(b, i); add(u, u.sets[0]); });
    else if (c && shelf.voices !== "topics") {             // a lesson on several chapters stands in each of them, and plays once: in the chapter that was opened
      const units = c[4].map(n => V.readUnit(b, n)), list = V.courseLessons(b, c), n = new Map(list.map((x, i) => [x.l, i + 1]));
      if (c[0] === course) return [list.map((x, i) => trackAt(slug, b, units[x.k], x.set, x.at, { id: c[0], n: i + 1, of: list.length })), n.get(b.s[set][2][at]) - 1];
      const exact = c[3].findIndex((s, k) => s === set && units[k].id === unit.id), here = exact < 0 ? c[3].indexOf(set) : exact;
      const mine = new Set(b.s[set][2]), done = new Set();
      c[3].forEach((s, k) => b.s[s][2].forEach((l, i) => {
        if (k !== here && (mine.has(l) || done.has(l))) return;
        done.add(l);
        if (k === here && i === at) index = all.length;
        all.push(trackAt(slug, b, units[k], s, i, { id: c[0], n: n.get(l), of: list.length, opened: k === here }));
      }));
    }
    else if (shelf.voices === "topics") V.orderSets(b, unit.sets, tongue()).forEach(s => add(unit, s));
    else add(unit, set);
    return [all, index];
  }
  function playAt(slug, b, unit, set, at, course) {
    const id = b.l[b.s[set][2][at]][1][0][2];
    if (P.current()?.id === id && P.current().slug === slug) return playSame();
    P.play(...queueOf(slug, b, unit, set, at, course));
  }
  /* The lesson in the player was chosen again. One that ended starts over; only the player's own button goes on to the next. */
  const playSame = () => (P.state.status === "ended" ? P.play(P.state.queue, P.state.index, { at: 0 }) : P.toggle());
  /* Does the lesson in the player belong to this recording, which is shown as one closed row? */
  const inFold = d => { const now = P.current(); return !!now && now.slug === d.slug && !!loaded.get("books/" + d.slug)?.s[d.playSet]?.[2].includes(now.lesson); };
  /* Where the big button starts: the recording heard last, at the lesson where the visitor stopped. Otherwise the first one. */
  function placeIn(slug, b, unit) {
    const sets = V.wholeOnes(b, unit.sets.length ? V.orderSets(b, unit.sets, tongue()) : unit.wide);          // never a scrap while there is a whole lesson
    if (!sets.length) return {};
    const lists = sets.map(set => b.s[set][2].map((l, at) => ({ set, at, l })));
    const all = V.shelfOf(BOOT, slug).voices === "topics" ? [lists.flat()] : lists;
    const when = rows => Math.max(0, ...rows.flatMap(x => b.l[x.l][1].map(p => P.progressOf(p[2])?.w || 0)));
    const rows = all.reduce((best, x) => (when(x) > when(best) ? x : best)), i = nextLesson(b, rows.map(x => x.l));
    return { ...rows[i], many: rows.length > 1, begun: started(b, rows.map(x => x.l), i) };
  }
  const started = (b, lessons, i) => i > 0 || P.share({ parts: b.l[lessons[0]][1] }) % 1 > 0;
  /* What the big button says when it does not start at the beginning; "" when it does */
  function goOn(d) {
    const b = loaded.get("books/" + d.slug);
    if (!b) return {};
    if (d.playCourse) {
      const c = b.c.find(x => x[0] === d.playCourse), lessons = c && V.courseLessons(b, c).map(x => x.l);
      return lessons && started(b, lessons, nextLesson(b, lessons)) ? { text: V.isSeries(slug) ? "להמשיך את הסדרה" : "להמשיך את המחזור" } : {};
    }
    const unit = d.playUnit && V.unitOf(b, d.playUnit), shelf = V.shelfOf(BOOT, d.slug);
    if (!unit) return {};
    let place = heldIn(d.slug, b, unit), t = 0;
    if (place) {
      t = P.time();
      place = { ...place, many: b.s[place.set][2].length > 1, begun: t >= 5 && P.state.status !== "ended" };
    } else place = placeIn(d.slug, b, unit);
    if (!place.begun) return {};
    const parts = b.l[place.l][1], id = parts[0][2], minute = Math.floor((t || P.share({ parts }) * parts.reduce((n, p) => n + p[1], 0)) / 60);
    if (place.many) return { id, text: shelf.voices === "topics" ? "להמשיך" : `להמשיך מ${V.lessonName(shelf, b, unit, place.set, place.at)}` };
    return { id, text: minute ? `להמשיך מדקה ${minute}` : "להמשיך" };
  }
  /* The lesson in the player, when it is one of this chapter's: also when it was opened in another chapter that has the same recording.
     The big button, its sign and what it does all ask here, so a play sign never stops the sound. */
  function heldIn(slug, b, unit) {
    const now = P.current();
    if (now?.slug !== slug) return null;
    if (now.unit === unit.id) return { set: now.set, at: b.s[now.set][2].indexOf(now.lesson), l: now.lesson };
    if (P.state.status === "ended") return null;           // its next lesson is in the other chapter
    for (const set of unit.sets.length ? unit.sets : unit.wide) {
      const at = b.s[set][2].findIndex(l => b.l[l][1][0][2] === now.id);
      if (at >= 0) return { set, at, l: b.s[set][2][at] };
    }
    return null;
  }
  const inCourse = (slug, b, id) => { const now = P.current(); return now?.slug === slug && !!b?.c.find(c => c[0] === id)?.[3].some(s => b.s[s][2].includes(now.lesson)); };
  function playUnit(slug, b, unit) {
    if (heldIn(slug, b, unit)) return P.toggle();
    const { set, at } = placeIn(slug, b, unit);
    playAt(slug, b, unit, set, at);
  }
  function nextLesson(b, lessons) {
    let best = -1, when = 0;
    lessons.forEach((l, i) => { for (const p of b.l[l][1]) { const w = P.progressOf(p[2])?.w || 0; if (w > when) { when = w; best = i; } } });
    if (best < 0) return 0;
    const done = P.resumeAt({ parts: b.l[lessons[best]][1] }).done;
    return done ? (best + 1) % lessons.length : best;
  }
  function playCourse(slug, b, id) {
    const c = b.c.find(x => x[0] === id);
    if (inCourse(slug, b, id)) return P.toggle();
    const all = V.courseLessons(b, c), start = all[nextLesson(b, all.map(x => x.l))];
    playAt(slug, b, V.readUnit(b, c[4][start.k]), start.set, start.at, id);
  }
  async function playFound(id, f) {
    if (!f && await notHis(id)) {                          // it was saved or heard before it was taken off the site
      forget(id);
      return toast("ההקלטה הוסרה: התברר שהדובר בה אינו ר׳ יואל");
    }
    if (!f) return toast("השיעור לא נמצא");
    const t = trackAt(f.slug, f.book, f.unit, f.set, f.at);
    if (t.id !== id) rename(new Map([[id, t]]));
    playAt(f.slug, f.book, f.unit, f.set, f.at);
  }
  /* A play button whose book is still on its way: the sound must be allowed while the finger is still on the glass.
     Only the last choice plays. Whatever the visitor starts meanwhile, or closing the player, cancels the one that waits. */
  let choice = 0, busy = null;
  function choose() { busy?.classList.remove("busy"); busy = null; return ++choice; }
  async function start(button, ready, play) {
    P.unlock();
    const mine = choose();
    busy = button;
    button.classList.add("busy");
    try { const got = await ready(); if (mine === choice) play(got); } catch (error) {
      console.warn(error);
      if (mine === choice) toast("השיעור לא נטען. בדקו את החיבור לאינטרנט.");
    } finally { if (mine === choice) choose(); }
  }
  // Also the buttons of the lock screen. A lesson that followed by itself, or that only waits in the player, is not a choice.
  P.bus.addEventListener("track", () => { if (!P.current() || !P.auto && (P.state.status !== "paused" || P.isVideoOnly() && P.state.autoplay)) choose(); });

  P.copies = async (track, id) => (await load("more/" + track.slug))[id]?.[4] || [];
  P.artwork = track => (location.protocol === "file:" ? "" : new URL(`assets/covers/${track.slug}.png`, ROOT).href);

  /* Show what is playing on the page itself */
  function mark() {
    const now = P.current(), active = P.state.status === "playing" || P.state.status === "loading";
    const big = page.querySelector(".play-big"), further = big ? goOn(big.dataset) : {};
    document.documentElement.classList.toggle("is-playing", active);
    document.documentElement.classList.toggle("is-stuck", P.state.status === "error");
    for (const row of page.querySelectorAll("[data-track]")) {
      const on = !!now && row.dataset.track === now.id;
      row.classList.toggle("now", on);
      row.classList.toggle("here", !on && row.dataset.track === further.id);
      const main = row.querySelector(".row-main");
      if (on) main.setAttribute("aria-current", "true"); else main.removeAttribute("aria-current");
      const c = lessonParts(row.dataset.track), part = c ? P.share({ parts: c }) : 0;
      row.style.setProperty("--done", part);
      row.classList.toggle("begun", part > 0 && part < 1);
      row.classList.toggle("heard", part === 1);
    }
    for (const b of document.querySelectorAll("[data-play-unit], [data-play-course], [data-play-shelf], [data-play-id], .fold > .disc")) {
      const d = b.dataset;
      const has = loaded.get("books/" + d.slug), unit = has && d.playUnit && V.unitOf(has, d.playUnit);
      const on = !!now && active && (d.playSet ? inFold(d) : d.playUnit ? !!unit && !!heldIn(d.slug, has, unit) : d.playId ? now.id === d.playId : d.playShelf ? now.slug === d.playShelf : inCourse(d.slug, has, d.playCourse));
      b.classList.toggle("on", !!on);
      const use = [...b.querySelectorAll("use")].find(u => !u.closest(".cover")), label = b.querySelector("span");      // the play sign, not the picture on the cover
      if (use) use.setAttribute("href", on ? "#i-pause" : "#i-play");
      if (b.hasAttribute("aria-label")) { d.says ??= b.getAttribute("aria-label"); b.setAttribute("aria-label", on ? d.says.replace(/^[^:]+/, "השהיה") : d.says); }
      if (b !== big) continue;
      d.own ??= label.textContent;
      label.textContent = on ? "השהיה" : further.text || d.own;
    }
  }
  const partsCache = new Map();
  function lessonParts(id) {
    if (partsCache.has(id)) return partsCache.get(id);
    const b = loaded.get("books/" + route.slug), l = b?.l.find(x => x[1][0][2] === id);
    const parts = l ? l[1] : readCard(id)?.parts || null;
    if (parts) partsCache.set(id, parts);
    return parts;
  }

  /* ================= the player's screens ================= */
  const full = $("full"), mini = $("player");
  const all = q => document.querySelectorAll(q);
  function drawPlayer() {
    const t = P.current(), s = P.state;
    mini.hidden = !t;
    if (t) full.dataset.cover = t.cover;
    document.body.classList.toggle("has-player", !!t);
    if (!t) { dropFrame(); if (full.open) closeLayer(); return; }
    const playing = s.status === "playing", busy = s.status === "loading", shelf = V.shelfOf(BOOT, t.slug);
    const stuck = s.status === "error", label = playing || busy ? "השהיה" : stuck ? "לנסות שוב" : "השמעה";
    mini.classList.toggle("stuck", stuck);
    if (!stuck) back = lost = false;
    if (!stuck && toastBox.querySelector("[data-act=retry]")) hideToast();
    for (const b of document.querySelectorAll("[data-act=toggle]")) {
      b.classList.toggle("busy", busy);
      b.querySelector("use").setAttribute("href", playing || busy ? "#i-pause" : stuck ? "#i-retry" : "#i-play");
      b.setAttribute("aria-label", label);
    }
    for (const el of document.querySelectorAll("[data-now=title]")) el.textContent = t.name;
    for (const el of document.querySelectorAll("[data-now=sub]")) el.textContent = stuck ? trouble() : t.small;
    mini.querySelector(".mini-open").setAttribute("aria-label", `${showsPlace() ? "למקום של השיעור באתר" : "פתיחת הנגן"}: ${t.name}, ${stuck ? trouble() : t.small}`);
    if (mini.dataset.slug !== t.slug) {
      mini.dataset.slug = t.slug;
      for (const el of document.querySelectorAll("[data-now=cover]")) el.innerHTML = V.cover(shelf);
    }
    const from = $("fullFrom");
    from.textContent = t.from || shelf.name;
    $("fullTopic").innerHTML = V.line(facts([t.about === t.from ? "" : t.about, t.topic, t.line]).split(" · "));          // escapes the text; no dot is left hanging at the end of a line
    from.href = addressOf(`${t.slug}/${t.unit}`);
    from.dataset.go = `${t.slug}/${t.unit}`;
    const on = isSaved(t);
    for (const heart of all("[data-act=save]")) {
      heart.setAttribute("aria-pressed", on);
      heart.setAttribute("aria-label", on ? "הסרה מהשמורים" : "שמירת השיעור");
      heart.querySelector("use").setAttribute("href", on ? "#i-heart-full" : "#i-heart");
    }
    for (const b of all("[data-act=speed-menu]")) { b.querySelector("b").textContent = `${s.speed}×`; b.classList.toggle("on", s.speed !== 1); }
    for (const b of all("[data-act=sleep-menu]")) b.classList.toggle("on", !!(s.sleepEnd || s.sleepAt));
    for (const b of all("[data-act=clear-sound]")) { b.hidden = !P.canClear; b.classList.toggle("on", s.boost); b.setAttribute("aria-pressed", s.boost); }
    const v = P.audio.volume, mute = mini.querySelector("[data-act=mute]");
    mute.parentNode.hidden = !P.canVolume;
    mute.setAttribute("aria-pressed", !v);
    mute.setAttribute("aria-label", v ? "השתקה" : "ביטול ההשתקה");
    mute.querySelector("use").setAttribute("href", v ? "#i-volume" : "#i-mute");
    $("volume").value = v;
    $("volume").style.setProperty("--done", v);
    mini.classList.toggle("tube", P.isVideoOnly());
    $("fullPrev").disabled = false;
    for (const b of document.querySelectorAll("[data-act=next]")) b.disabled = !P.hasNext();
    const up = s.queue[s.index + 1], after = up ? null : unitAfter(t), box = $("fullNext");
    box.innerHTML = up ? `<small>הבא בתור</small><b>${esc(facts([up.name, up.n && `שיעור ${up.n} ${V.isSeries(up.slug) ? "בסדרה" : "במחזור"}`]))}</b>` : after ? `<small>להמשיך אל</small><b>${esc(after[1])}</b>` : "";
    box.hidden = !up && !after;
    if (after) { delete box.dataset.act; box.dataset.playUnit = after[0]; box.dataset.slug = t.slug; } else { box.dataset.act = "queue"; delete box.dataset.playUnit; }
    $("fullError").hidden = !stuck;
    if (stuck) {
      const offline = navigator.onLine === false, tube = P.isVideoOnly();
      $("fullErrorText").textContent = offline || !tube ? trouble() + "." : answers ? "השיעור לא נפתח ביוטיוב." : BLOCKED;
      $("fullErrorLink").hidden = offline || tube;         // under a YouTube lesson there is a link of its own
      $("fullErrorLink").href = P.fileUrl(t.parts[s.part][0]);
    }
    const watch = videoOf(t);
    for (const b of all("[data-act=watch]")) b.hidden = !watch || P.isVideoOnly();
    drawYouTube(t);
    drawTime();
    mark();
  }
  const videoOf = t => { const p = t.parts[P.state.part] || t.parts[0]; return p[3] || (/^[cpy]/.test(p[0]) ? p[0] : ""); };
  /* The connection came back too late to go on by itself: the player says so, and does not keep saying that there is none */
  let back = false, lost = false;
  for (const name of ["online", "offline"]) addEventListener(name, () => {
    if (P.state.status !== "error") return;
    if (name === "offline") lost = true;
    back = name === "online" && lost;
    drawPlayer();
  });
  const trouble = () => {
    if (navigator.onLine !== false) return back ? "החיבור חזר. לחצו כדי להמשיך" : "ההקלטה לא נטענה";
    lost = true;
    return "אין כרגע חיבור לאינטרנט";
  };
  /* The chapter or maamar after this one, once its book is here */
  function unitAfter(t) {
    const b = loaded.get("books/" + t.slug), order = b ? b.v.flatMap(v => v[1]) : [];
    const next = order.slice(order.findIndex(i => b.u[i][0] === t.unit) + 1).find(i => b.u[i][4].length);
    return next === undefined ? null : [b.u[next][0], (t.slug === "parsha" ? "פרשת " : "") + b.u[next][1]];
  }

  /* ---- a lesson on YouTube plays in YouTube's own frame. The two talk by messages, as in YouTube's official player code. ---- */
  const TUBE = "https://www.youtube-nocookie.com";
  const BLOCKED = "השיעור הזה נמצא רק ביוטיוב, ויוטיוב לא נפתח כאן. אולי הוא חסום בחיבור שלכם.";
  let frame = null, answers = false;
  const tell = message => frame?.contentWindow?.postMessage(JSON.stringify({ id: "fullVideo", channel: "widget", ...message }), TUBE);
  const order = (func, ...args) => tell({ event: "command", func, args });
  function dropFrame() {
    $("fullVideo").innerHTML = "";
    frame = null;
    answers = false;
  }
  function drawYouTube(t) {
    const id = P.isVideoOnly() ? t.parts[P.state.part][0].slice(1) : "";
    full.classList.toggle("tube", !!id);
    if (!id) { if (frame) dropFrame(); return; }
    if (!full.open || frame) return;
    const options = new URLSearchParams({ autoplay: P.state.autoplay ? 1 : 0, start: Math.floor(P.position()), playsinline: 1, rel: 0, enablejsapi: 1, ...(PATHS ? { origin: location.origin } : {}) });
    $("fullVideo").innerHTML = `<iframe src="${TUBE}/embed/${encodeURIComponent(id)}?${esc(options)}" title="${esc(t.title)}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
      <p class="hint">השיעור הזה מתנגן מיוטיוב. <a href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">לפתיחה ביוטיוב</a></p>`;
    const mine = frame = $("fullVideo").querySelector("iframe");
    let knocks = 0;
    const knock = () => {
      if (frame !== mine || answers) return;
      if (knocks++ < 16) { tell({ event: "listening" }); return setTimeout(knock, 500); }
      // Eight seconds without an answer: many of our visitors have a filtered connection
      const hint = $("fullVideo").querySelector(".hint");
      if (P.state.autoplay) { hint.remove(); P.giveUp(P.position()); } else hint.innerHTML = `<b role="alert">${BLOCKED}</b>`;      // told once: a lesson that was asked for says it with its way to try again
    };
    frame.addEventListener("load", knock, { once: true });
    if (P.state.autoplay) P.videoNews({ code: 3 });        // busy from the first tap, until the frame answers or gives up
  }
  addEventListener("message", e => {
    if (e.origin !== TUBE || !frame || e.source !== frame.contentWindow) return;
    let message;
    try { message = JSON.parse(e.data); } catch { return; }
    if (!answers) { answers = true; order("addEventListener", "onStateChange"); order("addEventListener", "onError"); order("setPlaybackRate", P.state.speed); }
    const info = message.info;
    if (message.event === "onError") P.giveUp(P.position());
    else if (message.event === "onStateChange") P.videoNews({ code: info });
    else if (info && typeof info === "object") P.videoNews({ code: info.playerState, t: info.currentTime, d: info.duration });
  });
  P.video = (act, at) => {
    if (act === "pause") return order("pauseVideo");
    if (answers && P.state.status !== "error") { if (act === "seek") return order("seekTo", at, true); order("playVideo"); return openFull(); }
    dropFrame();                                           // no answer from the frame: a new one, at the right place
    if (act === "play") { P.state.autoplay = true; if (P.state.status === "error") P.videoNews({ code: 3 }); openFull(); }
    drawPlayer();
  };
  // YouTube allows playing only while its picture is on the screen
  full.addEventListener("close", () => {
    if (!frame) return;
    if (["playing", "loading"].includes(P.state.status)) toast("השיעור הזה מיוטיוב, ומתנגן רק כשהנגן פתוח.");
    if (answers) order("pauseVideo"); else dropFrame();
  });

  let dragging = false, letGo = 0;
  const seekBars = all(".seek input"), times = (which, text) => { for (const el of all(`[data-time=${which}]`)) el.textContent = text; };
  function drawTime() {
    if (!P.current()) return;
    const t = P.time(), d = P.total(), part = d ? Math.min(1, t / d) : 0;
    mini.style.setProperty("--done", part);
    if (dragging) return;
    for (const bar of seekBars) {
      bar.max = Math.max(1, Math.round(d));
      bar.value = Math.round(t);
      bar.style.setProperty("--done", part);
      bar.setAttribute("aria-valuetext", `${clock(t)} מתוך ${clock(d)}`);
    }
    times("now", clock(t));
    times("left", d ? "-" + clock(Math.max(0, d - t)) : "");
    const s = P.state, left = s.sleepAt ? Math.max(1, Math.ceil((s.sleepAt - Date.now()) / 60000)) : 0;
    for (const b of all("[data-act=sleep-menu] b")) b.textContent = left ? `${left} דק׳` : s.sleepEnd ? "סוף השיעור" : "טיימר";
    const row = page.querySelector(".row.now");
    if (row) row.style.setProperty("--done", part);
  }
  for (const seekBar of seekBars) {
  seekBar.addEventListener("input", () => { clearTimeout(letGo); dragging = true; times("now", clock(seekBar.value)); seekBar.style.setProperty("--done", seekBar.value / seekBar.max); seekBar.setAttribute("aria-valuetext", clock(seekBar.value)); });
  seekBar.addEventListener("change", () => { dragging = false; P.seek(+seekBar.value); });
  // "change" does not come when the finger returned to where it began, or when the phone took the touch away
  for (const name of ["pointerup", "pointercancel", "touchend", "touchcancel", "blur"]) seekBar.addEventListener(name, () => {
    clearTimeout(letGo);
    letGo = setTimeout(() => { if (dragging) { dragging = false; drawTime(); } }, 200);
  });
  // The mouse on the line says which minute is there
  seekBar.addEventListener("pointermove", e => {
    const r = seekBar.getBoundingClientRect();
    if (e.pointerType === "mouse") seekBar.title = clock(Math.max(0, Math.min(1, (e.clientX - r.left - 10) / (r.width - 20))) * seekBar.max);
  });
  }
  $("volume").addEventListener("input", e => P.volume(+e.target.value));
  /* Where all the tools are in the bar (a wide screen), its name leads to the lesson's own place on the site. A picture or a fault needs the large player. */
  const showsPlace = () => mini.querySelector("[data-act=queue]").offsetWidth > 0 && !P.isVideoOnly() && P.state.status !== "error";
  async function toPlace() {
    const t = P.current(), path = `${t.slug}/${t.unit}`;
    if (route.slug !== t.slug || route.unit !== t.unit) { go(path); await shown; }
    const row = [...page.querySelectorAll(".now")].find(x => x.checkVisibility?.() ?? true);
    row?.scrollIntoView({ block: "center" });
    row?.querySelector(".row-main")?.focus({ preventScroll: true });
  }
  function openFull() { if (!P.current()) return; if (toastBox.querySelector("[data-act=retry]")) hideToast(); layer(full); drawPlayer(); $("fullTitle").focus({ preventScroll: true }); }

  P.bus.addEventListener("change", drawPlayer);
  P.bus.addEventListener("track", () => { dragging = false; if (toastBox.querySelector("[data-act=from-start]")) hideToast(); drawPlayer(); });
  P.bus.addEventListener("time", drawTime);
  P.bus.addEventListener("video", () => { dropFrame(); if (P.state.autoplay || full.open) openFull(); });
  P.bus.addEventListener("resumed", () => toast(`ממשיכים מ־${clock(P.time())}`, '<button type="button" data-act="from-start">מההתחלה</button>'));
  P.bus.addEventListener("finished", () => {              // the last lesson: offer the next chapter or maamar
    const t = P.current(), next = unitAfter(t);
    toast("השיעורים כאן הסתיימו.", next ? `<button type="button" data-play-unit="${next[0]}" data-slug="${t.slug}">הבא: ${esc(next[1])}</button>` : '<button type="button" data-go="library">עוד ספרים</button>');
  });
  P.bus.addEventListener("slept", () => toast("טיימר השינה עצר את ההשמעה"));
  P.bus.addEventListener("weak", () => toast("החיבור חלש. מנסים שוב."));
  P.bus.addEventListener("plain", () => toast("הקול הצלול לא זמין כרגע. ממשיכים בקול הרגיל."));
  P.bus.addEventListener("skipped", () => toast("ההקלטה לא נטענה. ממשיכים להקלטה הבאה."));
  P.bus.addEventListener("failed", () => { if (!full.open) toast(trouble() + ".", '<button type="button" data-act="retry">לנסות שוב</button>'); });
  P.bus.addEventListener("listened", () => {
    const t = P.current();
    reread();
    history40 = [t.id, ...history40.filter(x => x !== t.id)].slice(0, 40);
    P.save(KEYS.history, history40);
    putCards({ [t.id]: cardFrom(t) });
  });

  /* Swipe the full player down to close it */
  let touch = null;
  full.addEventListener("touchstart", e => { touch = e.target.closest("input, .scroll, iframe") || e.touches.length > 1 ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  full.addEventListener("touchend", e => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
    if (dy > 90 && Math.abs(dx) < dy / 2 && full.scrollTop < 5) closeLayer();
    touch = null;
  }, { passive: true });

  /* ================= sheets ================= */
  const option = (act, name, text, attrs = "") => `<li><button type="button" class="option" data-act="${act}"${attrs}>${icon(name)}<span>${text}</span></button></li>`;
  const outside = (url, name, text) => `<li><a class="option" href="${esc(url)}" target="_blank" rel="noopener">${icon(name)}<span>${text}</span></a></li>`;
  let chosen = null;
  async function lessonSheet(track) {
    chosen = track;
    const files = track.parts.length, b = loaded.get("books/" + track.slug), cycle = b && !V.isSeries(track.slug) && V.cycleAt(b, track.set);
    sheet(track.name, `<p class="hint">${V.line(facts([track.sub, track.line, length(track.d)]).split(" · "))}</p><ul class="options">
      ${option("keep", isSaved(track) ? "heart-full" : "heart", isSaved(track) ? "הסרה מהשמורים" : "שמירה")}
      ${option("share-track", "share", sharing())}
      ${cycle ? `<li>${V.link(`${track.slug}/series/${cycle[0]}`, "option", `${icon("queue")}<span>לכל המחזור</span>`)}</li>` : ""}
      ${track.parts.map((p, i) => outside(P.fileUrl(p[0]), "download", (p[0][0] === "y" ? "פתיחה ביוטיוב" : "הורדה") + (files > 1 ? `, חלק ${i + 1} מתוך ${files}` : ""))).join("")}
      ${option("details", "info", "פרטי ההקלטה והמקור")}
      ${option("report", "flag", "דיווח על טעות")}</ul>`, "menu");
  }
  async function detailsSheet(track) {
    const more = await load("more/" + track.slug).catch(() => null);
    const rows = track.parts.map(p => ({ part: p, info: more?.[p[2]] }));
    const html = rows.map(({ part, info }, i) => {
      if (!info) return "";
      const [title, original, source, from] = info;
      return `<section class="detail">${rows.length > 1 ? `<h3>חלק ${i + 1}</h3>` : ""}<dl><dt>השם במקור</dt><dd dir="auto">${esc(original || title)}</dd>${original ? `<dt>בעברית</dt><dd>${esc(title)}</dd>` : ""}
        <dt>מקור ההקלטה</dt><dd>${esc(SOURCES[source] || source)}</dd><dt>אורך</dt><dd>${esc(length(part[1]) || "לא ידוע")}</dd></dl>
        ${from ? `<a class="btn ghost" href="${esc(from)}" target="_blank" rel="noopener">${icon("out")}<span>לדף המקור</span></a>` : ""}</section>`;
    }).join("");
    $("sheet").querySelector("h2").textContent = "פרטי ההקלטה";
    $("sheet").querySelector(".sheet-in").insertAdjacentHTML("beforeend", "");
    replaceSheet(`<p class="hint">${esc(facts([track.title, track.sub, track.take]))}</p>${html || "<p>הפרטים לא נטענו. בדקו את החיבור לאינטרנט.</p>"}`);
  }
  function replaceSheet(html) {
    const box = $("sheet").querySelector(".sheet-in"), header = box.querySelector("header");
    box.replaceChildren(header);
    header.insertAdjacentHTML("afterend", html);
    if (atButton()) { $("sheet").classList.add("panel"); place(); }
    header.querySelector("h2").focus({ preventScroll: true });
  }
  const SOURCES = {
    heichal: "היכל מנחם", gdrive: "אוסף Google Drive", r2_archive: "ארכיון קול מנחם", podcast_chazara: "פודקאסט חזרות הרבי", podcast_tanya: "פודקאסט תניא בעברית", podcast_study: "פודקאסט Study Chassidus",
    podcast_fabrenguen: "פודקאסט התוועדויות", video_chasidut: "חסידות.נט", merkaz_anash: "מרכז אנ״ש", monsey: "היכל מנחם מאנסי", melukat: "Project Melukat", youtube: "יוטיוב", otzer: "אוצר החסידות",
  };

  function queueSheet() {
    const { queue, index } = P.state, from = Math.max(0, index - 3), rows = queue.slice(from, from + 100);
    sheet("התור", `<ol class="rows queue">${rows.map((t, i) => `<li class="row${from + i === index ? " now" : ""}"><button type="button" class="row-main" data-act="jump" data-at="${from + i}"${from + i === index ? ' aria-current="true"' : ""}>
      <span class="n"><i>${t.n || from + i + 1}</i><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span><span class="row-text"><b>${esc(t.name)}</b><small>${esc(t.topic || (t.n ? t.small : t.sub))}</small></span><span class="time">${esc(length(t.d))}</span></button></li>`).join("")}</ol>
      ${from + 100 < queue.length ? `<p class="hint">ועוד ${V.num(queue.length - from - 100)} שיעורים אחריהם.</p>` : ""}
      <label class="switch"><input type="checkbox" id="autoNext"${P.state.autoNext ? " checked" : ""}><span>להמשיך לשיעור הבא מעצמו</span></label>`, "panel");
    $("autoNext").addEventListener("change", e => P.autoNext(e.target.checked));
    $("sheet").querySelector(".now")?.scrollIntoView({ block: "nearest" });
  }
  const pick = (act, value, text, on) => `<li><button type="button" class="option pick" data-act="${act}" data-value="${value}" aria-pressed="${on}"><span>${text}</span>${on ? icon("check") : ""}</button></li>`;
  const speedSheet = () => sheet("מהירות", `<ul class="options">${P.SPEEDS.map(v => pick("speed", v, v === 1 ? "רגילה" : `<bdi dir="ltr">${v}×</bdi>`, P.state.speed === v)).join("")}</ul>`, "menu");
  function sleepSheet() {
    const s = P.state;
    if (s.sleepAt && Date.now() >= s.sleepAt) P.sleep(0);  // ran out while the sound was already off
    const left = s.sleepAt ? Math.ceil((s.sleepAt - Date.now()) / 60000) : 0;
    const text = left ? `ההשמעה תיעצר בעוד ${left === 1 ? "דקה" : `${left} דקות`}.` : s.sleepEnd ? "ההשמעה תיעצר בסוף השיעור." : "ההשמעה תיעצר מעצמה.";
    sheet("טיימר שינה", `<p class="hint">${text}</p><ul class="options">${[[0, s.sleepMinutes ? "ביטול הטיימר" : "כבוי"], [15, "בעוד 15 דקות"], [30, "בעוד חצי שעה"], [45, "בעוד 45 דקות"], [60, "בעוד שעה"], [-1, "בסוף השיעור"]]
      .map(([v, name]) => pick("sleep", v, name, v === s.sleepMinutes)).join("")}</ul>`, "menu");
  }

  const openVideo = () => $("sheet").querySelector("video");
  function watch() {
    const t = P.current(), part = P.state.part, address = videoOf(t);
    if (!address) return;
    P.pause();
    if (address[0] === "y") return window.open(P.fileUrl(address), "_blank", "noopener");
    const at = P.position();
    sheet(t.title, `<video class="video" controls autoplay playsinline src="${esc(P.playUrl(address, false))}"></video><p class="player-error" role="alert"></p>`, "cinema");
    const video = openVideo(), same = () => P.current() === t && P.state.part === part;
    let seen = false;
    video.defaultPlaybackRate = video.playbackRate = P.state.speed;
    video.addEventListener("loadedmetadata", () => { if (at && at < video.duration) video.currentTime = at; }, { once: true });
    video.addEventListener("timeupdate", () => { if (!video.paused && same()) { seen = true; P.watched(video.currentTime); } if (!video.paused && P.timeUp()) video.pause(); });
    video.addEventListener("error", () => { if (video.isConnected) $("sheet").querySelector(".player-error").textContent = "הווידאו לא נטען. אפשר לסגור ולהמשיך לשמוע."; });
    // The lesson goes on from where the video was closed
    $("sheet").addEventListener("close", () => { if (seen && same()) P.seek(P.time() - P.position() + video.currentTime); }, { once: true });
  }
  P.bus.addEventListener("change", () => { if (P.state.status === "playing") openVideo()?.pause(); });
  $("sheet").addEventListener("close", () => { if (!$("sheet").open) $("sheet").innerHTML = ""; });

  /* ================= sharing ================= */
  async function share(title, path, from = "") {            // from: "12:00" when the link opens in the middle of the lesson
    const base = location.protocol === "file:" || /github\.io$/.test(location.hostname) ? SITE + "/" : new URL("/", location.href).href;
    const data = { title: `${title} | ${NAME}`, text: title + (from && ` (מ־${from})`), url: base + path };
    if (navigator.share && TOUCH.matches) { try { await navigator.share(data); } catch { /* closed by the visitor */ } return; }
    try { await navigator.clipboard.writeText(data.url); toast(from ? `הקישור הועתק. ההשמעה תתחיל מ־${from}.` : "הקישור הועתק"); } catch {
      const show = () => { sheet("הקישור לשיעור", `<p><input class="field" readonly dir="ltr" value="${esc(data.url)}"></p>`); $("sheet").querySelector("input").select(); };
      if ($("sheet").open) $("sheet").addEventListener("close", show, { once: true }); else show();      // the sheet with the button is just closing
    }
  }
  /* A phone opens its own list of apps. On a computer that is a window of Windows in the middle of the screen, so there the link is copied. */
  const sharing = () => navigator.share && TOUCH.matches ? "שיתוף" : "העתקת הקישור";
  /* The link names the chapter too, so that whoever opens it sees the same name: a lesson may stand in several */
  const lessonPath = (t, id = t.id) => `s/${id}?in=${t.slug}/${t.unit}`;
  const shareTrack = t => share(V.fullTitle(t), lessonPath(t));
  /* From the player: after the first half minute the visitor says from where. The minute belongs to the file that plays now, so its own id is sent. */
  function shareNow() {
    const t = P.current(), at = Math.floor(P.position()), from = clock(P.time()), id = t.parts[P.state.part][2];
    if (P.time() <= 30) return shareTrack(t);
    chosen = t;
    sheet("שיתוף", `<p class="hint">מאיפה תתחיל ההשמעה למי שיפתח את הקישור?</p><ul class="options">
      ${option("share-track", "share", "מההתחלה")}${option("share-here", "share", `מהמקום שבו אתם עכשיו, ${from}`, ` data-path="${esc(lessonPath(t, id))}&amp;t=${at}" data-from="${from}"`)}</ul>`, "menu");
  }

  /* ================= home: continue listening, this week ================= */
  /* The last lesson if it is not finished, or else the one after it, or else the last one left in the middle */
  async function toResume() {
    const last = await cardOf(history40[0]);
    const f = last && P.share(last) === 1 && await findId(last.id, last.slug, last.unit);
    if (f) {
      const [queue, index] = queueOf(f.slug, f.book, f.unit, f.set, f.at), next = queue.slice(index + 1).find(t => P.share(t) < 1);
      if (next) return [next, "השיעור הבא"];
    }
    let short = null;                                      // a tap of a few seconds does not take the place of a lesson that was really heard
    for (const id of history40) {
      const c = await cardOf(id);
      if (!c || P.share(c) >= 1) continue;
      if (P.share(c) * c.d >= 30) return [c, "להמשיך לשמוע"];
      short ||= c;
    }
    return short && [short, "להמשיך לשמוע"];
  }
  async function resumeCard() {
    const box = $("homeResume");
    if (!box || !history40.length) return;
    const found = await toResume().catch(() => null);
    if (!found || !box.isConnected) return;
    const [c, title] = found, part = P.share(c), left = Math.max(0, c.d * (1 - part));
    box.innerHTML = `<section aria-labelledby="hResume"><h2 id="hResume">${title}</h2><button type="button" class="resume" data-play-id="${esc(c.id)}" data-slug="${esc(c.slug)}" data-unit="${esc(c.unit)}" style="--done:${part}">
      ${V.cover(V.shelfOf(BOOT, c.slug), "sm")}<span class="row-text"><b>${esc(c.title)}</b><small>${esc(facts([c.sub, part > 0 && part < 1 ? `נשארו ${length(left)}` : length(c.d)]))}</small></span><span class="disc">${icon("play")}</span></button></section>`;
    mark();
  }

  function hebrewDate(date) {
    const parts = new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long" }).formatToParts(date), get = type => parts.find(p => p.type === type)?.value;
    return { month: get("month"), day: Number(get("day")) };
  }
  /* This week's parsha and today's special day. only: just the ones of one shelf */
  function weekHtml(now = new Date(), only = "") {
    if (only && !["parsha", "moadim"].includes(only)) return "";
    const cards2 = [];
    try {
      const w = BOOT.weeks, first = Date.UTC(...w.first.split("-").map((n, i) => (i === 1 ? n - 1 : +n)));
      const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()), week = Math.ceil((today - first) / 6048e5);
      const israel = Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Jerusalem";
      const mark64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_".indexOf((israel ? w.israel : w.abroad)[week] || ".");
      if (mark64 >= 0) for (const name of w.names[mark64].split("־")) cards2.push(["parsha", w.units[name], "פרשת " + name, V.line(["פרשת השבוע", V.langs(w.langs[name])])]);
      const { month, day } = hebrewDate(now), names = month === "Adar II" ? "Adar" : month === "Adar I" ? "" : month, date = (BOOT.months.indexOf(names) + 1) * 100 + day;
      const hit = BOOT.days.find(([from, to]) => (from <= to ? date >= from && date <= to : date >= from || date <= to));
      if (hit && date > 100) for (const [id, title, why, spoken] of hit[2]) cards2.push(["moadim", id, title.replace(/ \(.*\)$/, ""), V.line([why, V.langs(spoken)])]);
      if (only) cards2.splice(0, cards2.length, ...cards2.filter(c => c[0] === only));
    } catch { return ""; }                                  // a browser without the Hebrew calendar shows no "this week"
    if (!cards2.length) return "";
    return `<section aria-labelledby="hWeek"><h2 id="hWeek">${only === "moadim" ? "בימים אלה" : "השבוע"}</h2><div class="wides">${cards2.map(([slug, id, title, small]) => `<div class="wide">${V.link(`${slug}/${id}`, "wide-main", `${V.cover(V.shelfOf(BOOT, slug), "sm")}<span class="row-text"><b>${esc(title)}</b><small>${small}</small></span>`)}
      <button type="button" class="disc" data-play-unit="${id}" data-slug="${slug}" aria-label="השמעה: ${esc(title)}">${icon("play")}</button></div>`).join("")}</div></section>`;
  }

  /* ================= my lessons, more, forms ================= */
  async function myPage() {
    await settle([...saved, ...history40]);
    const rows = (ids, own) => ids.map(id => readCard(id, own)).filter(Boolean).map(c => {
      const place = `data-slug="${esc(c.slug)}" data-unit="${esc(c.unit)}"`;
      const part = P.share(c);
      return `<li class="row" data-track="${esc(c.id)}"><button type="button" class="row-main" data-play-id="${esc(c.id)}" ${place}><span class="row-text"><b>${esc(c.title)}</b>
        <small>${esc(facts([c.sub, part === 1 ? "נשמע עד הסוף" : part ? `נשארו ${length(c.d * (1 - part))}` : length(c.d)]))}</small></span><span class="disc">${icon("play")}</span></button>
        <button type="button" class="dots" data-act="lesson-id" data-id="${esc(c.id)}" ${place} aria-label="אפשרויות: ${esc(c.title)}">${icon("dots")}</button></li>`;
    });
    const kept = rows(saved, true), heard = rows(history40);
    const lost = saved.length - kept.length;
    return V.head("שלי", "השיעורים ששמרתם ושמעתם. הרשימה נשמרת רק במכשיר הזה.")
      + `<section aria-labelledby="hSaved"><h2 id="hSaved">שמורים</h2>${kept.length ? `<ul class="rows">${kept.join("")}</ul>` : `<p class="empty">עדיין לא שמרתם שיעורים. בזמן האזנה לוחצים על הלב, והשיעור יופיע כאן.</p>`}${lost > 0 ? `<p class="hint">${V.count(lost, "שיעור שמור אחד לא נטען כרגע.", "שיעורים שמורים לא נטענו כרגע.")}</p>` : ""}</section>
      <section aria-labelledby="hHeard"><div class="h-line"><h2 id="hHeard">שמעתי לאחרונה</h2>${heard.length ? `<button type="button" class="link" data-act="clear">ניקוי הרשימה</button>` : ""}</div>${heard.length ? `<ul class="rows">${heard.join("")}</ul>` : `<p class="empty">כאן יופיעו השיעורים ששמעתם, ותוכלו להמשיך מאיפה שעצרתם.</p>`}</section>`;
  }

  const PLACES = [
    ["היכל מנחם", "https://chassidus.com/rebyoel/", "שיעורים באידיש, תניא, מאמרים ושיחות"],
    ["אוצר החסידות", "https://otzerhachassidus.com/%D7%9E%D7%92%D7%99%D7%93%D7%A9%D7%99%D7%A2%D7%95%D7%A8/%D7%94%D7%A8%D7%91-%D7%99%D7%95%D7%90%D7%9C-%D7%9B%D7%94%D7%9F/", "מאמרים, תניא, לקוטי שיחות ומועדים"],
    ["קול הלשון", "https://www.kolhalashon.com/he/regularSite/ravs/2476", "שיעורים שאינם באתר הזה"],
    ["Chabad.org", "https://www.chabad.org/search/keyword_cdo/kid/16930/jewish/Yoel-Kahn.htm", "הקלטות, מאמרים וכתבות"],
    ["אוסף Google Drive", "https://drive.google.com/drive/folders/0B7BtXyKG9O_rQmdKOUd2U0owYk0?resourcekey=0-EZQ3wdHgQEgeD14j3cKLUQ&usp=drive_link", "כל הקבצים של האוסף, להורדה"],
  ];
  function morePage() {
    const theme = P.read(KEYS.theme, "");
    return V.head("עוד", "") + `<section aria-labelledby="hLang"><h2 id="hLang">שפת השיעורים</h2><p class="hint">שיעורים בשפה שתבחרו יופיעו ראשונים.</p>${V.chips("lang", language, V.LANGS)}</section>
      <section aria-labelledby="hTheme"><h2 id="hTheme">צבעי האתר</h2>${V.chips("theme", theme || "", [["", "כמו במכשיר"], ["light", "בהיר"], ["dark", "כהה"]], "צבעי האתר")}</section>
      <section aria-labelledby="hTalk"><h2 id="hTalk">דברו איתנו</h2><ul class="options">
        <li>${V.link("feedback", "option", `${icon("note")}<span>משוב, שאלה או תיקון טעות</span>`)}</li><li>${V.link("send", "option", `${icon("mic")}<span>יש לי הקלטות שאינן באתר</span>`)}</li></ul></section>
      <section aria-labelledby="hPlaces"><h2 id="hPlaces">שיעורי ר׳ יואל באתרים אחרים</h2><ul class="options">${PLACES.map(([name, url, text]) => `<li><a class="option" href="${esc(url)}" target="_blank" rel="noopener">${icon("out")}<span><b>${esc(name)}</b><small>${esc(text)}</small></span></a></li>`).join("")}</ul></section>`;
  }

  function formPage(kind, query) {
    const about = query.get("about") || "", send = kind === "send";
    return V.head(send ? "יש לכם הקלטות של ר׳ יואל?" : "כתבו לנו", send ? "ספרו לנו מה יש ואיפה, ונוסיף אותן לאוצר." : "משוב, שאלה, או טעות שמצאתם באחד השיעורים.", ["more", "עוד"])
      + `<form class="form" data-form="${kind}" data-since="${Date.now()}" novalidate>
        ${about ? `<p class="about-lesson">${icon("info")}<span>לגבי: <b>${esc(about)}</b></span></p><input type="hidden" name="about" value="${esc(about)}">` : ""}${query.get("id") ? `<input type="hidden" name="id" value="${esc(query.get("id"))}">` : ""}
        <p><label for="fText">${send ? "מה יש בהקלטות?" : "ההודעה"}</label><textarea id="fText" name="text" rows="5" required maxlength="4000" aria-describedby="fTextError"></textarea><span class="field-error" id="fTextError"></span></p>
        ${send ? `<p><label for="fUrl">קישור להקלטות <small>(לא חובה)</small></label><input id="fUrl" name="url" type="url" inputmode="url" dir="ltr" maxlength="500" autocomplete="off"></p>` : ""}
        <p><label for="fName">השם שלכם <small>(לא חובה)</small></label><input id="fName" name="name" maxlength="100" autocomplete="name"></p>
        <p><label for="fMail">מייל לתשובה <small>(לא חובה)</small></label><input id="fMail" name="email" type="email" inputmode="email" dir="ltr" maxlength="200" autocomplete="email" aria-describedby="fMailError"><span class="field-error" id="fMailError"></span></p>
        <p class="trap" aria-hidden="true"><label>אין למלא<input name="website" tabindex="-1" autocomplete="off"></label></p>
        <p><button type="submit" class="btn">שליחה</button></p><p class="form-status" role="status"></p></form>`;
  }
  page.addEventListener("submit", async e => {
    const form = e.target.closest("[data-form]");
    if (!form) return;
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form)), state = form.querySelector(".form-status"), button = form.querySelector("[type=submit]");
    const error = (id, text) => { $(id + "Error").textContent = text; $(id).setAttribute("aria-invalid", !!text); if (text) $(id).focus(); return !!text; };
    if (error("fText", data.text.trim().length < 3 ? "כתבו כמה מילים כדי שנדע במה מדובר." : "")) return;
    if (error("fMail", data.email && !$("fMail").checkValidity() ? "הכתובת לא נראית שלמה, למשל name@example.com" : "")) return;
    button.disabled = true;
    state.textContent = "שולח…";
    const kind = form.dataset.form, fallback = kind === "send" ? CONFIG.googleFormArchiveUrl : CONFIG.googleFormFeedbackUrl;
    try {
      const answer = await fetch(new URL("/api/feedback", location.protocol === "file:" ? SITE : location.href), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, seconds: Math.round((Date.now() - form.dataset.since) / 1000), ...data }) });
      if (!answer.ok) throw new Error(answer.status);
      form.outerHTML = `<div class="sent" role="status" tabindex="-1">${icon("check")}<h2>ההודעה נשלחה. תודה!</h2><p>${data.email ? "נקרא ונחזור אליכם אם צריך." : "אנחנו קוראים כל הודעה."}</p><p>${V.link("", "btn", "חזרה לדף הבית")}</p></div>`;
      page.querySelector(".sent").focus();
    } catch {
      button.disabled = false;
      state.innerHTML = `ההודעה לא נשלחה, והיא עדיין כתובה כאן. נסו שוב${fallback ? `, או <a href="${esc(fallback)}" target="_blank" rel="noopener">שלחו בטופס של Google</a>` : ""}.`;
    }
  });

  function theme(value) {
    if (value) P.save(KEYS.theme, value); else try { localStorage.removeItem(KEYS.theme); } catch { /* no storage: nothing was kept */ }
    window.otzarTheme();
  }

  /* ================= clicks ================= */
  const trackOf = d => {
    const b = loaded.get("books/" + d.slug), place = [d.slug, b, V.unitOf(b, d.unit), +d.set, +d.at];
    if (!d.course) return trackAt(...place);
    const [all, i] = queueOf(...place, d.course);          // on the page of a series: with its number there
    return all[i];
  };
  let cleared = [], loud = 1;                              // loud: how it was before it was silenced
  const ACTS = {
    close: closeLayer, again: () => open(), full: () => showsPlace() ? toPlace() : openFull(), mute: () => { const v = P.audio.volume; if (v) loud = v; P.volume(v ? 0 : loud); }, toggle: () => { P.unlock(); if (!["playing", "loading"].includes(P.state.status)) choose(); P.toggle(); }, next: () => P.next(), previous: () => P.previous(), back15: () => P.skip(-15), forward30: () => P.skip(30),
    stop: () => leaveLayers(() => {                        // the button disappears with the player: the keyboard goes back to the lesson
      const id = P.current()?.id, row = [...page.querySelectorAll("[data-track]")].find(x => x.dataset.track === id);
      P.stop();
      const seen = row?.querySelector(".row-main");        // a row inside a closed recording cannot take the focus
      (seen?.checkVisibility?.() ? seen : page.querySelector("h1"))?.focus({ preventScroll: true });
    }), queue: queueSheet, "speed-menu": speedSheet, "sleep-menu": sleepSheet, watch,
    clear: () => {
      reread();
      cleared = history40;
      history40 = [];
      P.save(KEYS.history, history40);
      render({ y: scrollY });
      toast("הרשימה נוקתה. המקום שבו עצרתם נשמר.", '<button type="button" data-act="undo-clear">ביטול</button>');
    },
    "undo-clear": () => { history40 = [...new Set([...list(KEYS.history), ...cleared])].slice(0, 40); P.save(KEYS.history, history40); if (route.name === "my") render({ y: scrollY }); },
    speed: d => { P.speed(+d.value); order("setPlaybackRate", +d.value); closeLayer(); }, jump: d => { closeLayer(); if (+d.at !== P.state.index) P.play(P.state.queue, +d.at); else playSame(); },
    sleep: d => { P.sleep(+d.value); closeLayer(); toast(+d.value === 0 ? "הטיימר כבוי" : +d.value === -1 ? "ההשמעה תיעצר בסוף השיעור" : `ההשמעה תיעצר בעוד ${d.value} דקות`); },
    "from-start": () => P.seek(0),
    retry: () => { choose(); P.toggle(); }, "clear-sound": () => { P.boost(!P.state.boost); toast(P.state.boost ? "קול צלול פועל: הדיבור מודגש ומוגבר" : "קול צלול כבוי"); },
    save: () => keep(P.current()), keep: () => { const t = chosen; closeLayer(); keep(t); },
    lesson: d => lessonSheet(trackOf(d)), "lesson-now": () => lessonSheet(P.current()), "lesson-id": async d => { const t = await trackById(d.id, d.slug, d.unit); if (t) lessonSheet(t); },
    details: () => detailsSheet(chosen), report: () => go(`feedback?${new URLSearchParams({ about: facts([chosen.title, chosen.sub]), id: chosen.id })}`),
    "share-track": () => { const t = chosen; closeLayer(); shareTrack(t); }, "share-now": shareNow, "share-here": d => { const t = chosen; closeLayer(); share(V.fullTitle(t), d.path, d.from); },
    "share-unit": d => share(V.meta(BOOT, d.slug, loaded.get("books/" + d.slug), d.unit).title, `${d.slug}/${d.unit}`),
    gaps: () => { const on = route.query.get("all") !== "1", y = scrollY; history.replaceState(history.state, "", addressOf(route.slug + (on ? "?all=1" : ""))); route.query = new URLSearchParams(on ? "all=1" : ""); render({ y, focus: "[data-act=gaps]" }); },
    lang: d => { language = d.value; P.save(KEYS.lang, language); if (route.unit && route.query.has("lang")) { route.query = new URLSearchParams(); history.replaceState(history.state, "", addressOf(`${route.slug}/${route.unit}`)); } render({ y: scrollY, focus: route.name === "" ? "[data-act=ask-lang]" : `[data-act=lang][data-value="${language}"]` }); toast(language ? `שיעורים ב${V.LANG[language]} יופיעו ראשונים, היכן שיש` : "כל השפות יחד"); },
    "ask-lang": () => render({ y: scrollY, focus: `[data-act=lang][data-value="${language}"]`, ask: true }),
    theme: d => { theme(d.value); render({ y: scrollY, focus: `[data-act=theme][data-value="${d.value}"]` }); },
  };
  const tapped = window.otzarTap?.();
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-go], [data-act], [data-play-set], [data-play-unit], [data-play-course], [data-play-shelf], [data-play-id]");
    if (!el) return;
    const d = el.dataset;
    if ("go" in d) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      return "back" in d ? history.back() : go(d.go);
    }
    if (el.closest("#toast")) hideToast();
    // After a press with the mouse the space bar plays and pauses, and does not press the same button again
    if (e.detail && !TOUCH.matches && el.closest("#player, #full") && ["next", "previous", "back15", "forward30", "save", "mute", "clear-sound"].includes(d.act)) el.blur();
    if (d.act) { if (!layers.length || !el.closest("#sheet")) { const r = el.getBoundingClientRect(); pressed(mini.contains(el) ? { left: r.left, right: r.right, top: mini.getBoundingClientRect().top, bottom: r.bottom } : r, !e.detail); } return ACTS[d.act]?.(d, el); }
    if (d.playId && P.current()?.id === d.playId) { P.unlock(); choose(); return playSame(); }
    if (d.playId) return start(el, () => findId(d.playId, d.slug, d.unit), f => playFound(d.playId, f));
    const slug = d.slug || d.playShelf, ready = loaded.get("books/" + slug);
    const play = b => {
      if (d.playSet && el.matches(".disc") && inFold(d) && (P.state.status !== "ended" || P.hasNext())) P.toggle();
      else if (d.playSet) playAt(slug, b, V.unitOf(b, d.unit), +d.playSet, +d.at, d.course);
      else if (d.playUnit) playUnit(slug, b, V.unitOf(b, d.playUnit));
      else if (d.playCourse) playCourse(slug, b, d.playCourse);
      else if (P.current()?.slug === slug) P.toggle();
      else playAt(slug, b, V.readUnit(b, 0), b.u[0][4][0], 0);
    };
    if (ready) { P.unlock(); choose(); play(ready); } else start(el, () => book(slug), play);
  });

  /* The right button of the mouse opens the menu of the lesson where it was pressed. With Shift, on marked text and on links: the browser's own menu. */
  document.addEventListener("contextmenu", e => {
    if (atButton() && !e.target.closest(".sheet-in")) {
      const at = { bubbles: true, cancelable: true, button: 2, clientX: e.clientX, clientY: e.clientY };
      e.preventDefault();
      return leaveLayers(() => document.elementFromPoint(at.clientX, at.clientY)?.dispatchEvent(new MouseEvent("contextmenu", at)));
    }
    if (!WIDE.matches || layers.length || e.shiftKey || String(getSelection()) || e.target.closest("a, input")) return;
    const bar = e.target.closest("#player"), dots = bar ? bar.querySelector("[data-act=lesson-now]") : e.target.closest("[data-track]")?.querySelector(".dots");
    if (!dots) return;
    e.preventDefault();
    pressed(e.button === 2 ? new DOMRect(e.clientX, e.clientY, 0, 0) : dots.getBoundingClientRect(), e.button !== 2);
    ACTS[dots.dataset.act](dots.dataset, dots);
  });
  /* A button without words says what it does when the mouse rests on it */
  const KEYBOARD = { toggle: "רווח", back15: "חץ שמאלה", forward30: "חץ ימינה" };
  document.addEventListener("pointerover", e => {
    const b = e.pointerType === "mouse" && e.target.closest("button[aria-label]"), key = b && KEYBOARD[b.dataset.act];
    if (b && !b.innerText.trim()) b.title = b.getAttribute("aria-label") + (key ? ` (${key})` : "");
  });
  $("sheet").addEventListener("keydown", e => {            // the arrows walk through the menu
    const rows = [...$("sheet").querySelectorAll(".option, .queue .row-main")], at = rows.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined || !rows.length || e.target.closest("input, video")) return;
    e.preventDefault();
    rows[(to + rows.length) % rows.length].focus();
  });
  document.addEventListener("keydown", e => {
    const slider = e.target.closest(".seek input") && [" ", "ArrowRight", "ArrowLeft"].includes(e.key);      // on the time line the keys do the same as beside it
    if (e.ctrlKey || e.metaKey || e.altKey || (!slider && e.target.closest("input, textarea, select, [contenteditable]"))) return;
    if (slider && e.key !== " ") e.preventDefault();
    if (e.key === "/") { e.preventDefault(); return go("search"); }
    if (!P.current()) return;
    const video = openVideo(), by = { ArrowRight: 30, ArrowLeft: -15 }[e.key];
    if (video) {                                           // the keys belong to the open video
      if (e.key === " " && !e.target.closest("button, a")) { e.preventDefault(); video.paused ? video.play().catch(() => {}) : video.pause(); }
      else if (by) { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime + by); }
      return;
    }
    if (e.key === " " && !e.target.closest("button, a, summary")) { e.preventDefault(); ACTS.toggle(); }
    else if (by && !e.target.closest("dialog#sheet")) P.skip(by);
  });
  // An open year stays open when the visitor comes back to the list
  page.addEventListener("toggle", e => {
    const vol = e.target.dataset?.vol;
    if (vol === undefined || !e.target.open || route.name !== "shelf") return;
    for (const other of page.querySelectorAll("details.vol[open]")) if (other !== e.target) other.open = false;
    history.replaceState(history.state, "", addressOf(`${route.slug}?open=${vol}`));
    route.query = new URLSearchParams(`open=${vol}`);
  }, true);

  window.OtzarApp = { load, data: key => loaded.get(key), acts: ACTS, book, go, open, mark, toast, sheet, closeLayer, addressOf, chips: V.chips, BOOT, V, P, get language() { return language; }, hebrewDate, weekHtml, queue: queueOf };

  /* ================= start ================= */
  (async () => {
    history.scrollRestoration = "manual";
    if (history.state?.layer) await passOver(history.state.layer);      // reloaded with the player or a sheet open
    if (!history.state) history.replaceState({ n: 0 }, "");
    try { const to = await oldAddress(); if (to !== null) history.replaceState(history.state, "", addressOf(to)); } catch (error) { console.warn(error); }
    const [, , slug, unit] = noted() || [];
    if (slug && readAddress().path === `${slug}/${unit}`) await reopen().catch(() => {});      // its own page: drawn with the lesson's row open
    await open(history.state?.y ? history.state : undefined);
    document.documentElement.classList.add("ready");
    if ("serviceWorker" in navigator && PATHS) watchVersions();
    await reopen().catch(() => {});
    // The page was already on the screen and a play button was pressed, but this file was still on its way
    if (tapped && !P.wanted?.()) [...page.querySelectorAll(tapped.q)].find(b => Object.entries(tapped.d).every(([k, v]) => b.dataset[k] === v))?.click();
  })();
})();
