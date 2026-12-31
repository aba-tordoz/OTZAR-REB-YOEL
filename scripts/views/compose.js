/* From filed recordings to what a visitor sees: units with clear names, recording sets and lessons. */
"use strict";
const crypto = require("crypto");
const T = require("./tree.js");
const E = require("./edits.js");
const O = require("./order.js");
const S = require("./sets.js");
const N = require("./naming.js");
const K = require("./takes.js");
const { poolOf } = require("./shelves.js");
const { MONTH_ORD, CHUMASH_ORD, drillSortKey, EN_COLLATOR, bookNumberLabel } = require("./hebrew.js");

const shortId = s => BigInt("0x" + crypto.createHash("sha1").update(s).digest("hex").slice(0, 12)).toString(36).slice(0, 7);

/* One spelling everywhere: תשמ"ג -> תשמ״ג, ר' -> ר׳, "X - Y" -> "X — Y", "X - תשמ״ג" -> "X (תשמ״ג)" */
function nice(s) {
  return String(s || "")
    .replace(/["”“](?=[א-ת])|(?<=[א-ת,.!?׳'])["”“]/g, "״").replace(/([א-ת])['’‘](?=$|[^A-Za-z])/g, "$1׳")
    .replace(/פינחס/g, "פנחס").replace(/תשד״מ/g, "תשמ״ד").replace(/^([^()]*\S) - (ת[א-ת]{1,3}״[א-ת])$/, "$1 ($2)").replace(/ - /g, " — ")
    .replace(/(עמ׳ [א-ת]+)([א-ת])(?![א-ת״׳])/g, "$1״$2")
    .replace(/\s+/g, " ").replace(/\s+([,.:;!?])/g, "$1").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

/* Abbreviations of the printed book that a newcomer cannot read, written in full */
const IN_FULL = [["ש״פ נצו״י", "שבת פרשת נצבים־וילך"], ["ושמ״ע", "ושמיני עצרת"], ["שמע״צ ושמח״ת", "שמיני עצרת ושמחת תורה"], ["בתוך בנ״י", "בתוך בני ישראל"], ["יו״ט של ר״ה", "יום טוב של ראש השנה"],
  ["שהאתדל״ע", "שהאתערותא דלעילא"], ["האתדל״ת", "האתערותא דלתתא"]];
function full(shelf, name) {
  const text = IN_FULL.reduce((s, [short, long]) => s.replace(short, long), name);
  return shelf.slug === "torah-or" ? text.replace(/ · (?=[א-ת]{1,3}, [א-ד]$)/, " · דף ") : text;      // the page of the maamar in the book
}

function common(list) {
  const m = new Map();
  for (const v of list) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0] || ["", 0];
}

const PLACE = { "שיעורי טלפון": "שיעורים בטלפון", "התוועדות חסידים": "", "כינוס השלוחים": "כינוס השלוחים", 'ירושלים (בנייני האומה)': "בנייני האומה, ירושלים" };

/* Where, when, in which language: the facts that tell two recordings of one maamar apart. */
function facts(set) {
  const n = set.items.length;
  const [year, yn] = common(set.items.map(i => i.sy));
  const [placeRaw, pn] = common(set.items.map(i => i.loc));
  const place = PLACE[placeRaw] ?? placeRaw;
  const langs = new Map();
  for (const i of set.items) for (const l of i.l || []) langs.set(l, (langs.get(l) || 0) + 1);
  const top = [...langs].filter(([, c]) => c >= n / 4).map(([l]) => l);
  const names = set.items.map(i => `${i.t} ${i.sub || ""} ${i.ser || ""} ${i.gid || ""}`);
  const kind = names.every(s => /סיכום|קיצור/.test(s)) ? "סיכום"
    : names.every(s => /לגירסא|ligirsa/i.test(s)) ? "לימוד לגירסא"
    : names.every(s => /לעיונא/.test(s)) ? "לימוד בעיון" : "";
  return { year: yn > n / 2 ? nice(year) : "", place: pn > n / 2 ? nice(place) : "", langs: top, kind };
}

/* The volumes and folders of a shelf, with the recordings that belong in each */
function foldersOf(shelf, items, content) {
  const pool = poolOf(shelf, items), names = content.units?.[shelf.slug] || {};
  return O.arrange(shelf, E.place(shelf, shelf.raw ? T.bookTree(shelf.raw, pool) : T.shelfTree(pool, shelf.volumeOf, shelf.unitOf), items, names), content);
}

function composeShelf(shelf, vols, clusters, content) {
  const names = content.units?.[shelf.slug] || {};
  const out = [];
  for (const vol of vols) {
    const units = [], tapes = vol.units.filter(u => O.undated(ownName(names, vol, u), u));
    for (const u of vol.units) {
      const from = u.from || vol.raw, own = ownName(names, vol, u);
      const label = tapes.includes(u) ? undatedName(vol, tapes.indexOf(u) + 1, tapes.length) : numberedName(shelf, own.to || u.label);
      const base = { tracks: u.tracks, id: shortId(`${shelf.slug}|${from}|${u.label}`), raw: u.label, title: full(shelf, nice(label)), note: full(shelf, nice(own.note || u.note || (!tapes.includes(u) ? "" : /^תש/.test(vol.raw) ? "התאריך לא ידוע" : "השנה והתאריך לא ידועים"))), number: u.number, extra: u.extra };
      if (!u.tracks.length && !u.range.length) { units.push({ ...base, sets: [], wide: [] }); continue; }
      const sets = shelf.voices === "songs"
        ? [oneSet(u.tracks, clusters, content)] : S.unitSets(u.tracks, clusters);
      sets.sort((a, b) => brief(a) - brief(b));               // short summaries after the full lessons
      const have = new Set(sets.map(s => s.key));
      const wide = S.unitSets(u.range, clusters).filter(s => !have.has(s.key));
      const unit = { ...base, sets: sets.map(s => composeSet(s, u, vol, shelf, content)), wide: wide.map(s => composeSet(s, u, vol, shelf, content)) };
      if (shelf.voices === "topics") unit.sets = K.joinParts(unit.sets, clusters.of);
      if (shelf.voices === "parts" && !u.extra) {
        if (!/לא זוהו/.test(unit.title)) unit.sets = unit.sets.map(K.withoutCrumbs);
        unit.sets = K.gatherClips(unit.sets).sort((a, b) => b.d - a.d);      // the fullest recording first
        const places = new Set(unit.sets.map(s => s.place).filter(Boolean)), [place] = places;
        if (!unit.note && places.size === 1 && !unit.title.includes(place)) unit.note = place;
      }
      if (shelf.voices === "lessons" || !shelf.voices) for (const key of ["sets", "wide"]) unit[key] = K.withoutPieces(unit[key]);
      for (const key of ["sets", "wide"]) if (shelf.voices !== "songs") unit[key].sort((a, b) => K.scrap(a, unit[key]) - K.scrap(b, unit[key]) || K.tubeOnly(a) - K.tubeOnly(b) || (K.scrap(a, unit[key]) ? b.d - a.d : 0));
      units.push(unit);
    }
    out.push({ name: nice(vol.name), raw: vol.raw, extra: vol.extra, units: shelf.voices === "songs" ? songPage(units) : units });
  }
  K.nameShelf(shelf, out, list => facts({ items: list }), nice);
  const wrong = K.check(shelf, out);
  if (wrong.length) throw new Error(`${wrong.length} recordings cannot be told apart by their name:\n${wrong.slice(0, 20).join("\n")}`);
  return out;
}

const ownName = (names, vol, u) => names[`${u.from || vol.raw}|${u.label}`] || {};
const undatedName = (vol, n, of) => `התוועדות${/^תש/.test(vol.raw) ? ` מ${vol.raw}` : ""}${of > 1 ? `, מס׳ ${n}` : ""}`;

/* Several maamarim of one name in a parsha: "אני לדודי (2)" -> "אני לדודי, המאמר השני" */
const NTH = ["", "הראשון", "השני", "השלישי", "הרביעי", "החמישי", "השישי", "השביעי", "השמיני", "התשיעי", "העשירי"];
function numberedName(shelf, label) {
  const m = shelf.raw && /^(.*?) \((\d{1,2})\)$/.exec(label), nth = m && NTH[+m[2]];
  if (!nth) return label;
  return /(?:^|· )ביאור$/.test(m[1]) ? m[1].replace(/ביאור$/, `הביאור ${nth}`) : `${m[1]}, ${/ביאור/.test(m[1]) ? nth : `המאמר ${nth}`}`;
}

const brief = s => (s.items.every(i => /סיכום|קיצור/.test(`${i.t} ${i.ser || ""}`)) ? 1 : 0);

function oneSet(tracks, clusters, content) {
  const best = new Map();                                  // one row per song, not per copy
  for (const it of tracks) { const c = clusters.of(it); if (!best.has(c) || (best.get(c).dupOf && !it.dupOf)) best.set(c, it); }
  const title = it => content.lessons?.[it.id];           // "הרצאה ד׳ — חלק 4": titles checked by hand say the order
  const titled = [...best.values()].every(title);
  const list = [...best.values()].sort((a, b) => (titled ? N.NATURAL.compare(title(a), title(b)) : (a.ord || 0) - (b.ord || 0) || N.NATURAL.compare(a.t, b.t)));
  const lessons = list.map(it => ({ parts: [{ it, p: N.parsePart(it), spare: [] }], d: it.d || 0 }));
  return { key: "all", items: list, lessons, clusters: new Set(list.map(clusters.of)), d: lessons.reduce((n, l) => n + l.d, 0), absorbed: [] };
}

function composeSet(s, u, vol, shelf, content) {
  const f = facts(s);
  const many = s.lessons.length > 1;
  const topics = s.lessons.map(l => lessonTopic(l, u, vol, shelf, content));
  if (shelf.voices === "songs") return { key: s.key, title: "", ...f, d: s.d, items: s.items, absorbed: s.absorbed, lessons: songs(s.lessons, topics), topic: "" };
  const same = many && shelf.voices !== "topics" && new Set(topics).size === 1;     // on a topic shelf every lesson has a name of its own
  return {
    key: s.key, also: s.also, title: "", ...f, d: s.d, items: s.items, absorbed: s.absorbed,
    lessons: s.lessons.map((l, i) => ({ ...l, topic: same ? "" : topics[i] })),
    topic: same ? topics[0] : "",
  };
}

function lessonTopic(lesson, u, vol, shelf, content) {
  const it = lesson.parts[0].it;
  const fixed = content.lessons?.[it.id];
  if (fixed !== undefined) return nice(fixed);
  if (shelf.voices === "songs") return songName(it);
  const context = shelf.raw ? [u.label, vol.raw, shelf.raw, it.sec || "", it.ma || "", it.v || "", ...(it.mas || [])] : [u.label, vol.raw, it.sy || "", it.loc || ""];
  const raw = N.topicOf(it.t, context);
  if (!raw) return "";
  if (shelf.raw && !u.extra) {
    const known = content.topics?.[raw];
    if (known !== undefined) return nice(known);
    return "";
  }
  if (N.likeness(raw, u.label) >= 0.8 && raw.length < u.label.length * 1.4) return "";
  return nice(raw.replace(/\s*[-–—]\s*\d+$/, ""));
}

const SONG_WORDS = [["לאדמוה״ז", "לאדמו״ר הזקן"], ["אדמוה״ז", "אדמו״ר הזקן"], ["אדמוה״א", "אדמו״ר האמצעי"], ["לשויו״ט", "לשבת ויום טוב"], ["לחסידי צ״צ", "לחסידי אדמו״ר הצמח צדק"], ["רקוד", "ריקוד"], ["אלוקנו", "אלוקינו"], ["״אשרנו״", "״אשרינו״"], ["שמחה התוועדות", "שמחה והתוועדות"]];
const SONG_NAMES = { "ניגון שמחה (ניגון שמחת תורה ניקאלאיעוו)": "ניגון שמחת תורה מניקאלאיעוו", "ניגון לשבת ויום טוב — ניגון הכנה — ניגון הרש״ב": "ניגון הכנה של אדמו״ר הרש״ב", "אשרינו — שמחה": "אשרינו, ניגון שמחה",
  "ניגון מיוחס לר׳ אליהו-חיים אלטהויז, מתחיל כשאמיל": "ניגון מיוחס לר׳ אליהו־חיים אלטהויז" };      // what the last words mean is not known: search finds them (open_questions.md, 37)
function songName(it) {
  const name = nice(it.t.replace(/\s*[-–—]\s*#?\d+\s*$/, "").replace(/\s*\((?:\d+)\)\s*$/, ""));
  const full = SONG_WORDS.reduce((s, [short, long]) => s.replace(new RegExp(`(^|[ (])${short}(?=$|[ )])`), `$1${long}`), name);
  return SONG_NAMES[full] || full;
}

/* "ניגון ד׳ בבות 1..4" is one nigun in four recordings; "ניגון שמחה 1..8" are eight different ones. */
const letter = n => { const s = nice(bookNumberLabel(n)); return s.length > 1 ? s : s + "׳"; };
const SONG_KIND = /^ניגון (?:שמחה|שמחת תורה|ריקוד|התוועדות|יחידות|לשבת|קלימאוויטש|שלא זוהה)|^ניגוני /;
function songs(lessons, names) {
  const out = [];
  for (const name of new Set(names)) {
    const list = lessons.filter((_, i) => names[i] === name);
    if (SONG_KIND.test(name)) list.forEach((l, i) => out.push({ ...l, topic: list.length > 1 ? `${name}${/^ניגוני/.test(name) ? `, מס׳ ${i + 1}` : ` ${letter(i + 1)}`}` : name }));
    else out.push({ ...list[0], parts: list.flatMap(l => l.parts), d: list.reduce((n, l) => n + l.d, 0), topic: list.length > 1 ? `${name} (${list.length} הקלטות)` : name });
  }
  return out;
}
/* The page of the melodies opens with those that have a name of their own. The others, "ניגון שמחה ד׳", stand after them in one closed group for each source (extra). */
const NAMELESS = /^ניגון (?:שמחה|שמחת תורה|ריקוד|התוועדות(?! \()|יחידות|לשבת|קלימאוויטש|שלא זוהה|ישן|מיוחס|[לם]?ר׳|מר׳)|^ניגוני /;
const SOURCES = ["הבעש״ט ותלמידיו", "אדמו״ר הזקן", "אדמו״ר הצמח צדק וחסידיו", "אדמו״ר מהר״ש וחסידיו", "חסידי אדמו״ר הרש״ב", "ניגונים שהרבי לימד אותם", "חסידי אדמו״ר הזקן", "חסידי אדמו״ר האמצעי", "ר׳ הלל פאריטשער",
  "ניקאלאיעוו", "קלימאוויטש", "ניגונים מיוחדים לחגים", "שבת ויום טוב", "התוועדות", "שמחה וריקוד", "חסידים", "חב״ד", "נוסח ימים נוראים", "ניגונים שונים"];
function songPage(units) {
  const place = u => { const i = SOURCES.indexOf(u.title.replace(/^ניגוני /, "")); return i < 0 ? SOURCES.length : i; };
  const half = (u, named) => {
    const [set] = u.sets, city = /מעיר (\S+)$/.exec(u.raw)?.[1];      // the city is in the heading, and not in every name
    const lessons = set.lessons.filter(l => !NAMELESS.test(l.topic) === named).map(l => ({ ...l, topic: city ? l.topic.replace(` מ${city}`, "") : l.topic })).sort((a, b) => (a.d < 60) - (b.d < 60));      // a clip of a few seconds last
    return lessons.length ? [{ ...u, sets: [{ ...set, lessons, d: lessons.reduce((n, l) => n + l.d, 0) }], extra: named ? 0 : 1, ...(lessons.length === set.lessons.length ? {} : named ? { id: shortId(`${u.id}|names`) } : { title: `${u.title}, עוד ניגונים` }) }] : [];
  };
  const sorted = [...units].sort((a, b) => place(a) - place(b));
  return [...sorted.flatMap(u => half(u, true)), ...sorted.flatMap(u => half(u, false))];
}

module.exports = { foldersOf, composeShelf, nice, shortId, facts };
