#!/usr/bin/env node
/* Turns the item store (data/chunks) into the small files the site loads.
     data/boot.js          shelves, counts, home page, calendar
     data/books/<slug>.js  one shelf: contents, recordings, lessons and where they play from
     data/more/<slug>.js   source titles, source pages and spare copies (loaded only when needed)
     data/find.js          search index (loaded when the search page opens)
     data/ids/<n>.js       recording id -> shelf and lesson, for shared links and saved lessons
     data/old.js           addresses of the previous version of the site, and addresses that moved since
     data/drive.txt        Google Drive files that api/stream.js may pass on
     index.html, sw.js     the home page itself, and the version of every file
   Run by build_site_data.py. Can also run alone:  node scripts/build_views.js */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { loadItems } = require("./views/load.js");
const { withoutOthers } = require("./views/others.js");
const E = require("./views/edits.js");
const { SHELVES, ABOUT, REBBES, GROUPS } = require("./views/shelves.js");
const { foldersOf, composeShelf, nice, shortId } = require("./views/compose.js");
const { buildClusters, joinSameFiles } = require("./views/sets.js");
const { load: loadContent } = require("./views/content.js");
const { homePage, firstEvenings, dayNote } = require("./views/home.js");
const { scrap } = require("./views/takes.js");
const { related, relatedDays } = require("./views/related.js");
const { normSearchText, speller, englishKey } = require("../js/text.js");
const { addressMap } = require("./views/old.js");
const WORDS = require("./content/search_words.json");
const V = require("../js/views.js");
const { spell } = speller(WORDS);

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data");
const SITE = "https://otzar-reb-yoel.vercel.app";
const ASSETS = ["js/early.js", "styles.css", "js/text.js", "js/views.js", "js/player.js", "js/app.js", "js/search.js", "js/about.js", "config.js", "data/boot.js"];
const ID_FILES = 16;

// First letter of a stored address -> where it plays from. js/player.js holds the same list.
const HOSTS = [
  ["h", "https://media.heichalapp.com/"],
  ["r", "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev/"],
  ["l", "https://us-east-1.linodeobjects.com/"],
  ["a", "https://anchor.fm/"],
  ["m", "https://merkazanash.com/"],
  ["w", "https://www.merkazanash.com/"],
  ["c", "https://video.chasidut.net/"],
  ["p", "http://video.chasidut.net/"],
];

/* The printed indexes shorten these words; somebody who does not know them cannot read them */
const SHORT = [[/מטו״מ/g, "מטות־מסעי"], [/ליל ויום ([א-ת]׳) פ׳ /g, "ליל ויום $1 פרשת "], [/עש״ק/g, "ערב שבת"], [/ש״פ/g, "שבת פרשת"], [/מבה״ח/g, "מברכים החודש"], [/אדר״ח/g, "א׳ דראש חודש"], [/דחה״ש/g, "דחג השבועות"], [/דחה״ס/g, "דחג הסוכות"], [/שמע״צ/g, "שמיני עצרת"], [/דר״ה/g, "דראש השנה"], [/(^|[ ו])ר״ה/g, "$1ראש השנה"], [/(^|[ ו])ר״ח/g, "$1ראש חודש"], [/לש״ש/g, "לשם שמים"]];
const inFull = title => SHORT.reduce((t, [from, to]) => t.replace(from, to), title);

function address(it) {
  if (it.au || (it.vi && !it.vi.startsWith("yt:"))) {
    const url = it.au || it.vi;
    const host = HOSTS.find(([, base]) => url.startsWith(base));
    return host ? host[0] + url.slice(host[1].length) : "u" + url;
  }
  if (it.dr) {                                             // https://drive.google.com/file/d/<id>/preview?resourcekey=<key>
    const [, id, key] = /\/d\/([\w-]+)(?:.*[?&]resourcekey=([\w-]+))?/.exec(it.dr) || [];
    if (!id) throw new Error(`${it.id}: unreadable Drive address ${it.dr}`);
    return "d" + id + (key ? "|" + key : "");
  }
  if (it.vi) return "y" + it.vi.slice(3);
  return "";
}
const rank = it => (it.au ? 0 : it.vi && !it.vi.startsWith("yt:") ? 1 : it.dr ? 2 : it.vi ? 3 : 9);
const close = (a, b) => !a.d || !b.d || Math.abs(a.d - b.d) <= Math.max(20, a.d * 0.03);
const apart = (a, b) => (a.d && b.d ? Math.abs(a.d - b.d) : 0);
const js = v => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");
const idFile = id => { let n = 0; for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 65521; return n % ID_FILES; };

