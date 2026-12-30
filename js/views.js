/* Page templates: plain functions from data to HTML, with no access to the browser.
   Used by js/app.js on the visitor's phone and by api/page.js on the server, so a shared link
   and a search engine get the same page. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OtzarViews = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LANG = { yi: "אידיש", he: "עברית", en: "אנגלית" };
  const LANGS = [["", "הכול"], ["yi", "אידיש"], ["he", "עברית"]];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (name, cls = "") => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const num = n => Number(n).toLocaleString("he-IL");

  /* 5400 -> "שעה ו־30 דק׳" */
  function length(seconds) {
    const m = Math.round(seconds / 60);
    if (!seconds) return "";
    if (m < 1) return "פחות מדקה";
    if (m < 60) return m === 1 ? "דקה" : `${m} דק׳`;
    const h = Math.floor(m / 60), r = m % 60;
    const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${num(h)} שעות`;
    return r && h < 20 ? hours + (r === 1 ? " ודקה" : ` ו־${r} דק׳`) : hours;
  }
  function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0)), h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
    return (h ? h + ":" : "") + mm + ":" + String(s % 60).padStart(2, "0");
  }
  const count = (n, one, many) => (n === 1 ? one : `${num(n)} ${many}`);

  /* ---- reading the data files ---- */
  function shelfOf(boot, slug) {
    const i = boot.shelves.findIndex(s => s[0] === slug);
    if (i < 0) return null;
    const [, name, part, about, cover, rebbe, units, lessons, hours, voices] = boot.shelves[i];
    return { slug, i, name, part, about, cover, rebbe: rebbe < 0 ? null : boot.rebbes[rebbe], units, lessons, hours, voices };
  }
  const unitOf = (book, id) => { const i = book.u.findIndex(u => u[0] === id); return i < 0 ? null : readUnit(book, i); };
  function readUnit(book, i) {
    const [id, title, note, number, sets, wide, extra, position, vol] = book.u[i];
    return { i, id, title, note, number, sets, wide, extra, position, vol, volume: book.v[vol][0] };
  }
  const seconds = (book, set) => book.s[set][2].reduce((n, l) => n + book.l[l][1].reduce((k, p) => k + p[1], 0), 0);

  /* The name of one recording among the recordings of its folder */
  function setName(book, unit, set) {
    const own = book.s[set][0];
    if (own) return own;
    const at = unit.sets.indexOf(set);
    return at < 0 ? "הקלטה" : `הקלטה ${at + 1}`;
  }

  /* "מלוקט, חלק ב׳": a volume that already carries the name of its book is not written after it again */
  const place = (shelf, unit) => (!unit.volume || unit.volume === unit.title ? [shelf.name]
    : shelf.slug === "melukat" ? [unit.volume.replace(shelf.name, `${shelf.name}, חלק`)]
    : unit.volume.includes(shelf.name) ? [unit.volume] : [shelf.name, unit.volume]);

  const partWord = { lessons: "שיעור", parts: "חלק", topics: "שיעור", songs: "ניגון" };
  /* Name of a lesson inside its folder: "שיעור 2" , or what it is about */
  function lessonName(shelf, book, unit, set, at) {
    const [, , lessons, topic] = book.s[set];
    const own = book.l[lessons[at]][0];
    if (shelf.voices === "songs") return own || unit.title;
    if (shelf.voices === "topics" && (own || lessons.length === 1)) return own || topic || unit.title;
    if (lessons.length === 1) return own || unit.title;
    return `${partWord[shelf.voices] || "שיעור"} ${at + 1}`;
  }
  function lessonTopic(shelf, book, unit, set, at) {
    const own = book.l[book.s[set][2][at]][0];
    return own && own !== lessonName(shelf, book, unit, set, at) ? own : "";
  }

  /* One entry of the play queue */
  function track(shelf, book, unit, set, at) {
    const [, , lessons, topic] = book.s[set];
    const [own, parts] = book.l[lessons[at]];
    const name = lessonName(shelf, book, unit, set, at);
    const title = name === unit.title || shelf.voices === "songs" || (shelf.voices === "topics" && own) ? name : `${unit.title} · ${name}`;
    const where = [...place(shelf, unit), shelf.voices === "topics" && own ? unit.title : ""];
    return {
      id: parts[0][2], slug: shelf.slug, unit: unit.id, set, lesson: lessons[at], title, topic: name === own ? "" : own || topic,
      sub: [...new Set(where.filter(Boolean))].join(" · "), take: unit.sets.length > 1 || book.s[set][0] ? setName(book, unit, set) : "",
      cover: shelf.cover, coverName: shelf.name, coverPart: shelf.part, parts, d: parts.reduce((n, p) => n + p[1], 0),
    };
  }

  /* A shared lesson stands alone, so its name starts with the book: "תניא, פרק י״ב · שיעור 1" */
  const fullTitle = t => (t.title.includes(t.coverName) ? t.title : `${t.coverName}, ${t.title}`);

  /* ---- small pieces ---- */
  /* A small cover has room for one sign only: a letter for a book, a picture for a collection. Colour and sign together are unique. */
  const MARK = { tanya: "ת", "shaar-hayichud": "ש", "igeres-hateshuvah": "א", "igeres-hakodesh": "ק", "torah-or": "ת", "likutei-torah": "ל", "derech-mitzvosecha": "ד", "samech-vov": "ס״ו", "ayin-beis": "ע״ב",
    rashab: "מ", rayatz: "מ", melukat: "מ", "likutei-sichos": "ל", inyana: "ע", maamarim: "נ", "sefer-hasichos": "ש",
    hadranim: "#ring", reshimos: "#pen", parsha: "#scroll", moadim: "#candles", topics: "#lamp", bemishnas: "#book", chazaros: "#speech", farbrengens: "#cup", nigunim: "#song" };
  function cover(shelf, cls = "") {
    const long = shelf.name.length > 14 ? " long" : shelf.name.length > 8 ? " mid" : "", mark = MARK[shelf.slug] || shelf.name[0], picture = mark[0] === "#";
    return `<span class="cover c-${shelf.cover} ${cls}${long}" aria-hidden="true"><span><em class="${picture ? "picture" : mark.length > 1 ? "letter two" : "letter"}">${picture ? icon(mark.slice(1)) : mark}</em><b>${esc(shelf.name)}</b>${shelf.part ? `<i>${esc(shelf.part)}</i>` : ""}</span></span>`;
  }
  const chips = (act, value, options, label = "שפת השיעורים") => `<div class="chips" role="group" aria-label="${label}">${options.map(([v, text]) => `<button type="button" class="chip" data-act="${act}" data-value="${v}" aria-pressed="${v === value}">${text}</button>`).join("")}</div>`;
  /* Inside a row that plays when touched: the play sign, always at the row's end */
  const sign = `<span class="disc">${icon("play", "go")}${icon("pause", "stop")}</span>`;
  const link = (route, cls, inner, attrs = "") => `<a class="${cls}" href="${esc(href(route))}" data-go="${esc(route)}"${attrs}>${inner}</a>`;
  let href = route => "/" + route;
  const setHref = fn => { href = fn; };
  const langs = list => list.split(",").filter(Boolean).map(l => LANG[l]).join(" ו");
  const facts = list => list.filter(Boolean).join(" · ");

  function head(title, sub, back) {
    return `<header class="page-head">${back ? link(back[0], "back", `${icon("back")}<span>${esc(back[1])}</span>`) : ""}
      <h1 tabindex="-1">${esc(title)}</h1>${sub ? `<p class="lead">${esc(sub)}</p>` : ""}</header>`;
  }

  /* ---- home ---- */
  function home(boot, ctx = {}) {
    const tiles = ["tanya", "likutei-sichos", "melukat", "parsha", "topics", "nigunim"].map(s => shelfOf(boot, s)).filter(Boolean);
    const books = ["tanya", "melukat", "samech-vov", "likutei-sichos", "ayin-beis", "derech-mitzvosecha", "inyana", "likutei-torah", "torah-or"].map(s => shelfOf(boot, s)).filter(Boolean);
    const lang = ctx.lang || "";
    const start = [...boot.start].sort((a, b) => fits(b[6], lang) - fits(a[6], lang));
    return `<div class="home">
      <header class="hero"><h1 tabindex="-1">שיעורי החסידות של ר׳ יואל כהן</h1>
        <p class="lead">ר׳ יואל כהן ע״ה, ראש החוזרים של הרבי מליובאוויטש, מסביר חסידות בשפה ברורה.</p>
        <p class="meta">${num(boot.recordings)} הקלטות להאזנה חופשית. בוחרים, לוחצים ושומעים.</p>
        ${link("search", "search-pill", `${icon("search")}<span>חיפוש פרק, מאמר, פרשה או נושא</span>`)}
        ${ctx.askLang === false ? "" : `<div class="ask-lang"><span>באיזו שפה נוח לכם?</span>${chips("lang", lang, LANGS)}</div>`}
      </header>
      <div id="homeResume">${ctx.resume || ""}</div>
      <nav class="tiles" aria-label="קיצורי דרך">${tiles.map(s => link(s.slug, "tile", `${cover(s, "sm")}<span>${esc(s.name)}</span>`)).join("")}</nav>
      <div id="homeWeek">${ctx.week || ""}</div>
      <section aria-labelledby="hStart"><h2 id="hStart">להתחיל מכאן</h2>
        <p class="hint">שיעורים בודדים על נושא אחד. לוחצים ושומעים.</p>
        <ul class="rows">${start.map(([slug, unit, id, title, note, min, l]) => `<li class="row"><button type="button" class="row-main" data-play-id="${esc(id)}" data-slug="${esc(slug)}" data-unit="${esc(unit)}">
          <span class="row-text"><b>${esc(title)}</b><small>${esc(facts([note, langs(l), length(min * 60)]))}</small></span><span class="disc">${icon("play")}</span></button></li>`).join("")}</ul></section>
      <section aria-labelledby="hBooks"><div class="h-line"><h2 id="hBooks">ספרים</h2>${link("library", "more-link", "כל הספרייה")}</div>
        <div class="shelf">${books.map(bookCard).join("")}</div></section>
      <section aria-labelledby="hMore"><h2 id="hMore">ר׳ יואל מתוועד</h2>
        <div class="wides">${["farbrengens", "chazaros"].map(s => shelfOf(boot, s)).filter(Boolean).map(s => link(s.slug, "wide", `${cover(s, "sm")}<span class="row-text"><b>${esc(s.name)}</b><small>${esc(s.about)}</small></span>`)).join("")}</div></section>
    </div>`;
  }
  const bookCard = s => link(s.slug, "card", `${cover(s)}<b>${esc(s.name)}</b><small>${esc(s.about)}</small>`);
  const fits = (list, lang) => (!lang ? 0 : list.split(",").includes(lang) ? 1 : 0);

  /* ---- library ---- */
  function library(boot) {
    return head("ספרייה", "כל השיעורים, לפי ספר ונושא") + boot.groups.map(([title, slugs], g) => `<section aria-labelledby="g${g}"><h2 id="g${g}">${esc(title)}</h2>
      <div class="grid">${slugs.map(s => shelfOf(boot, s)).filter(Boolean).map(bookCard).join("")}</div></section>`).join("");
  }

  /* ---- one book or collection ---- */
  function shelfPage(boot, slug, book, opts = {}) {
    const shelf = shelfOf(boot, slug);
    if (shelf.voices === "songs") return songs(boot, shelf, book);
    if (book.u.length === 1) return unitPage(boot, slug, book, book.u[0][0], opts);
    const tabs = book.c.length && shelf.voices === "lessons" ? `<div class="tabs2" role="group" aria-label="תצוגה">
        ${link(slug, "tab2" + (opts.courses ? "" : " on"), "לפי הספר", opts.courses ? "" : ' aria-current="true"')}
        ${link(slug + "/series", "tab2" + (opts.courses ? " on" : ""), "סדרות שלמות", opts.courses ? ' aria-current="true"' : "")}</div>` : "";
    return `<header class="shelf-head">${link("library", "back", `${icon("back")}<span>ספרייה</span>`)}
        <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(shelf.name)}</h1>${shelf.part ? `<p class="meta">${esc(shelf.part)}</p>` : ""}
        <p class="meta">${esc(facts([size(shelf), length(shelf.hours * 3600)]))}</p></div></div>
        <p class="lead">${esc(book.a || shelf.about)}</p></header>
      ${opts.week || ""}${tabs}${opts.courses ? courses(shelf, book) : contents(shelf, book, opts)}`;
  }

  /* What the rows of a volume are called */
  const MAAMAR = ["מאמר אחד", "מאמרים"], EVENING = ["התוועדות אחת", "התוועדויות"], SICHA = ["שיחה אחת", "שיחות"];
  const NOUNS = { melukat: MAAMAR, maamarim: MAAMAR, rashab: MAAMAR, rayatz: MAAMAR, "torah-or": MAAMAR, "likutei-torah": MAAMAR, "samech-vov": MAAMAR, "ayin-beis": MAAMAR,
    "derech-mitzvosecha": ["מצווה אחת", "מצוות"], "likutei-sichos": SICHA, "sefer-hasichos": SICHA, parsha: ["פרשה אחת", "פרשיות"], inyana: ["סעיף אחד", "סעיפים"], hadranim: ["הדרן אחד", "הדרנים"], chazaros: EVENING, farbrengens: EVENING };
  const PIECES = { parts: ["הקלטה אחת", "חלקים"], songs: ["ניגון אחד", "ניגונים"] };
  const pieces = (shelf, n) => count(n, ...(PIECES[shelf.voices] || ["שיעור אחד", "שיעורים"]));
  const size = shelf => (shelf.voices === "parts" ? count(shelf.units, ...EVENING) : pieces(shelf, shelf.lessons));
  const ORDER = { farbrengens: "לפי חודש", chazaros: "לפי שנה", parsha: "לפי חומש" };
  const chapterWord = book => { const w = ["פרק", "סימן", "אגרת"].find(x => book.u.filter(u => u[1].startsWith(x + " ")).length > book.u.length * 0.7); return w && { פרק: "פרקים", סימן: "סימנים", אגרת: "אגרות" }[w]; };

  function contents(shelf, book, opts) {
    const chapters = book.v.length === 1 && chapterWord(book);
    const many = book.u.length > 45 && book.v.length > 2;
    const blocks = book.v.map(([name, list], v) => {
      if (!list.length && !opts.all) return "";
      const missing = (book.e.find(e => e[0] === v) || [0, []])[1];
      const rows = list.map(i => ({ p: book.u[i][7], html: unitRow(shelf, book, readUnit(book, i)) }));
      if (opts.all) for (const [p, title, note, number] of missing) rows.push({ p, html: `<li class="row none"><span class="row-main">${number ? `<span class="n">${esc(number)}</span>` : ""}<span class="row-text"><b>${esc(title)}</b><small>${esc(facts([note, "עדיין אין הקלטה"]))}</small></span></span></li>` });
      rows.sort((a, b) => a.p - b.p);
      const body = chapters ? chapterGrid(shelf, book, list) : `<ul class="rows">${rows.map(r => r.html).join("")}</ul>`;
      if (!name || book.v.length === 1) return body;
      const total = `<small>${count(list.length, ...(NOUNS[shelf.slug] || ["נושא אחד", "נושאים"]))}</small>`;
      return many ? `<details class="vol" data-vol="${v}"${opts.open === v ? " open" : ""}><summary><h2>${esc(name)}</h2>${total}${icon("down")}</summary>${body}</details>`
        : `<section class="vol"><h2>${esc(name)}</h2>${body}</section>`;
    }).join("");
    const gaps = book.e.reduce((n, e) => n + e[1].length, 0);
    const noun = NOUNS[shelf.slug] || ["נושא אחד", "נושאים"], them = gaps === 1 ? (/אחת$/.test(noun[0]) ? "לה" : "לו") : /ות$/.test(noun[1]) ? "להן" : "להם";
    const toggle = gaps && !chapters ? `<p class="gaps"><button type="button" class="link" data-act="gaps" aria-pressed="${!!opts.all}">${opts.all ? "להציג רק את מה שיש לו הקלטה" : `להציג גם ${count(gaps, ...noun)} שעדיין אין ${them} הקלטה`}</button></p>` : "";
    return `<div class="contents">${many && ORDER[shelf.slug] ? `<h2>${ORDER[shelf.slug]}</h2>` : ""}${blocks}</div>${toggle}`;
  }

  function unitRow(shelf, book, u) {
    const lessons = u.sets.reduce((n, s) => n + book.s[s][2].length, 0);
    const main = (u.sets.length ? u.sets : u.wide)[0];
    const takes = u.sets.length || u.wide.length;
    const single = takes === 1 && book.s[main][2].length === 1;
    const note = shelf.slug === "melukat" ? saidIn(u) : u.note;
    const info = single ? [note, length(seconds(book, main))]
      : shelf.voices === "topics" ? [note, pieces(shelf, lessons)]
      : takes > 1 ? [note, count(takes, "", "הקלטות")] : [note, pieces(shelf, book.s[main][2].length), length(seconds(book, main))];
    const text = `${u.number ? `<span class="n">${esc(u.number)}</span>` : ""}<span class="row-text"><b>${esc(u.title || "שיעורים נוספים")}</b><small>${esc(facts(info))}</small></span>`;
    return `<li class="row">${link(`${shelf.slug}/${u.id}`, "row-main", text)}
      <button type="button" class="disc" data-play-unit="${u.id}" data-slug="${shelf.slug}" aria-label="השמעה: ${esc(u.title)}">${icon("play")}</button></li>`;
  }
  /* A maamar of Melukat has two years: when the Rebbe said it (in its title) and when it was printed (in its note) */
  const saidIn = u => { const year = /\((ת[^)]+)\)$/.exec(u.title); return year ? `נאמר ב${year[1]}` : ""; };
  const printedIn = u => (u.note.startsWith("קונטרס ") ? `יצא לאור ב${u.note.replace(/ שנת (\S+)$/, ", $1")}` : u.note);

  /* Chapters are found by their number, so they are a grid and not a list of 53 rows */
  function chapterGrid(shelf, book, list) {
    const units = list.map(i => readUnit(book, i));
    const isChapter = u => /^(?:פרק|סימן|אגרת) \S{1,6}$/.test(u.title);
    const word = units.find(isChapter)?.title.split(" ")[0] || "פרק";
    const others = units.filter(u => !isChapter(u));
    const first = others.filter(u => u.i < units.find(isChapter).i), last = others.filter(u => !first.includes(u));
    const rows = l => (l.length ? `<ul class="rows">${l.map(u => unitRow(shelf, book, u)).join("")}</ul>` : "");
    return `${rows(first)}<h2 class="grid-title">${chapterWord(book)}</h2>
      <ol class="chapters">${units.filter(isChapter).map(u => `<li>${link(`${shelf.slug}/${u.id}`, "chapter", esc(u.title.split(" ")[1]), ` aria-label="${esc(u.title)}"`)}</li>`).join("")}</ol>${rows(last)}`;
  }

  /* A lesson that covers two chapters stands in both, and counts once: [lessons, seconds] */
  function amountOf(book, sets) {
    const own = [...new Set(sets.flatMap(s => book.s[s][2]))];
    return [own.length, own.reduce((n, l) => n + book.l[l][1].reduce((m, p) => m + p[1], 0), 0)];
  }
  function courses(shelf, book) {
    return `<p class="hint">כל סדרה היא לימוד רצוף של הספר, שיעור אחר שיעור.</p><ul class="rows">${book.c.map(([id, title, langList, sets, , range], i) => {
      const [lessons, total] = amountOf(book, sets);
      return `<li class="row">${link(`${shelf.slug}/series/${id}`, "row-main", `<span class="row-text"><b>${esc(title || `סדרה ${i + 1}`)}</b>
        <small>${esc(facts([langs(langList), range, count(lessons, "שיעור אחד", "שיעורים"), length(total)]))}</small></span>`)}
        <button type="button" class="disc" data-play-course="${id}" data-slug="${shelf.slug}" aria-label="השמעת הסדרה: ${esc(title || `סדרה ${i + 1}`)}">${icon("play")}</button></li>`;
    }).join("")}</ul>`;
  }

  function coursePage(boot, slug, book, id) {
    const shelf = shelfOf(boot, slug), at = book.c.findIndex(c => c[0] === id);
    if (at < 0) return "";
    const [, title, langList, sets, units, range] = book.c[at];
    const [lessons, total] = amountOf(book, sets), name = title || `סדרה ${at + 1}`;
    return `<header class="unit-head">${link(slug + "/series", "back", `${icon("back")}<span>${esc(shelf.name)}, סדרות</span>`)}
        <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(name)}</h1><p class="lead">${esc(facts([shelf.name, langs(langList), range, count(lessons, "שיעור אחד", "שיעורים"), length(total)]))}</p></div></div>
        <div class="actions"><button type="button" class="play-big" data-play-course="${id}" data-slug="${slug}">${icon("play")}<span>השמעת הסדרה</span></button></div></header>
      ${sets.map((s, k) => { const u = readUnit(book, units[k]); return `<section class="take"><h2>${esc(u.title)}</h2>${lessonRows(shelf, book, u, s, id)}</section>`; }).join("")}`;
  }

  /* ---- one chapter, maamar or farbrengen ---- */
  function lessonRows(shelf, book, u, set, course = "") {
    return `<ol class="rows lessons">${book.s[set][2].map((l, at) => {
      const id = book.l[l][1][0][2], topic = lessonTopic(shelf, book, u, set, at), d = book.l[l][1].reduce((n, p) => n + p[1], 0);
      const video = /^[ycp]/.test(book.l[l][1][0][0]) || book.l[l][1][0][3];
      return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-set="${set}" data-at="${at}" data-slug="${shelf.slug}" data-unit="${u.id}"${course ? ` data-course="${course}"` : ""}>
        <span class="n"><i>${at + 1}</i><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <span class="row-text"><b>${esc(lessonName(shelf, book, u, set, at))}</b><small>${facts([d ? `<span class="time">${esc(length(d))}</span>` : "", video ? "וידאו" : "", esc(topic)])}</small></span>${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${set}" data-at="${at}" aria-label="אפשרויות: ${esc(lessonName(shelf, book, u, set, at))}">${icon("dots")}</button></li>`;
    }).join("")}</ol>`;
  }

  /* The recordings offered first: at most three, each with the reason it was chosen. The big button plays the first. */
  function picks(shelf, book, order) {
    const all = order.map(s => ({ s, d: seconds(book, s), langs: book.s[s][1].split(",").filter(Boolean), course: book.c.find(c => c[3].includes(s)) }));
    const known = all.filter(x => x.d), first = all[0], both = twoLanguages(book, order), chosen = [[first, series(shelf, book, first.course)]];
    const longest = known.reduce((x, y) => (y.d > x.d ? y : x), first), least = Math.min(...known.map(x => x.d));
    const shortest = known.filter(x => x.d >= 300).reduce((x, y) => (y.d < x.d ? y : x), first), brief = shortest.d === least ? "הקצרה ביותר" : "קצרה יותר";   // a clip of a minute is not offered
    const add = (x, why) => { if (x && chosen.length < 3 && !chosen.some(([y]) => y === x)) chosen.push([x, why]); };
    if (!chosen[0][1]) {
      const minutes = book.s[first.s][2].map(l => Math.ceil(book.l[l][1].reduce((n, p) => n + p[1], 0) / 60)), most = Math.max(...minutes);
      chosen[0][1] = first === longest && first.d > least ? "הארוכה ביותר" : first.d === least && first !== longest ? "הקצרה ביותר"
        : minutes.length > 4 && Math.min(...minutes) && most <= 20 ? `בשיעורים קצרים, עד ${most} דק׳ כל אחד` : "";
    }
    if (both && first.langs.length) {
      const other = first.langs.includes("he") ? "yi" : "he";
      add(all.find(x => x.langs.includes(other) && !x.langs.some(l => first.langs.includes(l))), `ב${LANG[other]}`);
    }
    if (shortest.d < first.d) add(shortest, brief);
    add(longest, "הארוכה ביותר");
    for (const x of all) if (x.course) add(x, series(shelf, book, x.course));
    for (const x of all) if (all.length <= 3) add(x, "");
    return chosen.map(([x, why]) => [x.s, why]);
  }
  function series(shelf, book, course) {
    if (!course) return "";
    const n = new Set(course[4]).size, part = n / book.u.length;
    return "חלק מסדרה " + (part > 0.95 ? "על כל הספר" : part > 0.75 ? "על רוב הספר" : `על ${count(n, ...(NOUNS[shelf.slug] || ["", chapterWord(book) || "נושאים"]))}`);
  }
  const twoLanguages = (book, sets) => ["yi", "he"].every(l => sets.some(s => book.s[s][1].split(",").includes(l)));
  const askLanguage = (book, sets, lang) => (twoLanguages(book, sets) ? `<div class="ask-lang"><span>יש כאן שיעורים באידיש ובעברית:</span>${chips("lang", lang || "", LANGS)}</div>` : "");

  function unitPage(boot, slug, book, id, opts = {}) {
    const shelf = shelfOf(boot, slug), u = unitOf(book, id);
    if (!u) return "";
    const order = orderSets(book, u.sets, opts.lang), main = order[0], alone = book.u.length === 1;
    const [back, backName, came] = opts.back || [slug, shelf.name], title = u.title || shelf.name;
    const top = `<header class="unit-head">${alone ? link("library", "back", `${icon("back")}<span>ספרייה</span>`) : link(back, "back", `${icon("back")}<span>${esc(backName)}</span>`, came ? " data-back" : "")}
      <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(title)}</h1>
        <p class="lead">${esc(alone ? shelf.part : facts([...place(shelf, u), shelf.part && !u.volume ? shelf.part : ""]))}</p>${u.note ? `<p class="meta">${esc(slug === "melukat" ? facts([saidIn(u), printedIn(u)]) : u.note)}</p>` : ""}</div></div>
      ${alone ? `<p class="lead">${esc(book.a || shelf.about)}</p>` : basiLegani(boot, shelf, book, u)}
      <div class="actions"><button type="button" class="play-big" data-play-unit="${u.id}" data-slug="${slug}">${icon("play")}<span>השמעה</span></button>
        <button type="button" class="round" data-act="share-unit" data-slug="${slug}" data-unit="${u.id}" aria-label="שיתוף">${icon("share")}</button></div></header>`;
    if (shelf.voices === "topics") return top + askLanguage(book, order, opts.lang) + topicList(shelf, book, u, order);
    let body = "";
    if (order.length === 1) {
      const [name, langList, , topic] = book.s[main];
      body = `<section class="take" aria-labelledby="t0">${name || topic || langList ? takeHead(shelf, book, u, main) : '<h2 id="t0" class="sr">שיעורים</h2>'}${lessonRows(shelf, book, u, main)}</section>`;
    } else if (order.length) {
      const first = picks(shelf, book, order), rest = order.filter(s => !first.some(([x]) => x === s));
      body = `<section class="takes" aria-labelledby="t0"><h2 id="t0">${count(order.length, "", shelf.voices === "parts" ? "הקלטות של אותו אירוע" : "הקלטות לבחירה")}</h2>
        <p class="hint">לא יודעים במה לבחור? לוחצים על ״השמעה״, והראשונה מתחילה.</p>${askLanguage(book, order, opts.lang)}
        ${first.map(([s, why]) => takeFold(shelf, book, u, s, opts.open === s, why)).join("")}
        ${rest.length ? `<details class="vol more-takes"${rest.includes(opts.open) ? " open" : ""}><summary><h3>${count(rest.length, "עוד הקלטה אחת", "הקלטות").replace(/^(?=\d)/, "עוד ")}</h3>${icon("down")}</summary>${rest.map(s => takeFold(shelf, book, u, s, opts.open === s)).join("")}</details>` : ""}</section>`;
    }
    const wide = u.wide.length ? `<section class="takes" aria-labelledby="wide"><h2 id="wide">שיעורים על כמה סימנים יחד</h2><p class="hint">בהקלטות האלה נלמדו כמה סימנים ברצף, ואולי גם ${esc(u.title)}.</p>
        ${u.wide.map(s => takeFold(shelf, book, u, s, opts.open === s)).join("")}</section>` : "";
    return top + body + wide + around(shelf, book, u);
  }

  /* Seven rows with one name: say what they are, and which one is first */
  function basiLegani(boot, shelf, book, u) {
    if (shelf.rebbe !== boot.rebbes[boot.rebbes.length - 1] || !u.title.startsWith("באתי לגני")) return "";
    const first = book.u.find(x => x[1] === "באתי לגני (תשי״א)");
    return `<p class="hint">${first && first[0] === u.id ? "זה המאמר הראשון של הרבי, מיו״ד שבט תשי״א. מאז אמר מאמר שנפתח ב״באתי לגני״ שנה אחר שנה."
      : `הרבי אמר מאמר שנפתח ב״באתי לגני״ שנה אחר שנה, לקראת יו״ד שבט. ${first ? link(`${shelf.slug}/${first[0]}`, "", "הראשון: תשי״א") : "הראשון נאמר בתשי״א"}.`}</p>`;
  }

  /* What the name of the recording ("9 שיעורים באידיש") does not say already */
  const takeFacts = (shelf, book, u, s) => {
    const name = setName(book, u, s), [, spoken, lessons] = book.s[s];
    return esc(facts([langs(spoken), shelf.voices === "parts" && lessons.length === 1 ? "" : pieces(shelf, lessons.length), length(seconds(book, s))].filter(x => x && !name.includes(x))));
  };
  function takeHead(shelf, book, u, s) {
    return `<h2 id="t0" class="take-title">${esc(setName(book, u, s))}</h2><p class="take-meta">${takeFacts(shelf, book, u, s)}</p>${book.s[s][3] ? `<p class="take-meta">${esc(book.s[s][3])}</p>` : ""}`;
  }
  function takeFold(shelf, book, u, s, open, why = "") {
    const name = setName(book, u, s), play = `data-play-set="${s}" data-at="0" data-slug="${shelf.slug}" data-unit="${u.id}"`;
    const text = `<span class="row-text">${why ? `<small class="why">${esc(why)}</small>` : ""}<b>${esc(name)}</b><small>${takeFacts(shelf, book, u, s)}</small></span>`;
    if (book.s[s][2].length === 1) {
      const id = book.l[book.s[s][2][0]][1][0][2];
      return `<div class="fold one row" data-track="${esc(id)}"><button type="button" class="row-main" ${play}>${text}${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${s}" data-at="0" aria-label="אפשרויות: ${esc(name)}">${icon("dots")}</button></div>`;
    }
    return `<div class="fold${why ? " tall" : ""}"><details data-set="${s}"${open ? " open" : ""}><summary>${text}${icon("down")}</summary>${lessonRows(shelf, book, u, s)}</details>
      <button type="button" class="disc" ${play} aria-label="השמעה: ${esc(name)}">${icon("play")}</button></div>`;
  }

  /* Parsha, days of the year and topics: every lesson stands on its own, so there is one flat list */
  function topicList(shelf, book, u, order) {
    const plainName = /^(שיעור( קצר)?|סדרה של .*)$/;        // says nothing beside the name of the lesson
    return `<ul class="rows">${order.flatMap(s => book.s[s][2].map((l, at) => {
      const [own, parts] = book.l[l], id = parts[0][2], lessons = book.s[s][2].length;
      const name = own || (lessons > 1 ? `${u.title}, שיעור ${at + 1}` : u.title || shelf.name);
      return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-set="${s}" data-at="${at}" data-slug="${shelf.slug}" data-unit="${u.id}"><span class="row-text"><b>${esc(name)}</b><small>${esc(facts([langs(book.s[s][1]), plainName.test(book.s[s][0]) ? "" : book.s[s][0], length(parts.reduce((n, p) => n + p[1], 0))]))}</small></span>${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${s}" data-at="${at}" aria-label="אפשרויות: ${esc(name)}">${icon("dots")}</button></li>`;
    })).join("")}</ul>` + elsewhere(book, u) + around(shelf, book, u);
  }

  /* The same parsha in other collections. The list is made by scripts/views/related.js */
  function elsewhere(book, u) {
    const groups = book.x?.[u.id];
    if (!groups) return "";
    return `<section class="elsewhere" aria-labelledby="else"><h2 id="else">עוד על פרשת ${esc(u.title)}</h2>${groups.map(([slug, name, rows]) => `<details class="vol"${rows.length < 5 ? " open" : ""}>
      <summary><h3>${esc(name)}</h3><small>${count(rows.length, ...NOUNS[slug])}</small>${icon("down")}</summary><ul class="rows">${rows.map(([id, title, note]) => `<li class="row">${link(`${slug}/${id}`, "row-main", `<span class="row-text"><b>${esc(title)}</b><small>${esc(note)}</small></span>`)}
        <button type="button" class="disc" data-play-unit="${id}" data-slug="${slug}" aria-label="השמעה: ${esc(facts([title, note]))}">${icon("play")}</button></li>`).join("")}</ul></details>`).join("")}</section>`;
  }

  /* The chapter before and the chapter after */
  function around(shelf, book, u) {
    const list = book.v[u.vol][1], at = list.indexOf(u.i);
    const prev = list[at - 1] ?? book.v[u.vol - 1]?.[1].slice(-1)[0], next = list[at + 1] ?? book.v[u.vol + 1]?.[1][0];
    if (prev === undefined && next === undefined) return "";
    const one = (i, word) => (i === undefined ? "<span></span>" : link(`${shelf.slug}/${book.u[i][0]}`, "near", `<small>${word}</small><b>${esc(book.u[i][1])}</b>`));
    return `<nav class="nears" aria-label="הקודם והבא">${one(prev, "הקודם")}${one(next, "הבא")}</nav>`;
  }

  const orderSets = (book, sets, lang) => (lang ? [...sets].sort((a, b) => fits(book.s[b][1], lang) - fits(book.s[a][1], lang)) : [...sets]);

  function songs(boot, shelf, book) {
    return `<header class="shelf-head">${link("library", "back", `${icon("back")}<span>ספרייה</span>`)}<div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(shelf.name)}</h1>
      <p class="meta">${esc(facts([size(shelf), length(shelf.hours * 3600)]))}</p></div></div><p class="lead">${esc(book.a || shelf.about)}</p>
      <div class="actions"><button type="button" class="play-big" data-play-shelf="${shelf.slug}">${icon("play")}<span>השמעה ברצף</span></button></div></header>
      ${book.u.map((_, i) => readUnit(book, i)).map(u => `<section class="take" id="u-${u.id}"><h2>${esc(u.title)}</h2>${lessonRows(shelf, book, u, u.sets[0])}</section>`).join("")}`;
  }

  /* What the page is called, for the browser tab, link previews and search engines */
  function meta(boot, slug, book, id, series) {
    const shelf = shelfOf(boot, slug), u = id && unitOf(book, id), name = `${shelf.name}${shelf.part ? ` (${shelf.part})` : ""}`;
    const songs = shelf.voices === "songs", words = songs ? ["ניגון אחד", "ניגונים"] : shelf.voices === "parts" ? ["הקלטה אחת", "חלקים"] : ["שיעור אחד", "שיעורים"];
    const amount = (sets, whose) => {
      const [lessons, total] = amountOf(book, sets), spoken = [...new Set(sets.flatMap(s => book.s[s][1].split(",")))].join(",");
      return `${count(lessons, ...words)}${whose} (${facts([length(total), langs(spoken)]) || "להאזנה"}).`;
    };
    if (series) {
      const at = book.c.findIndex(c => c[0] === series), course = book.c[at];
      if (!course) return { title: `סדרות שלמות, ${shelf.name}`, about: `${name}: ${count(book.c.length, "סדרה אחת", "סדרות")} של לימוד ברצף, שיעור אחר שיעור, עם ר׳ יואל כהן.` };
      const [, title, , sets, , range] = course;
      return { title: `${title || `סדרה ${at + 1}`}, ${shelf.name}`, about: `${facts([name, range])}. ${amount(sets, " של ר׳ יואל כהן")}` };
    }
    if (!u) return { title: name, about: `${book.a || `${shelf.about}.`} ${count(shelf.lessons, ...words)}${songs ? "" : " של ר׳ יואל כהן"} להאזנה.` };
    // The same name may appear in several years or volumes
    const twin = book.u.some(x => x[1] === u.title && x[0] !== u.id), more = twin && (book.u.some(x => x[1] === u.title && x[8] !== u.vol) ? u.volume : u.note);
    const title = `${u.title}${more ? (/^ת[א-ת]*״[א-ת]$/.test(more) ? " " : ", ") + more : ""}`;
    const sets = u.sets.length ? u.sets : u.wide;
    const topics = [...new Set(sets.flatMap(s => [book.s[s][3], ...book.s[s][2].map(l => book.l[l][0])]))].filter(t => t && t !== u.title).slice(0, 3).join(", ");
    return { title: u.title && u.title !== shelf.name ? `${title}, ${shelf.name}` : shelf.name,
      about: `${facts([u.note || topics ? "" : u.title, shelf.name, u.volume, u.note])}. ${amount(sets, songs ? "" : " של ר׳ יואל כהן")}${topics ? ` ${topics}.` : ""}` };
  }
  /* Above the book, when the visitor asked for a page of it that is not there */
  const MOVED = '<p class="moved" role="status">העמוד הועבר. זו הרשימה המעודכנת:</p>';

  return { LANG, esc, icon, num, length, clock, count, shelfOf, unitOf, readUnit, seconds, setName, lessonName, lessonTopic, track, cover, chips, LANGS, link, setHref, langs, facts, head,
    home, library, shelfPage, coursePage, unitPage, orderSets, meta, fits, fullTitle, MOVED };
});
