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

  /* 5400 -> "שעה ו־30 דק׳". partial: some of the lessons have no known length -> "יותר משעה ו־30 דק׳" */
  function length(seconds, partial) {
    if (partial && seconds >= 60) { const text = length(seconds); return `יותר מ${/^\d/.test(text) ? "־" : ""}${text}`; }
    if (partial) return "";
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
  const partial = (book, set) => book.s[set][2].some(l => book.l[l][1].some(p => !p[1]));
  const time = (book, set) => length(seconds(book, set), partial(book, set));
  /* A recording is a scrap when it is under three minutes, or under ten beside one twice as long, or under a quarter of an hour beside one
     five times as long: never recommended, never what "השמעה" starts, and listed last. A lesson with a subject of its own is measured by itself.
     The rule for a build that has other data at hand is isScrap(length, whether part of it is unknown, the longest of the folder). */
  const isScrap = (d, partial, longest = 0) => d > 0 && !partial && d < (longest >= 5 * d ? 900 : longest >= 2 * d ? 600 : 180);
  /* A recording that is only on YouTube: blocked for many visitors, and silent when the player is closed. The ones with sound come first, and are not scraps beside it. */
  const onTube = parts => parts.every(p => p[0][0] === "y");
  const tubeOnly = (book, set) => book.s[set][2].every(l => onTube(book.l[l][1]));
  const screen = parts => (onTube(parts) ? "יוטיוב" : /^[ycp]/.test(parts[0][0]) || parts[0][3] ? "וידאו" : "");
  const scrap = (book, sets, set) => isScrap(seconds(book, set), partial(book, set), book.s[set][2].some(l => subject(book.l[l][0])) ? 0 : Math.max(...sets.filter(s => tubeOnly(book, set) || !tubeOnly(book, s)).map(s => seconds(book, s))));
  const scrapOf = (book, u, set) => scrap(book, u.sets.includes(set) ? u.sets : u.wide, set);
  const wholeOnes = (book, sets) => { const list = sets.filter(s => !scrap(book, sets, s)); return list.length ? list : sets; };
  /* The languages of these recordings, "yi,he" */
  const spokenIn = (book, sets) => Object.keys(LANG).filter(l => sets.some(s => book.s[s][1].split(",").includes(l))).join(",");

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
  /* Said of the recording and not of what is learned in it: never the name of a lesson, only a remark in its small line */
  const REMARK = /^(?:שאלה במאמר|הקלטה(?: חלקית| נוספת)+|(?:הסוף|ההתחלה) חסרה? בהקלטה)$/;
  const subject = topic => (topic && !REMARK.test(topic) ? topic : "");
  /* Name of a lesson inside its folder: "שיעור 2" , or what it is about */
  function lessonName(shelf, book, unit, set, at) {
    const [, , lessons, topic] = book.s[set];
    const own = subject(book.l[lessons[at]][0]);
    if (shelf.voices === "songs") return own || unit.title;
    if (lessons.length > 1 && shelf.voices === "lessons" && scrapOf(book, unit, set)) return `קטע ${at + 1}`;
    if (shelf.voices === "topics" && (own || lessons.length === 1)) return own || topic || unit.title;
    if (lessons.length === 1) return own || unit.title;
    return `${partWord[shelf.voices] || "שיעור"} ${at + 1}`;
  }
  function lessonTopic(shelf, book, unit, set, at) {
    const own = book.l[book.s[set][2][at]][0];
    return own && own !== lessonName(shelf, book, unit, set, at) ? own : "";
  }

  /* One entry of the play queue. about: the topic, parsha or day, when the title does not name it. from: the book, for the top of the player.
     title is its name everywhere. name, small and line are what the player writes: the name, the words beside it in the bar, and the line under it.
     series: its place in the series that plays, { id, n, of, opened }. Such a lesson is named by its chapter and numbered by the series, because a lesson
     on two chapters has a number in each of them. opened: it is of the chapter whose page was opened, and keeps the number it has there. */
  function track(shelf, book, unit, set, at, series = null) {
    const [, , lessons, topic] = book.s[set], topics = shelf.voices === "topics";
    const [own, parts] = book.l[lessons[at]];
    const name = lessonName(shelf, book, unit, set, at), folder = shelf.slug === "parsha" ? `פרשת ${unit.title}` : unit.title;
    const title = name === unit.title ? folder : shelf.voices === "songs" || (topics && own) ? name : `${folder} · ${name}`;
    const about = topics && !title.includes(folder) ? folder : "", where = place(shelf, unit), sub = [...new Set([about, ...where].filter(Boolean))].join(" · ");
    const inSeries = series && !series.opened && folder, numbered = title !== folder && lessons.length > 1;
    const spot = !series ? "" : series.opened && numbered ? `מתוך ${isSeries(shelf.slug) ? "סדרה" : "מחזור"} של ${pieces(shelf, series.of)}` : `שיעור ${series.n} מתוך ${series.of} ${isSeries(shelf.slug) ? "בסדרה" : "במחזור"}`;
    return {
      id: parts[0][2], slug: shelf.slug, unit: unit.id, set, lesson: lessons[at], title, about, from: where[0], topic: name === own && !inSeries ? "" : own || topic,
      name: inSeries || title, small: inSeries ? facts([spot, sub]) : sub, line: lineOf(shelf, book, unit, set, at, title, spot), n: inSeries ? series.n : 0, course: series && !series.opened ? series.id : "",
      sub, take: unit.sets.length > 1 || book.s[set][0] ? takeName(shelf, book, unit, set, at) : "",
      cover: shelf.cover, coverName: shelf.name, coverPart: shelf.part, parts, d: parts.reduce((n, p) => n + p[1], 0),
    };
  }

  /* Under the title in the player: the place in the series, the language, the year it was given and where. Not the name of the recording in the
     lists: its range of chapters helps to choose, and says nothing to somebody who is already listening. */
  const KIND = /^(?:לימוד|סיכו|סדרת סיכומים|קטע|הקלטה חלקית|ההקלטה המלאה)|חסר/;
  function lineOf(shelf, book, unit, set, at, title, spot) {
    const [name, spoken, lessons, , year, where] = book.s[set];
    if (shelf.voices === "songs") return name;
    const line = shelf.voices === "topics" ? [takeName(shelf, book, unit, set, at)]
      : [spot || (lessons.length > 1 && !scrapOf(book, unit, set) ? `מתוך ${pieces(shelf, lessons.length)}` : ""), ...name.split(", ").filter(x => KIND.test(x)).map(x => x.replace(/ (?:מת[א-ת]*״[א-ת]|ו?ב(?:אידיש|עברית|אנגלית))(?= |$)/g, ""))];
    const add = (fact, text = fact) => { if (fact && !line.join().includes(fact)) line.push(text); };
    add(langs(spoken));
    if (year && !`${title} ${unit.title} ${unit.note}`.includes(year)) add(year, `משנת ${year}`);
    add(where);
    return facts(line);
  }

  /* The recording, as its page names it. On the shelves of topics "שיעור" says nothing beside the title, and in a series the place is said. */
  function takeName(shelf, book, unit, set, at) {
    const name = setName(book, unit, set), lessons = book.s[set][2], own = book.l[lessons[at]][0];
    if (shelf.voices !== "topics") return name;
    if (/^שיעור( קצר)?$/.test(name)) return "";
    return own && lessons.length > 1 && /^\d+ שיעורים$/.test(name) && !NUMBERED.test(own) ? `שיעור ${at + 1} מתוך ${lessons.length}` : name;
  }
  const NUMBERED = /(?:^|[ ,])(?:שיעור|הרצאה) (?:\d+|[א-ת]{1,2}[׳״]?[א-ת]?)$/;      // a title with a number of its own: "שיעור 16"

  /* A shared lesson stands alone, so its name says where it is from: "תניא, פרק י״ב · שיעור 1", "פרשת וישלח: ויקחו איש חרבו" */
  const fullTitle = t => (t.about ? `${t.about}${NUMBERED.test(t.title) ? " · " : ": "}${t.title}`
    : t.title.includes(t.coverName) || t.slug === "parsha" ? t.title : `${t.coverName}, ${t.title}`);

  /* Where a lesson stands: in one chapter (only), or in the first that has it, a recording of one folder before one that covers several.
     is: tells the lesson by its number in book.l */
  function placeOf(book, is, only) {
    for (const row of [4, 5]) for (let u = 0; u < book.u.length; u++) {
      if (only && book.u[u][0] !== only) continue;
      for (const set of book.u[u][row]) {
        const at = book.s[set][2].findIndex(is);
        if (at >= 0) return { unit: readUnit(book, u), set, at };
      }
    }
    return null;
  }
  const holds = (book, id) => l => book.l[l][1].some(p => p[2] === id);

  /* ---- small pieces ---- */
  /* A small cover has room for one sign only: a letter for a book, a picture for a collection. Colour and sign together are unique. */
  const MARK = { tanya: "ת", "shaar-hayichud": "ש", "igeres-hateshuvah": "א", "igeres-hakodesh": "ק", "torah-or": "ת", "likutei-torah": "ל", "derech-mitzvosecha": "ד", "samech-vov": "ס״ו", "ayin-beis": "ע״ב",
    rashab: "מ", rayatz: "מ", melukat: "מ", "likutei-sichos": "ל", inyana: "ע", maamarim: "נ", "sefer-hasichos": "ש",
    hadranim: "#ring", reshimos: "#pen", parsha: "#scroll", moadim: "#candles", topics: "#lamp", chazaros: "#speech", farbrengens: "#cup", nigunim: "#song" };
  const tied = name => esc(name).replace("ר׳ יואל", "ר׳\u00a0יואל");      // never broken over two lines
  function cover(shelf, cls = "") {
    const long = shelf.name.length > 14 ? " long" : shelf.name.length > 8 ? " mid" : "", mark = MARK[shelf.slug] || shelf.name[0], picture = mark[0] === "#";
    return `<span class="cover c-${shelf.cover} ${cls}${long}" aria-hidden="true"><span><em class="${picture ? "picture" : mark.length > 1 ? "letter two" : "letter"}">${picture ? icon(mark.slice(1)) : mark}</em><b>${tied(shelf.name)}</b>${shelf.part ? `<i>${esc(shelf.part)}</i>` : ""}</span></span>`;
  }
  const chips = (act, value, options, label = "שפת השיעורים") => `<div class="chips" role="group" aria-label="${label}">${options.map(([v, text]) => `<button type="button" class="chip" data-act="${act}" data-value="${v}" aria-pressed="${v === value}">${text}</button>`).join("")}</div>`;
  /* Inside a row that plays when touched: the play sign, always at the row's end */
  const sign = `<span class="disc">${icon("play", "go")}${icon("pause", "stop")}</span>`;
  const link = (route, cls, inner, attrs = "") => `<a class="${cls}" href="${esc(href(route))}" data-go="${esc(route)}"${attrs}>${inner}</a>`;
  let href = route => "/" + route;
  const setHref = fn => { href = fn; };
  const langs = list => list.split(",").filter(Boolean).map(l => LANG[l]).join(" ו");
  const facts = list => list.filter(Boolean).join(" · ");
  /* The same as HTML: a line does not break inside a short fact ("2 שיעורים") while there is room for it, and a dot stands with the fact after it. rich: the list is HTML already */
  const line = (list, rich) => list.filter(Boolean).map((x, i, all) => {
    // The dot stays with the word before it: a new line never begins with a dot
    const text = rich ? x : esc(x), at = text.lastIndexOf(" "), whole = at < 0 || x.length <= 18 || x[0] === "<", dot = i < all.length - 1 ? " ·" : "";
    return whole ? `<span class="nb">${text}${dot}</span>` : dot ? `${text.slice(0, at)} <span class="nb">${text.slice(at + 1)}${dot}</span>` : text;
  }).join(" ");

  function head(title, sub, back) {
    return `<header class="page-head">${back ? link(back[0], "back", `${icon("back")}<span>${esc(back[1])}</span>`) : ""}
      <h1 tabindex="-1">${esc(title)}</h1>${sub ? `<p class="lead">${esc(sub)}</p>` : ""}</header>`;
  }

  /* ---- home ---- */
  /* The first lessons for somebody new: on the home page, and in the search for "למתחילים" */
  function starters(boot, lang) {
    const start = [...boot.start].sort((a, b) => fits(b[6], lang) - fits(a[6], lang)).slice(0, 6);
    return `<ul class="rows">${start.map(([slug, unit, id, title, note, min, l]) => `<li class="row"><button type="button" class="row-main" data-play-id="${esc(id)}" data-slug="${esc(slug)}" data-unit="${esc(unit)}">
          <span class="row-text"><b>${esc(title)}</b><small>${line([note, langs(l), length(min * 60)])}</small></span><span class="disc">${icon("play")}</span></button></li>`).join("")}</ul>`;
  }
  function home(boot, ctx = {}) {
    const tiles = ["tanya", "samech-vov", "melukat", "likutei-sichos", "parsha", "farbrengens"].map(s => shelfOf(boot, s)).filter(Boolean);
    const books = ["tanya", "torah-or", "likutei-torah", "derech-mitzvosecha", "samech-vov", "ayin-beis", "melukat", "likutei-sichos", "inyana"].map(s => shelfOf(boot, s)).filter(Boolean);
    const lang = ctx.lang || "";
    return `<div class="home">
      <header class="hero"><h1 tabindex="-1">שיעורי ר׳ יואל כהן ע״ה</h1>
        <p class="lead">שיעורים, חזרות והתוועדויות, באידיש ובעברית.</p>
        <p class="meta">${num(boot.recordings)} הקלטות, ${num(boot.hours)} שעות.</p>
        ${link("search", "search-pill", `${icon("search")}<span>חיפוש פרק, מאמר, פרשה או נושא</span>`)}
        <div id="homeLang">${homeLang(lang, ctx.askLang !== false)}</div>
      </header>
      <div id="homeResume">${ctx.resume || ""}</div>
      <nav class="tiles" aria-label="קיצורי דרך">${tiles.map(s => link(s.slug, "tile", `${cover(s, "sm")}<span>${tied(s.name)}</span>`)).join("")}</nav>
      <div id="homeWeek">${ctx.week || ""}</div>
      <section aria-labelledby="hStart"><h2 id="hStart">שיעורים בודדים</h2>
        ${starters(boot, lang)}</section>
      <section aria-labelledby="hBooks"><div class="h-line"><h2 id="hBooks">ספרים</h2>${link("library", "more-link", "כל הספרייה")}</div>
        <div class="shelf">${books.map(bookCard).join("")}</div></section>
      <section aria-labelledby="hMore"><h2 id="hMore">התוועדויות וחזרות</h2>
        <div class="wides">${["farbrengens", "chazaros"].map(s => shelfOf(boot, s)).filter(Boolean).map(s => link(s.slug, "wide", `${cover(s, "sm")}<span class="row-text"><b>${esc(s.name)}</b><small>${esc(s.about)}</small></span>`)).join("")}</div></section>
    </div>`;
  }
  /* The language of the lessons: asked once. After an answer, "הכול" too, only a small line is left, that opens the question again */
  const homeLang = (lang, ask) => (ask ? `<div class="ask-lang"><span>שפת השיעורים:</span>${chips("lang", lang, LANGS)}</div>`
    : `<p class="lang-line"><span>שיעורים ${lang ? `ב${LANG[lang]}` : "בכל השפות"}</span><button type="button" class="link" data-act="ask-lang" aria-label="שינוי שפת השיעורים">שינוי</button></p>`);
  const bookCard = s => link(s.slug, "card", `${cover(s)}<b>${esc(s.name)}</b><small>${esc(s.about)}</small>`);
  const fits = (list, lang) => (!lang ? 0 : list.split(",").includes(lang) ? 1 : 0);

  /* ---- library ---- */
  function library(boot) {
    return head("ספרייה", "כל השיעורים, לפי ספר ונושא") + `<div class="lib"><div>${boot.groups.map(([title, slugs], g) => `<section class="n${slugs.length}" aria-labelledby="g${g}"><h2 id="g${g}">${esc(title)}</h2>
      <div class="grid">${slugs.map(s => shelfOf(boot, s)).filter(Boolean).map(bookCard).join("")}</div></section>`).join("")}</div></div>`;
  }

  /* ---- one book or collection ---- */
  function shelfPage(boot, slug, book, opts = {}) {
    const shelf = shelfOf(boot, slug);
    if (shelf.voices === "songs") return songs(boot, shelf, book);
    if (book.u.length === 1) return unitPage(boot, slug, book, book.u[0][0], opts);
    const tabs = book.c.length && isSeries(slug) ? `<div class="tabs2" role="group" aria-label="תצוגה">
        ${link(slug, "tab2" + (opts.courses ? "" : " on"), "לפי הספר", opts.courses ? "" : ' aria-current="true"')}
        ${link(slug + "/series", "tab2" + (opts.courses ? " on" : ""), "סדרות", opts.courses ? ' aria-current="true"' : "")}</div>` : "";
    return `<header class="shelf-head">${link("library", "back", `${icon("back")}<span>ספרייה</span>`)}
        <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(shelf.name)}</h1>${shelf.part ? `<p class="meta">${esc(shelf.part)}</p>` : ""}
        <p class="meta">${line([size(shelf), length(shelf.hours * 3600), one(book) ? langs(spokenIn(book, every(book))) : ""])}</p></div></div>
        <p class="lead">${esc(book.a || shelf.about)}</p>${noLessons(shelf, book, every(book), opts.lang)}</header>
      ${opts.week || ""}${book.f ? firstEvenings(shelf, book, opts.lang) : ""}${tabs}${opts.courses ? courses(shelf, book, opts.lang) : contents(shelf, book, opts)}`;
  }
  /* Evenings to begin with, each with the fact it was chosen for: scripts/content/start_here.json */
  function firstEvenings(shelf, book, lang) {
    const list = book.f.map(([id, why]) => ({ u: unitOf(book, id), why })).sort((a, b) => fits(book.s[b.u.sets[0]][1], lang) - fits(book.s[a.u.sets[0]][1], lang));
    return `<section aria-labelledby="f0"><h2 id="f0">התוועדויות שהוקלטו בשלמותן</h2><ul class="rows">${list.map(({ u, why }) => unitRow(shelf, book, u, why)).join("")}</ul></section>`;
  }
  const every = book => book.s.map((_, s) => s);
  const one = book => book.s.every(s => s[1] && s[1] === book.s[0][1]);      // one language on the whole shelf: said once, at the top

  /* The visitor chose a language, and there is nothing in it here, or almost nothing. Only what is known: some recordings are not marked. */
  function noLessons(shelf, book, sets, lang, scraps = []) {
    if (!lang || shelf.voices === "songs") return "";
    const bit = scraps.filter(s => fits(book.s[s][1], lang)).length;
    const has = sets.filter(s => fits(book.s[s][1], lang)), known = spokenIn(book, [...sets, ...scraps]), [lessons] = amountOf(book, sets);
    const word = shelf.voices === "parts" ? ["ההקלטה", "הקלטות"] : ["השיעור", "שיעורים"];
    const units = has.length && sets.length === book.s.length ? book.u.filter(u => has.some(s => u[4].includes(s))) : [];
    if (has.length && (!units.length || units.length > 3 || book.u.length < 12)) return "";
    const text = !units.length && bit ? `ב${LANG[lang]} יש כאן רק ${bit === 1 ? "קטע קצר" : "קטעים קצרים"}.` : units.length ? `ב${LANG[lang]} יש כאן רק ${pieces(shelf, amountOf(book, has)[0])}: ${units.map(u => link(`${shelf.slug}/${u[0]}`, "", esc(u[1]))).join(", ")}.`
      : !known ? `לא ידוע לנו באיזו שפה ${lessons === 1 ? word[0] : "ה" + word[1]} כאן.`
      : sets.some(s => !book.s[s][1]) ? `לא ידוע לנו על ${word[1]} ב${LANG[lang]} כאן.`
      : lessons === 1 ? `${word[0]} כאן ב${LANG[known]}.` : `כאן יש רק ${word[1]} ב${known.split(",").map(l => LANG[l]).join(" וב")}.`;
    return `<p class="hint no-lang">${text} ${link(`search?q=${encodeURIComponent(`שיעורים ב${LANG[lang]}`)}`, "", `לשיעורים ב${LANG[lang]}`)}</p>`;
  }


  /* What the rows of a volume are called */
  const MAAMAR = ["מאמר אחד", "מאמרים"], EVENING = ["התוועדות אחת", "התוועדויות"], SICHA = ["שיחה אחת", "שיחות"];
  const NOUNS = { melukat: MAAMAR, maamarim: MAAMAR, rashab: MAAMAR, rayatz: MAAMAR, "torah-or": MAAMAR, "likutei-torah": MAAMAR, "samech-vov": MAAMAR, "ayin-beis": MAAMAR,
    "derech-mitzvosecha": ["מצווה אחת", "מצוות"], "likutei-sichos": SICHA, "sefer-hasichos": SICHA, parsha: ["פרשה אחת", "פרשיות"], inyana: ["סעיף אחד", "סעיפים"], hadranim: ["הדרן אחד", "הדרנים"], chazaros: EVENING, farbrengens: EVENING };
  const PIECES = { parts: ["הקלטה אחת", "חלקים"], songs: ["ניגון אחד", "ניגונים"] };
  const pieces = (shelf, n) => count(n, ...(PIECES[shelf.voices] || ["שיעור אחד", "שיעורים"]));
  const size = shelf => (shelf.voices === "parts" ? count(shelf.units, ...EVENING) : pieces(shelf, shelf.lessons));
  const MIXED = /^(?:נאומי|סיפורי|הרצאות) /;               // speeches, stories, lectures: not every one of them is a farbrengen
  const ORDER = { farbrengens: "לפי חודש", chazaros: "לפי שנה", parsha: "לפי חומש" };
  const chapterWord = book => { const w = ["פרק", "סימן", "אגרת"].find(x => book.u.filter(u => u[1].startsWith(x + " ")).length > book.u.length * 0.7); return w && { פרק: "פרקים", סימן: "סימנים", אגרת: "אגרות" }[w]; };

  function contents(shelf, book, opts) {
    const chapters = book.v.length === 1 && chapterWord(book);
    const many = book.u.length > 45 && book.v.length > 2;
    const blocks = book.v.map(([name, list], v) => {
      if (!list.length && !opts.all) return "";
      const missing = (book.e.find(e => e[0] === v) || [0, []])[1];
      const rows = list.map(i => ({ p: book.u[i][7], html: unitRow(shelf, book, readUnit(book, i)) }));
      if (opts.all) for (const [p, title, note, number] of missing) rows.push({ p, html: `<li class="row none"><span class="row-main">${number ? `<span class="n">${esc(number)}</span>` : ""}<span class="row-text"><b>${esc(title)}</b><small>${line([note, "עדיין אין הקלטה"])}</small></span></span></li>` });
      rows.sort((a, b) => a.p - b.p);
      const body = chapters ? chapterGrid(shelf, book, list) : `<ul class="rows">${rows.map(r => r.html).join("")}</ul>`;
      if (!name || book.v.length === 1) return body;
      const total = `<small>${shelf.voices === "parts" && MIXED.test(name) ? count(new Set(list.flatMap(i => [...book.u[i][4], ...book.u[i][5]])).size, "הקלטה אחת", "הקלטות")
        : opts.all && missing.length ? `${list.length ? `${count(list.length, ...(NOUNS[shelf.slug] || ["נושא אחד", "נושאים"]))}, ועוד ${num(missing.length)}` : count(missing.length, ...(NOUNS[shelf.slug] || ["נושא אחד", "נושאים"]))} בלי הקלטה`
        : count(list.length, ...(NOUNS[shelf.slug] || ["נושא אחד", "נושאים"]))}</small>`;
      return many ? `<details class="vol" data-vol="${v}"${opts.open === v ? " open" : ""}><summary><h2>${esc(name)}</h2>${total}${icon("down")}</summary>${body}</details>`
        : `<section class="vol"><h2>${esc(name)}</h2>${body}</section>`;
    }).join("");
    const gaps = book.e.reduce((n, e) => n + e[1].length, 0);
    const noun = NOUNS[shelf.slug] || ["נושא אחד", "נושאים"], them = gaps === 1 ? (/אחת$/.test(noun[0]) ? "לה" : "לו") : /ות$/.test(noun[1]) ? "להן" : "להם";
    const toggle = gaps && !chapters ? `<p class="gaps"><button type="button" class="link" data-act="gaps" aria-pressed="${!!opts.all}">${opts.all ? "להציג רק את מה שיש לו הקלטה" : `להציג גם ${count(gaps, ...noun)} שעדיין אין ${them} הקלטה`}</button></p>`
      : gaps ? `<p class="hint gaps">עדיין אין הקלטה של ${[...new Set(book.e.flatMap(e => e[1]).map(([, title]) => esc(title.split(" — ")[0])))].join(" ושל ")}.</p>` : "";
    return `<div class="contents">${many && ORDER[shelf.slug] ? `<h2>${ORDER[shelf.slug]}</h2>` : ""}${blocks}</div>${toggle}`;
  }

  function unitRow(shelf, book, u, why = "") {
    const sets = wholeOnes(book, u.sets.length ? u.sets : u.wide), lessons = u.sets.reduce((n, s) => n + book.s[s][2].length, 0);
    const main = sets[0], takes = sets.length;
    const single = takes === 1 && book.s[main][2].length === 1;
    const note = shelf.slug === "melukat" ? "" : u.note;      // its note is when it was printed: on its own page
    const clip = shelf.voices === "parts" && u.sets.length && u.sets.every(s => scrapOf(book, u, s)) ? "קטע קצר" : "";      // an evening of which only a piece is left says so in the list too
    const info = clip ? [note.includes("קטע") ? "" : clip, note, time(book, main)] : single ? [note, time(book, main)]
      : shelf.voices === "topics" ? [note, pieces(shelf, lessons)]
      : takes > 1 ? [note, count(takes, "", "הקלטות")] : [note, pieces(shelf, book.s[main][2].length), time(book, main)];
    if (!one(book)) info.push(langs(spokenIn(book, [...sets, ...u.wide])));
    const text = `${u.number ? `<span class="n">${esc(u.number)}</span>` : ""}<span class="row-text">${why ? `<small class="why">${esc(why)}</small>` : ""}<b>${esc(u.title || "שיעורים נוספים")}</b><small>${line(info)}</small></span>`;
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

  /* A lesson that covers two chapters stands in both, and counts once: [lessons, their length in words] */
  function amountOf(book, sets) {
    const own = [...new Set(sets.flatMap(s => book.s[s][2]))], parts = own.flatMap(l => book.l[l][1]);
    return [own.length, length(parts.reduce((n, p) => n + p[1], 0), parts.some(p => !p[1]))];
  }
  /* "סדרות" are a book learned in order: Tanya and the hemsheichim. On the other shelves the maamarim that were taught one after
     another are a "מחזור": no tab and no list of them, only a small line inside the maamar and a line in the menu of a lesson. */
  const SERIES = new Set(["tanya", "shaar-hayichud", "igeres-hateshuvah", "igeres-hakodesh", "samech-vov", "ayin-beis", "rashab", "inyana"]);
  const isSeries = slug => SERIES.has(slug);
  const cycleAt = (book, set) => book.c.find(c => !c[6] && c[3].includes(set));
  function cycleLine(shelf, book, u, set) {
    const c = isSeries(shelf.slug) ? null : cycleAt(book, set);
    if (!c) return "";
    const here = book.u.findIndex(x => x[0] === u.id), after = c[4].slice(c[4].lastIndexOf(here) + 1).find(k => k !== here), next = after !== undefined && book.u[after];
    return `<p class="cycle">${next ? `<span>המאמר הבא במחזור: ${link(`${shelf.slug}/${next[0]}`, "", esc(next[1]))}</span>` : ""}${link(`${shelf.slug}/series/${c[0]}`, "", "לכל המחזור")}</p>`;
  }
  const seriesOf = book => book.c.filter(c => !c[6]);      // [6]: another address of a series that is in the list already
  function courses(shelf, book, lang) {
    const gaps = seriesOf(book).some(c => !/כל הספר$/.test(c[5] || c[1]) || /כמעט/.test(c[5] || c[1]));
    const all = seriesOf(book).map((c, i) => ({ c, name: c[1] || `סדרה ${i + 1}` })).sort((a, b) => fits(b.c[2], lang) - fits(a.c[2], lang));
    const row = ({ c: [id, , langList, sets, , range], name }, why = "") => {
      const [lessons, total] = amountOf(book, sets), spoken = langs(langList);
      return `<li class="row">${link(`${shelf.slug}/series/${id}`, "row-main", `<span class="row-text">${why ? `<small class="why">${esc(why)}</small>` : ""}<b>${esc(name)}</b>
        <small>${line([name.includes(spoken) ? "" : spoken, range, count(lessons, "שיעור אחד", "שיעורים"), total])}</small></span>`)}
        <button type="button" class="disc" data-play-course="${id}" data-slug="${shelf.slug}" aria-label="השמעת הסדרה: ${esc(name)}">${icon("play")}</button></li>`;
    };
    const first = all.length > 6 ? firstCourses(shelf, book, all, lang) : [], rest = all.filter(x => !first.some(([y]) => y === x));
    const ask = ["yi", "he"].every(l => all.some(x => fits(x.c[2], l))) ? `<div class="ask-lang"><span>יש כאן סדרות באידיש ובעברית:</span>${chips("lang", lang || "", LANGS)}</div>` : "";
    return `<p class="hint">שיעורים מאותה סדרה, לפי סדר הספר.${gaps ? " בחלק מהסדרות יש דילוגים." : ""}</p>${ask}`
      + (first.length ? `<section aria-labelledby="c0"><h2 id="c0">לבחירה מהירה</h2><ul class="rows">${first.map(([x, why]) => row(x, why)).join("")}</ul></section>
        <section aria-labelledby="c1"><h2 id="c1">${count(rest.length, "עוד סדרה אחת", "סדרות").replace(/^(?=\d)/, "עוד ")}</h2><ul class="rows">${rest.map(x => row(x)).join("")}</ul></section>`
        : `<ul class="rows">${all.map(x => row(x)).join("")}</ul>`);
  }
  /* The rest stay open below them, so that Back from a series returns to its row.
     The series offered first, each with its reason: the one that covers most, one in the other language, one of short lessons, one that takes less time */
  function firstCourses(shelf, book, all, lang) {
    const own = lang ? all.filter(x => fits(x.c[2], lang)) : [], pool = (own.length > 2 ? own : all).map(x => {
      const lessons = [...new Set(x.c[3].flatMap(s => book.s[s][2]))], parts = lessons.flatMap(l => book.l[l][1]);
      return Object.assign(x, { d: parts.reduce((n, p) => n + p[1], 0), n: lessons.length, known: parts.every(p => p[1]), units: +(/^(\d+) /.exec(x.c[5])?.[1] || new Set(x.c[4]).size), whole: /כל הספר/.test(x.c[1] + x.c[5]) });
    });
    const big = [...pool].sort((a, b) => b.units - a.units || b.d - a.d)[0], near = pool.filter(x => x !== big && x.known && x.units >= big.units * 0.8), chosen = [];
    const add = (x, why) => { if (x && chosen.length < 4 && !chosen.some(([y]) => y === x)) chosen.push([x, why]); };
    add(big, big.whole ? (/כמעט/.test(big.c[1] + big.c[5]) ? "כמעט כל הספר" : "כל הספר") : `הכי הרבה ${(NOUNS[shelf.slug] || [])[1] || chapterWord(book) || "נושאים"}${own.length > 2 ? " בשפה שבחרתם" : ""}`);
    const minutes = x => Math.round(x.d / x.n / 60), short = near.filter(x => minutes(x) <= 35).sort((a, b) => minutes(a) - minutes(b))[0];
    for (const l of ["he", "yi"]) if (!own.length && !fits(big.c[2], l)) add(pool.filter(x => fits(x.c[2], l)).sort((a, b) => b.units - a.units)[0], `ב${LANG[l]}`);
    add(short, short && `בשיעורים קצרים, בערך ${minutes(short)} דק׳ כל אחד`);
    const less = near.filter(x => x !== short && x.d < big.d * 0.75).sort((a, b) => a.d - b.d)[0];
    add(less, "קצרה יותר");
    for (const x of own) if (own.length > 2 && chosen.length < 3) add(x, "");
    return chosen.length > 1 ? chosen : [];
  }

  /* The lessons of a series in order, each one once: a lesson on two chapters stands on both their pages, and in the series where it begins. k: the chapter */
  function courseLessons(book, course) {
    const done = new Set();
    return course[3].flatMap((set, k) => book.s[set][2].map((l, at) => ({ set, k, at, l }))).filter(x => !done.has(x.l) && done.add(x.l));
  }
  /* Rows numbered by the series. The page of a chapter has numbers of its own. */
  function courseRow(shelf, book, course, { set, k, at, l }, n) {
    const [own, parts] = book.l[l], u = readUnit(book, course[4][k]), further = course[3].flatMap((s, j) => (j > k && book.s[s][2].includes(l) ? [j] : []));
    const titles = further.map(j => book.u[course[4][j]][1]), on = titles.filter((t, i) => further[i] === k + 1 + i);      // the chapters straight after this one
    const goes = !titles.length ? "" : !/^(?:פרק|סימן|סעיף|אגרת|הקדמת) /.test(titles[0]) ? `כולל גם: ${titles.join(", ")}` : on.length > 1 ? `ממשיך עד ${on[on.length - 1]}` : `ממשיך ל${titles[0]}`;
    const place = `data-slug="${shelf.slug}" data-unit="${u.id}" data-course="${course[0]}" data-at="${at}"`, d = length(parts.reduce((t, p) => t + p[1], 0), parts.some(p => !p[1]));
    return `<li class="row" data-track="${esc(parts[0][2])}"><button type="button" class="row-main" data-play-set="${set}" ${place}>
        <span class="n"><i>${n}</i><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <span class="row-text"><b>שיעור ${n}</b><small>${line([d ? `<span class="time">${esc(d)}</span>` : "", screen(parts), esc(own), esc(goes)], true)}</small></span>${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-set="${set}" ${place} aria-label="אפשרויות: שיעור ${n}">${icon("dots")}</button></li>`;
  }

  function coursePage(boot, slug, book, id) {
    const shelf = shelfOf(boot, slug), at = book.c.findIndex(c => c[0] === id);
    if (at < 0) return "";
    const [, title, langList, sets, units, range] = book.c[at], all = courseLessons(book, book.c[at]);
    const [lessons, total] = amountOf(book, sets), name = title || `סדרה ${at + 1}`;
    // Under each chapter the lessons that begin there. For one that began earlier: its number, which also plays it.
    const chapterOf = (s, k) => {
      const rows = all.map((x, i) => (x.k === k ? courseRow(shelf, book, book.c[at], x, i + 1) : "")).join("");
      const before = all.map((x, i) => [x, i + 1]).filter(([x]) => x.k !== k && book.s[s][2].includes(x.l)).map(([x, n]) => `<button type="button" class="link" data-play-set="${x.set}" data-at="${x.at}" data-slug="${slug}" data-unit="${book.u[units[x.k]][0]}" data-course="${id}">שיעור ${n}</button>`);
      return (before.length ? `<p class="hint">נלמד ${rows ? "גם " : ""}ב${before.slice(0, -1).join(", ב")}${before.length > 1 ? " וב" : ""}${before[before.length - 1]}.</p>` : "") + (rows ? `<ol class="rows lessons">${rows}</ol>` : "");
    };
    return `<header class="unit-head">${isSeries(slug) ? link(slug + "/series", "back", `${icon("back")}<span>${esc(shelf.name)}, סדרות</span>`) : link(slug, "back", `${icon("back")}<span>${esc(shelf.name)}</span>`)}
        <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(name)}</h1><p class="lead">${line([shelf.name, name.includes(langs(langList)) ? "" : langs(langList), range, count(lessons, "שיעור אחד", "שיעורים"), total])}</p></div></div>
        <div class="actions"><button type="button" class="play-big" data-play-course="${id}" data-slug="${slug}">${icon("play")}<span>${isSeries(slug) ? "השמעת הסדרה" : "השמעת המחזור"}</span></button></div></header>
      ${sets.map((s, k) => { const names = book.u.filter(x => x[4].includes(s) || x[5].includes(s)).map(x => x[1]);
        return `<section class="take"><h2>${esc(names.length > 3 ? `${names[0]} עד ${names[names.length - 1]}` : names.join(" · "))}</h2>${chapterOf(s, k)}</section>`; }).join("")}`;
  }

  /* ---- one chapter, maamar or farbrengen ---- */
  const lessonRows = (...of) => `<ol class="rows lessons">${rowsOf(...of)}</ol>`;
  function rowsOf(shelf, book, u, set, course = "", more = [], before = 0) {
    return book.s[set][2].map((l, at) => {
      const parts = book.l[l][1], id = parts[0][2], topic = lessonTopic(shelf, book, u, set, at), d = length(parts.reduce((n, p) => n + p[1], 0), parts.some(p => !p[1]));
      return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-set="${set}" data-at="${at}" data-slug="${shelf.slug}" data-unit="${u.id}"${course ? ` data-course="${course}"` : ""}>
        <span class="n"><i>${before + at + 1}</i><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <span class="row-text"><b>${esc(lessonName(shelf, book, u, set, at))}</b><small>${line([d ? `<span class="time">${esc(d)}</span>` : "", screen(parts), ...more.map(esc), esc(topic)], true)}</small></span>${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${set}" data-at="${at}" aria-label="אפשרויות: ${esc(lessonName(shelf, book, u, set, at))}">${icon("dots")}</button></li>`;
    }).join("");
  }

  /* The recordings offered first: at most three, each with the reason it was chosen. The big button plays the first. */
  function picks(shelf, book, order) {
    const all = order.map(s => ({ s, d: seconds(book, s), langs: book.s[s][1].split(",").filter(Boolean), course: book.c.find(c => c[3].includes(s)) }));
    const known = all.filter(x => x.d && !partial(book, x.s)), first = all[0], both = twoLanguages(book, order), chosen = [[first, isSeries(shelf.slug) ? series(first.course) : ""]];
    // "the longest" and "the shortest" are said only when the lengths are known, and "the shortest" only when that saves real time
    const longest = known.find(x => all.every(y => y === x || y.d < x.d - 60)), least = known.length === all.length ? Math.min(...known.map(x => x.d)) : 0;
    const shortest = known.filter(x => x.d >= 300).reduce((x, y) => (y.d < x.d ? y : x), first), brief = shortest.d === least ? "הקצרה ביותר" : "קצרה יותר";
    const brisk = x => x.d <= 90 * 60 && x.d <= Math.max(...all.map(y => y.d)) * 0.9 && !/המלאה/.test(book.s[x.s][0]);
    const add = (x, why) => { if (x && chosen.length < 3 && !chosen.some(([y]) => y === x)) chosen.push([x, why]); };
    if (!chosen[0][1]) {
      const minutes = book.s[first.s][2].map(l => Math.ceil(book.l[l][1].reduce((n, p) => n + p[1], 0) / 60)), most = Math.max(...minutes);
      chosen[0][1] = first === longest && first.d > least ? (shelf.voices === "lessons" && minutes.length > 1 && !/לגירסא/.test(book.s[first.s][0]) ? "הארוכה והמפורטת ביותר" : /לגירסא/.test(book.s[first.s][0]) ? "" : "הארוכה ביותר") : first.d === least && brisk(first) ? "הקצרה ביותר"
        : minutes.length > 4 && Math.min(...minutes) && most <= 20 ? `בשיעורים קצרים, עד ${most} דק׳ כל אחד` : "";
    }
    if (both && first.langs.length) {
      const other = first.langs.includes("he") ? "yi" : "he";
      add(all.find(x => x.langs.includes(other) && !x.langs.some(l => first.langs.includes(l))), `ב${LANG[other]}`);
    }
    if (shortest.d <= first.d * 0.9 && brisk(shortest) && !partial(book, shortest.s)) add(shortest, brief);
    add(longest, longest && /לגירסא/.test(book.s[longest.s][0]) ? "" : "הארוכה ביותר");
    for (const x of all) if (x.course && isSeries(shelf.slug)) add(x, series(x.course));
    for (const x of all) if (all.length <= 3) add(x, "");
    return chosen.map(([x, why]) => [x.s, why]);
  }
  /* Under "don't know what to choose": when the first recording is long, one lesson for somebody who only wants a taste */
  function taste(shelf, book, u, order, lang, offered) {
    if (shelf.voices !== "lessons" || seconds(book, order[0]) <= 75 * 60) return "";
    const [best] = order.filter(s => book.s[s][2].length === 1 && !partial(book, s) && fits(book.s[s][1], lang) >= (lang ? 1 : 0) && !/סיכום|חלקית/.test(book.s[s][0]))
      .map(s => [s, seconds(book, s)]).filter(([, d]) => d >= 20 * 60 && d <= 40 * 60).sort((a, b) => a[1] - b[1]);
    if (!best || offered.some(([s]) => s === best[0])) return "";      // it stands below with its own row
    const spoken = langs(book.s[best[0]][1]);
    return `<p class="hint">שיעור קצר: <button type="button" class="link" data-play-set="${best[0]}" data-at="0" data-slug="${shelf.slug}" data-unit="${u.id}">${spoken ? `שיעור אחד ב${spoken}` : "שיעור אחד"}, ${length(best[1])}</button></p>`;
  }
  /* Which chapters a series covers is told on its own page: here it does not help to choose */
  const series = course => (!course ? "" : /כל הספר$/.test(course[5] || course[1]) ? `חלק מסדרה על ${/כמעט/.test(course[5] || course[1]) ? "כמעט " : ""}כל הספר` : "חלק מסדרה");
  const twoLanguages = (book, sets) => ["yi", "he"].every(l => sets.some(s => book.s[s][1].split(",").includes(l)));
  const askLanguage = (book, sets, lang) => (twoLanguages(book, sets) ? `<div class="ask-lang"><span>יש כאן שיעורים באידיש ובעברית:</span>${chips("lang", lang || "", LANGS)}</div>` : "");

  function unitPage(boot, slug, book, id, opts = {}) {
    const shelf = shelfOf(boot, slug), u = unitOf(book, id);
    if (!u) return "";
    const all = orderSets(book, u.sets, opts.lang), order = wholeOnes(book, all), scraps = all.filter(s => !order.includes(s)), main = order[0], alone = book.u.length === 1;
    const [back, backName, came] = opts.back || [slug, shelf.name], title = u.title || shelf.name;
    const top = `<header class="unit-head">${alone ? link("library", "back", `${icon("back")}<span>ספרייה</span>`) : link(back, "back", `${icon("back")}<span>${esc(backName)}</span>`, came ? " data-back" : "")}
      <div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(title)}</h1>
        <p class="lead">${line(alone ? [shelf.part] : [...place(shelf, u), shelf.part && !u.volume ? shelf.part : ""])}</p>${u.note ? `<p class="meta">${line(slug === "melukat" ? [saidIn(u), printedIn(u)] : [u.note])}</p>` : ""}</div></div>
      ${alone ? `<p class="lead">${esc(book.a || shelf.about)}</p>` : ""}
      <div class="actions"><button type="button" class="play-big" data-play-unit="${u.id}" data-slug="${slug}">${icon("play")}<span>השמעה</span></button>
        <button type="button" class="round" data-act="share-unit" data-slug="${slug}" data-unit="${u.id}" aria-label="שיתוף">${icon("share")}</button></div></header>`;
    const none = noLessons(shelf, book, [...order, ...u.wide], opts.lang, scraps);
    if (shelf.voices === "topics") return top + askLanguage(book, order, opts.lang) + none + topicList(shelf, book, u, all);
    let body = "";
    if (order.length === 1) {
      const [name, langList, , topic] = book.s[main];
      const single = book.s[main][2].length === 1;          // one lesson: its row says everything, without a heading of its own
      body = single ? `<section class="take" aria-labelledby="t0"><h2 id="t0" class="sr">${shelf.voices === "parts" ? "ההקלטה" : "השיעור"}</h2>${lessonRows(shelf, book, u, main, "", [PLAIN.test(name) ? "" : name, name.includes(langs(langList)) && !PLAIN.test(name) ? "" : langs(langList), topic].filter(Boolean))}${cycleLine(shelf, book, u, main)}</section>`
        : `<section class="take" aria-labelledby="t0">${name || topic || langList ? takeHead(shelf, book, u, main) : '<h2 id="t0" class="sr">שיעורים</h2>'}${lessonRows(shelf, book, u, main)}${cycleLine(shelf, book, u, main)}</section>`;
    } else if (order.length) {
      const apart = shelf.voices === "parts" && nights(book, order), first = apart ? order.map(s => [s, ""]) : picks(shelf, book, order), rest = order.filter(s => !first.some(([x]) => x === s));
      body = `<section class="takes" aria-labelledby="t0"><h2 id="t0">${count(order.length, "", apart ? "הקלטות מימי החג" : shelf.voices === "parts" && !/לא ידוע|לא זוה/.test(`${u.title} ${u.note}`) ? "הקלטות של אותה התוועדות" : "הקלטות לבחירה")}</h2>
        ${apart ? '<p class="hint">לפי סדר הימים.</p>' : ""}${taste(shelf, book, u, order, opts.lang, first)}${askLanguage(book, order, opts.lang)}
        ${first.map(([s, why]) => takeFold(shelf, book, u, s, opts.open === s, why)).join("")}
        ${rest.length ? `<details class="vol more-takes"${rest.includes(opts.open) ? " open" : ""}><summary><h3>${count(rest.length, "עוד הקלטה אחת", "הקלטות").replace(/^(?=\d)/, "עוד ")}</h3>${icon("down")}</summary>${rest.map(s => takeFold(shelf, book, u, s, opts.open === s)).join("")}</details>` : ""}</section>`;
    }
    if (scraps.length) body += `<section class="takes scraps"><details class="vol"${scraps.includes(opts.open) ? " open" : ""}><summary><h2>קטעים קצרים</h2><small>${count(scraps.length, "הקלטה אחת", "הקלטות")}</small>${icon("down")}</summary>${scraps.map(s => takeFold(shelf, book, u, s, opts.open === s)).join("")}</details></section>`;
    const wide = u.wide.length ? `<section class="takes" aria-labelledby="wide"><h2 id="wide">שיעורים על כמה סימנים יחד</h2><p class="hint">בהקלטות האלה נלמדו כמה סימנים ברצף, ואולי גם ${esc(u.title)}.</p>
        ${u.wide.map(s => takeFold(shelf, book, u, s, opts.open === s)).join("")}</section>` : "";
    return top + none + body + wide + around(shelf, book, u);
  }
  const PLAIN = /^(?:שיעור|הקלטה|הקלטת ההתוועדות|הקלטת החזרה)?(?: באידיש| בעברית| באנגלית)?$/;      // the name of a recording that says nothing beside its folder and language


  /* What the name of the recording ("9 שיעורים באידיש") does not say already */
  const takeFacts = (shelf, book, u, s) => {
    const name = setName(book, u, s), [, spoken, lessons] = book.s[s];
    return line([langs(spoken), lessons.length === 1 || scrapOf(book, u, s) ? "" : pieces(shelf, lessons.length), time(book, s), lessons.length === 1 ? screen(book.l[lessons[0]][1]) : ""].filter(x => x && !name.includes(x)));
  };
  function takeHead(shelf, book, u, s) {
    return `<h2 id="t0" class="take-title">${esc(setName(book, u, s))}</h2><p class="take-meta">${takeFacts(shelf, book, u, s)}</p>${book.s[s][3] ? `<p class="take-meta">${esc(book.s[s][3])}</p>` : ""}`;
  }
  function takeFold(shelf, book, u, s, open, why = "") {
    const name = setName(book, u, s), own = book.s[s][2].length === 1 ? subject(book.l[book.s[s][2][0]][0]) : "", titled = own && !name.includes(own) && !u.title.includes(own);      // a lesson with a title of its own is called by it
    const play = `data-play-set="${s}" data-at="0" data-slug="${shelf.slug}" data-unit="${u.id}"`;
    const text = `<span class="row-text">${why ? `<small class="why">${esc(why)}</small>` : ""}<b>${esc(titled ? own : name)}</b><small>${[titled ? esc(name) : "", takeFacts(shelf, book, u, s)].filter(Boolean).join(" · ")}</small></span>`;
    if (book.s[s][2].length === 1) {
      const id = book.l[book.s[s][2][0]][1][0][2];
      return `<div class="fold one row" data-track="${esc(id)}"><button type="button" class="row-main" ${play}>${text}${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${s}" data-at="0" aria-label="אפשרויות: ${esc(name)}">${icon("dots")}</button></div>${cycleLine(shelf, book, u, s)}`;
    }
    return `<div class="fold${why ? " tall" : ""}"><details data-set="${s}"${open ? " open" : ""}><summary>${text}${icon("down")}</summary>${lessonRows(shelf, book, u, s)}${cycleLine(shelf, book, u, s)}</details>
      <button type="button" class="disc" ${play} aria-label="השמעה: ${esc(name)}">${icon("play")}</button></div>`;
  }

  /* Parsha, days of the year and topics: every lesson stands on its own, so there is one flat list */
  function topicList(shelf, book, u, order) {
    const plainName = /^(שיעור( קצר)?|\d+ שיעורים)$/;        // says nothing beside the name of the lesson
    return `<ul class="rows">${order.flatMap(s => book.s[s][2].map((l, at) => {
      const [own, parts] = book.l[l], id = parts[0][2], lessons = book.s[s][2].length;
      const name = own || (lessons > 1 ? `${u.title}, שיעור ${at + 1}` : u.title || shelf.name);
      return `<li class="row" data-track="${esc(id)}"><button type="button" class="row-main" data-play-set="${s}" data-at="${at}" data-slug="${shelf.slug}" data-unit="${u.id}"><span class="row-text"><b>${esc(name)}</b><small>${line([langs(book.s[s][1]), plainName.test(book.s[s][0]) ? "" : book.s[s][0].split(", ").filter(x => !name.includes(x)).join(", "), length(parts.reduce((n, p) => n + p[1], 0)), screen(parts)])}</small></span>${sign}</button>
        <button type="button" class="dots" data-act="lesson" data-slug="${shelf.slug}" data-unit="${u.id}" data-set="${s}" data-at="${at}" aria-label="אפשרויות: ${esc(name)}">${icon("dots")}</button></li>`;
    })).join("")}</ul>` + elsewhere(shelf, book, u) + around(shelf, book, u);
  }

  /* The same parsha or day in other collections. The list is made by scripts/views/related.js */
  function elsewhere(shelf, book, u) {
    const groups = book.x?.[u.id];
    if (!groups) return "";
    return `<section class="elsewhere" aria-labelledby="else"><h2 id="else">עוד על ${shelf.slug === "parsha" ? "פרשת " : ""}${esc(u.title.replace(/ \(.*\)$/, ""))}</h2>${groups.map(([slug, name, rows]) => `<details class="vol"${rows.length < 5 ? " open" : ""}>
      <summary><h3>${esc(name)}</h3><small>${count(rows.length, ...NOUNS[slug])}</small>${icon("down")}</summary><ul class="rows">${rows.map(([id, title, note]) => `<li class="row">${link(`${slug}/${id}`, "row-main", `<span class="row-text"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span>`)}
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

  /* Two nights of a holiday are not two recordings of one evening */
  const wordsOf = (book, s) => (book.s[s][2].length === 1 ? book.l[book.s[s][2][0]][0] : ""), nightOf = (book, s) => { const m = /(ליל|יום) ([א-ת])׳ ד|שבת חול המועד/.exec(wordsOf(book, s)); return !m ? 0 : m[2] ? (m[2].charCodeAt(0) - 1487) * 2 + (m[1] === "יום") : 50; };
  const nights = (book, sets) => new Set(sets.map(s => nightOf(book, s)).filter(Boolean)).size > 1;
  function orderSets(book, sets, lang) {
    const list = sorted(book, sets, lang), begins = list.findIndex(s => /^תחילת/.test(wordsOf(book, s))), ends = list.findIndex(s => /^סוף/.test(wordsOf(book, s)));
    if (nights(book, list)) return list.sort((a, b) => scrap(book, sets, a) - scrap(book, sets, b) || (nightOf(book, a) || 99) - (nightOf(book, b) || 99));
    if (ends >= 0 && begins > ends) list.splice(ends, 0, ...list.splice(begins, 1));      // the beginning before the end
    return list;
  }
  const sorted = (book, sets, lang) => [...sets].sort((a, b) => scrap(book, sets, a) - scrap(book, sets, b) || (lang ? fits(book.s[b][1], lang) - fits(book.s[a][1], lang) : 0) || tubeOnly(book, a) - tubeOnly(book, b));

  /* The melodies that have a name, and after them the others, closed (extra): songPage in scripts/views/compose.js */
  function songs(boot, shelf, book) {
    const all = book.u.map((_, i) => readUnit(book, i)), named = all.filter(u => !u.extra), rest = all.filter(u => u.extra);
    const inNames = u => book.s[u.sets[0]][2].every(l => book.l[l][0].includes(u.title.replace(/^ניגוני /, "")));      // "ניגון קול דודי לאדמו״ר הזקן" says its source already
    let n = 0;
    return `<header class="shelf-head">${link("library", "back", `${icon("back")}<span>ספרייה</span>`)}<div class="shelf-id">${cover(shelf, "md")}<div><h1 tabindex="-1">${esc(shelf.name)}</h1>
      <p class="meta">${line([size(shelf), length(shelf.hours * 3600)])}</p></div></div><p class="lead">${esc(book.a || shelf.about)}</p>
      <div class="actions"><button type="button" class="play-big" data-play-shelf="${shelf.slug}">${icon("play")}<span>השמעה ברצף</span></button></div></header>
      <section class="take"><h2>ניגונים ששמם ידוע</h2><ol class="rows lessons">${named.map(u => { const from = n; n += book.s[u.sets[0]][2].length; return rowsOf(shelf, book, u, u.sets[0], "", inNames(u) ? [] : [u.title], from); }).join("")}</ol></section>
      <div class="contents"><h2>עוד ניגונים, לפי מקור</h2>${rest.map(u => `<details class="vol"><summary><h3>${esc(u.title.replace(/, עוד ניגונים$/, ""))}</h3><small>${pieces(shelf, book.s[u.sets[0]][2].length)}</small>${icon("down")}</summary>${lessonRows(shelf, book, u, u.sets[0])}</details>`).join("")}</div>`;
  }

  /* What the page is called, for the browser tab, link previews and search engines */
  function meta(boot, slug, book, id, series) {
    const shelf = shelfOf(boot, slug), u = id && unitOf(book, id), name = `${shelf.name}${shelf.part ? ` (${shelf.part})` : ""}`;
    const songs = shelf.voices === "songs", words = songs ? ["ניגון אחד", "ניגונים"] : shelf.voices === "parts" ? ["הקלטה אחת", "חלקים"] : ["שיעור אחד", "שיעורים"];
    const amount = (sets, whose) => {
      if (shelf.voices === "parts" && sets.length > 1) return `${sets.length} הקלטות${whose} (${langs([...new Set(sets.flatMap(s => book.s[s][1].split(",")))].join(",")) || "להאזנה"}).`;      // several recordings of one evening are not added up
      const [lessons, total] = amountOf(book, sets), spoken = [...new Set(sets.flatMap(s => book.s[s][1].split(",")))].join(",");
      return `${count(lessons, ...words)}${whose} (${facts([total, langs(spoken)]) || "להאזנה"}).`;
    };
    if (series) {
      const at = book.c.findIndex(c => c[0] === series), course = book.c[at];
      if (!course) return { title: `סדרות, ${shelf.name}`, about: `${name}: ${count(seriesOf(book).length, "סדרה אחת", "סדרות")} של שיעורים מאת ר׳ יואל כהן, לפי סדר הספר.` };
      const [, title, , sets, , range] = course;
      return { title: `${title || `סדרה ${at + 1}`}, ${shelf.name}`, about: `${facts([name, range])}. ${amount(sets, " של ר׳ יואל כהן")}` };
    }
    if (!u) return { title: name, about: `${book.a || `${shelf.about}.`} ${count(shelf.lessons, ...words)}${songs ? "" : shelf.voices === "parts" ? " מפי ר׳ יואל כהן" : " של ר׳ יואל כהן"} להאזנה.` };
    // The same name may appear in several years or volumes
    const twin = book.u.some(x => x[1] === u.title && x[0] !== u.id), more = twin && (book.u.some(x => x[1] === u.title && x[8] !== u.vol) ? u.volume : u.note);
    const title = `${u.title}${more ? (/^ת[א-ת]*״[א-ת]$/.test(more) ? " " : ", ") + more : ""}`;
    const sets = u.sets.length ? u.sets : u.wide;
    const topics = [...new Set(sets.flatMap(s => [book.s[s][3], ...book.s[s][2].map(l => book.l[l][0])]))].filter(t => t && t !== u.title).slice(0, 3).join(", ");
    return { title: u.title && u.title !== shelf.name ? `${title}, ${shelf.name}` : shelf.name,
      about: `${facts([u.note || topics ? "" : u.title, shelf.name, u.volume, u.note])}. ${amount(sets, songs ? "" : shelf.voices === "parts" ? " מפי ר׳ יואל כהן" : " של ר׳ יואל כהן")}${topics ? ` ${topics}.` : ""}` };
  }
  /* Above the book, when the visitor asked for a page of it that is not there */
  /* The link of a recording that turned out to be another speaker's (scripts/content/not_reb_yoel.json) */
  const NOT_HIS = () => head("ההקלטה הוסרה", "התברר שהדובר בה אינו ר׳ יואל, ולכן היא אינה באוצר.") + `<p>${link("library", "btn", "לספרייה")} ${link("search", "btn ghost", "לחיפוש")}</p>`;
  const MOVED = '<p class="moved" role="status">העמוד הועבר. זו הרשימה המעודכנת:</p>';

  return { LANG, NOUNS, esc, icon, num, length, clock, count, shelfOf, unitOf, readUnit, seconds, setName, lessonName, lessonTopic, track, cover, chips, LANGS, link, setHref, langs, facts, line, head,
    home, homeLang, starters, library, shelfPage, coursePage, courseLessons, unitPage, orderSets, isScrap, isSeries, cycleAt, subject, wholeOnes, meta, fits, fullTitle, placeOf, holds, MOVED, NOT_HIS };
});