function build() {
  const { items, ...others } = withoutOthers(loadItems(ROOT));
  const content = loadContent();
  const clusters = buildClusters(items, content.same);
  E.apply(items, clusters, E.load());
  const folders = new Map(SHELVES.map(s => [s.slug, foldersOf(s, items, content)]));
  const twins = SHELVES.reduce((n, s) => n + (s.voices === "songs" ? 0 : joinSameFiles(folders.get(s.slug), clusters)), 0);
  const sizes = {};
  const write = (file, text) => {
    const full = path.join(DATA, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
    sizes[file] = Buffer.byteLength(text);
  };
  for (const dir of ["books", "more", "ids"]) fs.rmSync(path.join(DATA, dir), { recursive: true, force: true });

  const where = new Map();                       // recording id -> [shelf, lesson, part]
  const shelves = [];
  const books = new Map();
  const plainWords = list => (list || []).map(s => normSearchText(s, true));
  const find = { u: [], l: [], v: [], books: SHELVES.map(s => plainWords(WORDS.books[s.slug])), short: WORDS.short, signed: WORDS.signed, phrases: WORDS.phrases, weekly: WORDS.weekly, whole: WORDS.whole, same: WORDS.same.map(plainWords),
    c: [], by: { he: [], yi: [] }, names: [], rebbes: REBBES.map(r => plainWords([r.name, ...WORDS.rebbes[r.name]])), numbers: spoken(WORDS.numbers), english: spoken(WORDS.english) };
  const labelOf = new Map(START.map(l => [l.id, l.note]));
  const oldCats = {}, labels = [];
  const report = { units: 0, sets: 0, lessons: 0, empty: 0 };
  const distinct = new Map();                    // every recording once, however many copies it has

  SHELVES.forEach((shelf, shelfIndex) => {
    const vols = composeShelf(shelf, folders.get(shelf.slug), clusters, content);
    if (shelf.slug === "moadim") for (const vol of vols) for (const u of vol.units) u.note ||= dayNote(vol.name, u.title);
    const book = { a: ABOUT[shelf.slug], v: [], u: [], s: [], l: [], c: [], e: [] };
    const more = {};
    const lessonAt = new Map(), setAt = new Map(), courses = new Map(), found = new Set(), filed = new Map();
    let seconds = 0;

    const putLesson = lesson => {
      const key = lesson.parts.map(p => p.it.id).join("+") + "|" + lesson.topic;
      if (lessonAt.has(key)) return lessonAt.get(key);
      const parts = lesson.parts.map(({ it, spare }) => {
        const group = clusters.members.get(clusters.of(it)) || [it];
        const copies = [it, ...spare, ...group.filter(x => x !== it && !spare.includes(x) && close(it, x))]
          .filter(x => rank(x) < 9).sort((a, b) => rank(a) - rank(b) || (a === it ? -1 : b === it ? 1 : apart(a, it) - apart(b, it)));
        const main = copies[0] || it;
        more[it.id] = [nice(it.t), it.ot && it.ot !== it.t ? it.ot : "", it.src, it.pg || "", copies.slice(1, 4).map(address), nice(it.sub || "")];
        const video = copies.find(x => x.vi && x !== main);
        return [address(main), Math.round(main.d || it.d || 0), it.id, ...(video ? [address({ vi: video.vi })] : [])];
      });
      const index = book.l.length;
      book.l.push([lesson.topic, parts]);
      lessonAt.set(key, index);
      lesson.parts.forEach(({ it, spare }, p) => {
        for (const x of [it, ...spare]) if (!where.has(x.id)) where.set(x.id, [shelf.slug, index, p]);
      });
      seconds += lesson.d;
      for (const { it } of lesson.parts) distinct.set(clusters.of(it), it.d || 0);
      return index;
    };

    const putSet = (set, unitIndex) => {
      const lessons = set.lessons.map(putLesson);
      const key = set.key + "|" + lessons.join(",");
      if (setAt.has(key)) return setAt.get(key);
      const index = book.s.length;
      book.s.push([set.title, set.langs.join(","), lessons, set.topic, set.year ? nice(set.year) : "", nice(set.place)]);
      setAt.set(key, index);
      for (const course of set.courses || []) {
        if (!courses.has(course.key)) courses.set(course.key, { ...course, sets: [], units: [] });
        const c = courses.get(course.key);
        c.sets.push(index);
        c.units.push(unitIndex);
      }
      return index;
    };

    vols.forEach((vol, volIndex) => {
      const list = [], empties = [];
      vol.units.forEach((u, position) => {
        if (!u.sets.length && !u.wide.length) { empties.push([position, u.title, u.note, u.number || ""]); report.empty++; return; }
        const index = book.u.length;
        for (const x of u.tracks || []) filed.set(x.id, (filed.get(x.id) || new Set()).add(index));
        book.u.push(null);
        const sets = u.sets.map(s => putSet(s, index));
        const wide = u.wide.map(s => putSet(s, index));
        book.u[index] = [u.id, u.title, u.note, u.number || "", sets, wide, u.extra ? 1 : 0, position, volIndex];
        list.push(index);

        labels.push([shelf.slug, vol.raw, u.raw, index]);
        indexUnit(find, shelf, shelfIndex, vol, u, index, book, sets, found, labelOf);
      });
      book.v.push([vol.name, list]);
      if (vol.name && vols.length > 1) find.v.push([shelfIndex, volIndex, vol.name, new Set(list.flatMap(i => [...book.u[i][4], ...book.u[i][5]]).flatMap(s => book.s[s][2])).size]);
      if (empties.length) book.e.push([volIndex, empties.map(([p, title, ...more]) => [p, inFull(title), ...more])]);
    });

    // a copy that was folded into a fuller recording still answers to its old link
    const homes = new Map();                                 // lesson -> the folders it stands in
    book.u.forEach((u, i) => [...u[4], ...u[5]].forEach(s => book.s[s][2].forEach(l => homes.set(l, [...homes.get(l) || [], i]))));
    for (const it of items) {
      if (where.has(it.id) || it.cat !== (shelf.cat || "ספרים")) continue;
      const group = clusters.members.get(clusters.of(it)) || [];
      const best = list => {                                 // of these one in the folder it was filed in, and then the nearest in length: a group may also hold a piece of the recording
        const all = list.filter(x => where.get(x.id)?.[0] === shelf.slug), own = all.filter(x => homes.get(where.get(x.id)[1])?.some(u => filed.get(it.id)?.has(u)));
        const here = own.length ? own : all;
        return here.filter(x => close(it, x)).sort((a, b) => apart(a, it) - apart(b, it))[0] || here[0];
      };
      // proven to be the same file, then what the sources call a copy of it, and only then the wider group
      const twin = best(clusters.twins.get(it) || []) || best(group.filter(x => clusters.first(x) === clusters.first(it))) || best(group);
      if (twin) where.set(it.id, where.get(twin.id));
    }

    const courseRow = (key, c) => [shortId(shelf.slug + key), c.title, c.langs.join(","), c.sets, c.units, c.range];
    for (const [key, c] of courses) book.c.push(courseRow(key, c));
    book.c.sort((a, b) => b[4].length - a[4].length);
    const seriesOf = [...book.c];
    for (const c of courses.values()) for (const key of c.also) book.c.push([...courseRow(key, c), 1]);      // the old address of a second copy: not listed
    const lessonsOf = list => new Set(list.flatMap(s => book.s[s][2])).size, speaks = (s, lang) => book.s[s][1].split(",").includes(lang);
    for (const [id, title, langs, list, , range] of seriesOf) if (langs) find.c.push([shelfIndex, id, title, langs, range, lessonsOf(list)]);
    for (const lang of ["he", "yi"]) {                     // what a book has in one language, counted as its own page counts
      const n = shelf.voices === "parts" ? book.u.filter(u => u[4].some(s => speaks(s, lang))).length : lessonsOf(book.s.map((_, s) => s).filter(s => speaks(s, lang)));
      if (n) find.by[lang].push([shelfIndex, n]);
    }

    write(`books/${shelf.slug}.js`, `OTZAR.book(${js(shelf.slug)},${js(book)})`);
    write(`more/${shelf.slug}.js`, `OTZAR.more(${js(shelf.slug)},${js(more)})`);
    books.set(shelf.slug, book);
    oldCats[`${shelf.cat || "ספרים"}|${shelf.rebbe || ""}|${shelf.raw || ""}`] ??= shelf.slug;
    shelves.push([shelf.slug, shelf.name, shelf.part, shelf.about, shelf.cover, REBBES.findIndex(r => r.raw === shelf.rebbe),
      book.u.length, book.l.length, Math.round(seconds / 3600), shelf.voices || "lessons"]);
    report.units += book.u.length;
    report.sets += book.s.length;
    report.lessons += book.l.length;
  });

  books.get("parsha").x = related(books);
  books.get("moadim").x = relatedDays(books);
  books.get("farbrengens").f = firstEvenings(books.get("farbrengens"));
  for (const slug of ["parsha", "moadim", "farbrengens"]) write(`books/${slug}.js`, `OTZAR.book(${js(slug)},${js(books.get(slug))})`);

  for (const it of items) {                                // a corrected copy opens where its twin was placed
    if (where.has(it.id)) continue;
    const twin = (clusters.members.get(clusters.of(it)) || []).find(x => where.has(x.id));
    if (twin) where.set(it.id, where.get(twin.id));
  }
  for (const [it, { to, start }] of clusters.quarters) if (to && where.has(to)) where.set(it.id, [...where.get(to), start]);      // a quarter of a tape opens at its own minute in the whole lesson
  const lost = items.filter(it => !where.has(it.id));
  if (lost.length) throw new Error(`${lost.length} recordings have no place on the site, first: ${lost[0].id} ${lost[0].t}`);

  const idRows = Array.from({ length: ID_FILES }, () => []);
  for (const [id, [slug, lesson, part, start]] of where) {
    idRows[idFile(id)].push(`${id} ${SHELVES.findIndex(s => s.slug === slug)} ${lesson}${part || start ? " " + part : ""}${start ? " " + start : ""}`);
  }
  for (const id of others.gone.keys()) idRows[idFile(id)].push(`${id} -`);      // the link says why it is not here
  idRows.forEach((rows, n) => write(`ids/${n}.js`, `OTZAR.ids(${n},${js(rows.sort().join("\n"))})`));
  for (const [page, names] of Object.entries(WORDS.names)) {
    const [slug, title] = page.split("|"), row = find.u.findIndex(u => SHELVES[u[0]].slug === slug && normSearchText(u[3], true) === normSearchText(title, true));
    if (row < 0) throw new Error(`search_words.json: there is no page "${title}" in ${slug}. If it was renamed, write its new name under "names"`);
    find.names.push([row, plainWords(names)]);
  }
  // Ideas of Chassidus and the chapters that teach them
  find.ideas = WORDS.ideas.map(([names, pages]) => [plainWords(names), pages.map(page => {
    const [slug, title] = page.split("|"), row = find.u.findIndex(u => SHELVES[u[0]].slug === slug && normSearchText(u[3], true) === normSearchText(title, true));
    if (row < 0) throw new Error(`search_words.json: there is no page "${title}" in ${slug}, named under "ideas"`);
    return row;
  })]);
  write("find.js", `OTZAR.find(${js(find)})`);
  const { dates, moved } = addresses(books, where);
  const old = addressMap(items, oldCats, where, books, labels);
  for (const [name, address] of others.names) old.topics[name] = "/" + address;
  for (const [shelf, name, address] of others.old) old[shelf][name] = address;
  write("old.js", `OTZAR.old(${js({ cat: oldCats, u: old, moved, gone: others.addresses })})`);

  write("drive.txt", [...new Set(items.filter(it => it.dr).map(it => address(it.au || it.vi ? { dr: it.dr } : it).slice(1).split("|")[0]))].sort().join("\n"));

  const boot = {
    shelves, rebbes: REBBES.map(r => [r.name, r.about]), groups: GROUPS,
    recordings: distinct.size, hours: Math.round([...distinct.values()].reduce((a, b) => a + b, 0) / 3600),
    ...homePage(books, content, shortId),
  };
  const version = stamp(boot);
  sitemap(dates);
  console.log(`BUILT site files v=${version}: ${report.units} folders, ${report.sets} recordings, ${report.lessons} lessons; ${boot.recordings} different recordings, ${boot.hours} hours; `
    + `${report.empty} printed entries without a recording; ${twins} recordings saved twice were joined. boot ${kb(fs.statSync(path.join(DATA, "boot.js")).size)}, find ${kb(sizes["find.js"])}, old ${kb(sizes["old.js"])}, `
    + `books ${kb(sum(sizes, "books/"))}, more ${kb(sum(sizes, "more/"))}, ids ${kb(sum(sizes, "ids/"))}`);
  return { items, where, books, boot, find, report, version };
}

// Words of source file names that would only fill the index
const DULL = /^(?:[#|›—–&+*]*\d{0,3}|[א-ת]|[a-z]{1,2}\d*|\d+[a-zא-ת]|צד|חלק|חלקים|שיעור|שיעורים|שיעורי|סדרה|סדרת|מספר|יואל|כהן|כהאן|הרב|של|לא|מסודר|אייפוד|פודקאסט|מאגר|ספרים|אדמור|זיע|הזקן|חזרה|מהתוועדות|אידיש|עברית|yiddish|hebrew|yoel|reb|rabbi|kahn|cohen|the|with|from|and|for|voice\d*|phone|mp3|wma|wav|part|side|tape|disc|track|drive|google|copy|audio|nb\d+)$/;

const START = require("./content/start_here.json").lessons;
const spoken = list => Object.fromEntries(Object.entries(list).flatMap(([to, names]) => names.split(", ").map(name => [/[a-z]/.test(name) ? englishKey(name.split(" ")) : normSearchText(name, true), to])));

/* Search: every folder, and every lesson whose own name says more than its folder does. */
function indexUnit(find, shelf, shelfIndex, vol, u, unitIndex, book, sets, found, labelOf) {
  const words = s => normSearchText(spell(s)).split(" ").filter(Boolean);
  const base = new Set([u.title, u.note, vol.name, shelf.name, shelf.part].flatMap(words));
  const extra = [...new Set([u.raw, vol.raw, (shelf.raw || "").replace(" וקונטרס אחרון", "")].flatMap(words))].filter(w => !base.has(w));
  const whole = u.sets.filter(s => !scrap(s, u.sets)), shown = whole.length ? whole : u.sets;      // what the folder's own page counts
  const minutes = Math.round(u.sets.reduce((n, s) => n + s.d, 0) / 60);
  const list = key => [...new Set(u.sets.map(s => s[key]).filter(Boolean))].map(nice).join(",");
  const row = find.u.length;
  find.u.push([shelfIndex, unitIndex, u.id, u.title, u.note, vol.name, u.sets.reduce((n, s) => n + s.lessons.length, 0), minutes,
    extra.join(" "), [...new Set(shown.flatMap(s => s.langs))].join(","), list("year"), list("place"), shown.length || u.wide.length, firstIn(book, sets)]);
  for (const w of extra) base.add(w);
  const seen = new Set();                                   // source words shared by a whole recording are indexed once
  u.sets.forEach((s, i) => s.lessons.forEach((l, k) => {
    const lesson = book.s[sets[i]][2][k];
    if (found.has(lesson)) return;
    found.add(lesson);
    const own = [...new Set(l.parts.flatMap(({ it }) => [it.t, it.ot || "", it.sec || "", it.ma || ""]).flatMap(words))]
      .filter(w => !base.has(w) && !DULL.test(w));
    const topic = V.subject(l.topic), topicWords = new Set(words(l.topic));
    const text = own.filter(w => !topicWords.has(w)).join(" ");
    const label = labelOf.get(l.parts[0].it.id) || "";        // the words the home page uses for it
    if (!topic && (!text || seen.has(text))) return;
    seen.add(text);
    find.l.push([row, lesson, l.parts[0].it.id, topic, s.lessons.length > 1 ? k + 1 : 0, Math.round(l.d / 60), s.langs.join(","), text, ...(label && !words(label).every(w => base.has(w) && u.title.includes(label)) ? [label] : [])]);
  }));
}
/* Where a folder begins in Hebrew or in Yiddish, when its first recording is in the other language */
function firstIn(book, sets) {
  const out = {};
  for (const lang of ["he", "yi"]) {
    const at = V.wholeOnes(book, sets).findIndex(s => book.s[s][1].split(",").includes(lang));      // scraps stand last
    if (at > 0) out[lang] = sets[at];
  }
  return Object.keys(out).length ? out : 0;
}

/* The address of a folder is made from its name, so a renamed folder gets a new address. The ledger remembers every
   address the site ever had with one recording that was there: the old address leads to where that recording is now.
   It also remembers when each page last changed, for the sitemap. */
function addresses(books, where) {
  const file = path.join(__dirname, "content", "addresses.json"), today = new Date().toISOString().slice(0, 10);
  const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const dates = new Map([["", ""], ["library", ""]]), moved = {};
  for (const [slug, book] of books) {
    let latest = "";
    for (const u of book.u) {
      const sets = [...u[4], ...u[5]].map(s => book.s[s]), key = `${slug}/${u[0]}`;
      const v = versionOf(js([u.slice(1, 4), book.v[u[8]][0], sets.map(s => [s[0], s[1], s.slice(3), s[2].map(l => book.l[l])])]));
      if (ledger[key]?.[1] !== v) ledger[key] = [book.l[sets[0][2][0]][1][0][2], v, today];
      if (book.u.length > 1) dates.set(key, ledger[key][2]);
      if (ledger[key][2] > latest) latest = ledger[key][2];
    }
    dates.set(slug, latest);
    if (latest > dates.get("")) dates.set("", latest).set("library", latest);
  }
  for (const [key, [id]] of Object.entries(ledger)) {
    const [from, unit] = key.split("/");
    if (books.get(from)?.u.some(u => u[0] === unit) || !where.has(id)) continue;
    const [slug, lesson] = where.get(id), book = books.get(slug), holds = row => u => u[row].some(s => book.s[s][2].includes(lesson));
    moved[key] = `${slug}/${(book.u.find(holds(4)) || book.u.find(holds(5)))[0]}`;
  }
  fs.writeFileSync(file, "{\n" + Object.keys(ledger).sort().map(k => `${js(k)}:${js(ledger[k])}`).join(",\n") + "\n}\n");
  return { dates, moved };
}

/* Every file has a version of its own in its address, so a correction makes a returning phone download only what
   changed. A data file also says its version inside: js/app.js notices when the site was updated under an open page. */
const versionOf = text => crypto.createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex").slice(0, 8);

function stamp(data) {
  const read = file => fs.readFileSync(path.join(ROOT, file), "utf8"), save = (file, text) => fs.writeFileSync(path.join(ROOT, file), text);
  const files = {};
  for (const file of ASSETS) if (!file.startsWith("data/")) files[file] = versionOf(read(file));
  for (const dir of ["data", "data/books", "data/ids", "data/more"]) {
    for (const name of fs.readdirSync(path.join(ROOT, dir)).filter(n => n.endsWith(".js") && n !== "boot.js").sort()) {
      const file = `${dir}/${name}`, text = read(file).replace(/^OTZAR\.v='\w+';/, "");
      files[file] = versionOf(text);
      save(file, `OTZAR.v='${files[file]}';${text}`);
    }
  }
  V.setHref(route => "/" + route);
  const page = read("index.html").replace(/\?v=[\w-]+/g, "").replace(/<!--page-->[^]*?<!--\/page-->/, () => `<!--page-->${V.home(data)}<!--/page-->`);
  const v = versionOf(js([files, data]) + page + read("manifest.webmanifest"));
  const boot = `window.OTZAR_BOOT=${js({ v, ...data, files })};`;
  save("data/boot.js", boot);
  files["data/boot.js"] = versionOf(boot);
  save("index.html", page.replace(/(["'])([\w/]+\.(?:js|css))\1/g, (all, quote, file) => (files[file] ? `${quote}${file}?v=${files[file]}${quote}` : all)));
  save("sw.js", read("sw.js").replace(/const FILES = \{[^}]*\}/, `const FILES = ${js(files)}`));
  return v;
}

const kb = n => `${Math.round((n || 0) / 1024)} KB`;
const sum = (sizes, prefix) => Object.entries(sizes).filter(([f]) => f.startsWith(prefix)).reduce((n, [, s]) => n + s, 0);

function sitemap(dates) {
  const rows = [...dates].map(([p, date]) => `  <url><loc>${SITE}/${p}</loc><lastmod>${date}</lastmod></url>\n`).join("");
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}</urlset>\n`);
}

if (require.main === module) build();
module.exports = { build, stamp, HOSTS, ASSETS, idFile };
