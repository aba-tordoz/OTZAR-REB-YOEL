/* Names for the recordings of one folder, composed only from facts and only as much as a visitor needs
   to choose between them: place, year, language, kind, number of lessons, length.
   Also: series of a book, lessons that were cut into parts, and rows of the topic shelves. */
"use strict";
const { TRUST_ORD, agree, source, tail } = require("./sets.js");
const { length, NOUNS, isScrap, subject, isSeries } = require("../../js/views.js");

const IN = { yi: "באידיש", he: "בעברית", en: "באנגלית" };
const ORDINAL = ["", "", "נוספת", "שלישית", "רביעית", "חמישית", "שישית", "שביעית", "שמינית", "תשיעית", "עשירית"];
const PHONE = "שיעורים בטלפון";
const CLIP = 5 * 60;
/* One cycle on Melukat that the sources call "Ligirsa" stands in seven folders: Drive has one for each volume, and R2 holds second
   copies of the same files (equal names and lengths). It is one cycle, and the addresses of the seven lead to it. */
const LIGIRSA = "cycle|לגירסא", ONE = new Map(["gd_lig_(Milukat 3-Ligirsa)", "gd_lig_(Milukat 4-Ligirsa)", "gd_lig_(Milukat 5-Ligirsa)", "r2_4f53bb", "r2_0d3ae6", "r2_48ff6b", "r2_08cf01"].map(k => [k, LIGIRSA]));
const cycleOf = key => ONE.get(key) || key;
/* Folders of a disk that mix different teachings of a maamar (takes 1, 4 and 6 of one): nobody taught them one after the other */
const MIXED = new Set(["r2_688e8e", "r2_b92793", "r2_042179"]);
const asCycle = name => name.replace("הסדרה הארוכה", "המחזור הארוך").replace("הסדרה הבינונית", "המחזור הבינוני").replace("הסדרה הקצרה", "המחזור הקצר").replace("סדרת ", "מחזור ").replace(/^סדרה/, "מחזור");
const spoken = t => t.langs.map(l => IN[l]).join(" ו");
const by = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const text = (...parts) => parts.filter(Boolean).join(", ");
const longest = list => [...list].sort((a, b) => b.d - a.d);
/* Every recording is clearly longer than the next one */
const partial = t => t.lessons?.some(l => l.parts.some(p => !p.it.d)) || t.list?.some(partial);      // some of its lengths are not known
const tubeOnly = t => !!t.lessons && t.lessons.every(l => l.parts.every(({ it }) => !it.au && !it.dr && /^yt:/.test(it.vi || "")));      // only on YouTube: after the ones with sound
const scrap = (t, all) => isScrap(t.d, partial(t), t.lessons.some(l => subject(l.topic)) ? 0 : Math.max(0, ...all.filter(x => tubeOnly(t) || !tubeOnly(x)).map(x => x.d || 0)));               // the rule of js/views.js
const steps = list => list.every((t, i) => t.d > 0 && !partial(t) && (!i || list[i - 1].d >= t.d * 1.15));

/* "שיעור, הקלטה נוספת", "הקלטה חלקית נוספת", "הקלטה שלישית" */
function again(name, n) {
  if (!name.startsWith("הקלטה")) return text(name, "הקלטה " + (ORDINAL[n] || n));
  if (name === "הקלטה נוספת") return "הקלטה " + (ORDINAL[n + 1] || n + 1);
  return `${name}${name.includes(",") ? "," : ""} ${ORDINAL[n] || n}`;
}

/* Gives each of the equal names an ending: long / short, else the length, else "another recording". */
function bySize(group, label, free, adjective) {
  const list = longest(group);
  const words = list.length === 2 ? ["ארוך", "קצר"] : list.length === 3 ? ["ארוך", "בינוני", "קצר"] : null;
  if (words && steps(list) && (list[list.length - 1].d < 1800 || /ההקלטה ה/.test(adjective(list[list.length - 1], "קצר")))) {      // "a short lesson" is under half an hour; "the shorter recording" only compares
    const names = list.map((t, i) => adjective(t, words[i]));
    if (new Set(names).size === list.length && list.every((t, i) => free(t, names[i]))) return list.forEach((t, i) => { t.name = names[i]; });
  }
  if (list.length === 2 && !steps(list) && list.every(t => free(t, label)) && free(list[1], again(label, 2))) {
    list[0].name = label;
    list[1].name = again(label, 2);
    return;
  }
  const long = t => (t.d ? length(t.d, partial(t)).replace("ו־דקה", "ודקה") : "");
  const alike = new Set(group.map(long)).size === 1;
  for (const t of group) {
    const base = alike ? label : text(label, long(t));
    let name = base;
    for (let n = 2; !free(t, name); n++) name = again(base, n);
    t.name = name;
  }
}

/* The usual folder: lessons on one chapter or maamar. "parts" is a folder of undated evenings. */
function label(t, use, parts) {
  const many = t.n > 1;
  const size = use.count ? (parts ? (many ? `ב־${t.n} חלקים` : "") : many ? `${t.n} שיעורים` : "שיעור אחד") : "";
  const lang = use.lang ? spoken(t) : "";
  if (t.place && !t.kind && !parts) return text([size || (many ? "שיעורים" : "שיעור"), t.place === PHONE ? "בטלפון" : `מ${t.place}`, lang].filter(Boolean).join(" "), t.showYear);
  if (t.place === PHONE && !parts) return text([t.kind, "בטלפון", lang].filter(Boolean).join(" "), t.showYear, size);
  if (t.place || t.kind) return text(t.place, t.showYear, [t.kind, lang].filter(Boolean).join(" "), size);
  const noun = parts ? ["הקלטה", size].filter(Boolean).join(" ") : size || (many ? "שיעורים" : "שיעור");
  return [noun, use.adjective || "", t.showYear ? `מ${t.showYear}` : "", t.showYear ? lang : spoken(t)].filter(Boolean).join(" ");
}

function nameLessons(takes, free, parts) {
  const use = new Map(takes.map(t => [t, {}]));
  const now = t => label(t, use.get(t), parts);
  for (const step of ["lang", "count"]) {
    for (const [name, group] of by(takes, now)) {
      if (group.length < 2 && free(group[0], name)) continue;
      const next = group.map(t => label(t, { ...use.get(t), [step]: true }, parts));
      if (new Set(next).size > 1 || (group.length < 2 && free(group[0], next[0]))) for (const t of group) use.get(t)[step] = true;
    }
  }
  for (const [name, group] of by(takes, now)) {
    if (group.length < 2 && free(group[0], name)) { group[0].name = name; continue; }
    bySize(group, name, free, (t, word) => (t.place || t.kind || t.n > 1
      ? text(name, `ההקלטה ה${word === "קצר" ? "קצרה" : word === "ארוך" ? "ארוכה" : "בינונית"}`)
      : label(t, { ...use.get(t), adjective: parts ? { ארוך: "ארוכה", קצר: "קצרה", בינוני: "בינונית" }[word] : word }, parts)));
  }
}

/* One evening: the recordings differ mainly in how much of it they hold. */
function nameEvening(takes, free, single) {
  if (takes.length === 1) { takes[0].name = single; return; }
  // A recording with sound that is as long as the one on YouTube, give or take a tenth, is the full one
  const most = longest(takes), main = most.find(t => !tubeOnly(t) && t.d >= most[0].d * 0.9) || most[0], rest = most.filter(t => t !== main);
  const piece = main.lessons?.length === 1 && /^(?:סוף|תחילת|קטע מ)/.test(main.lessons[0].topic);      // its own name says that it is a part
  main.name = main.d >= 1800 && !piece ? "ההקלטה המלאה" : "ההקלטה הארוכה";
  const word = t => (t.clips ? (t.n > 1 ? "קטעים קצרים" : "קטע קצר") : t.d > 0 && t.d < CLIP ? "קטע קצר" : t.d >= main.d * 0.75 ? "הקלטה נוספת" : "הקלטה חלקית");
  for (const [name, group] of by(rest, word)) {
    const spokenIn = by(group, t => [name, spoken(t)].filter(Boolean).join(" "));
    for (const [full, list] of group.length > 1 && spokenIn.size > 1 ? spokenIn : [[name, group]]) {
      if (list.length === 1) list[0].name = full; else bySize(list, full, free, () => "");
    }
  }
}

/* Pieces of a few minutes are one closed row and not a row each. */
function gatherClips(sets) {
  const clips = sets.filter(s => s.d > 0 && s.d < CLIP);
  if (clips.length < 2 || clips.length === sets.length) return sets;
  const same = f => (new Set(clips.map(f)).size === 1 ? f(clips[0]) : "");
  const lessons = clips.flatMap(s => s.lessons).sort((a, b) => b.d - a.d).map(l => ({ ...l, topic: "" }));
  return [...sets.filter(s => !clips.includes(s)), {
    ...clips[0], key: "clips:" + clips.map(s => s.key).sort().join("+"), clips: true, topic: "", kind: "", lessons, d: clips.reduce((n, s) => n + s.d, 0),
    items: clips.flatMap(s => s.items), absorbed: clips.flatMap(s => s.absorbed), year: same(s => s.year), place: same(s => s.place),
    langs: same(s => s.langs.join()) ? clips[0].langs : [],
  }];
}

/* ---- topic shelves: every lesson is a row of its own ---- */

/* "X — חלק א" + "X — חלק ב", "X (א)" + "X (ב)": one lesson that plays through */
const PART = /^(.*?)[\s,—–-]*(?:חלק\s+([א-ט]|\d{1,2})׳?|\(([א-ט])\))$/;
const LETTERS = " אבגדהוזחט";
function partOf(topic) {
  const m = PART.exec(topic);
  if (!m) return null;
  const mark = m[2] || m[3];
  return { base: m[1], n: /\d/.test(mark) ? +mark : LETTERS.indexOf(mark) };
}
function joinParts(sets, clusterOf) {
  const rows = sets.flatMap(s => s.lessons.map(l => ({ s, l, p: partOf(l.topic) })));
  const gone = new Set();
  for (const row of rows) {
    if (row.p?.n !== 1 || gone.has(row.l)) continue;
    const chain = [row];
    for (let next; (next = rows.filter(r => !gone.has(r.l) && r.p?.base === row.p.base && r.p.n === chain.length + 1 && ["place", "year"].every(k => r.s[k] === row.s[k]) && r.s.langs.join() === row.s.langs.join())
      .sort((a, b) => (b.s === row.s) - (a.s === row.s))[0]);) chain.push(next);
    if (chain.length < 2) continue;
    for (const r of chain.slice(1)) gone.add(r.l);
    row.l.parts = chain.flatMap(r => r.l.parts);
    row.l.d = chain.reduce((n, r) => n + r.l.d, 0);
    row.l.topic = row.p.base;
  }
  // a part that stands alone in one set and is also inside a joined lesson of another
  const held = l => new Set(l.parts.map(p => clusterOf(p.it)));
  for (const a of rows) for (const b of rows) {
    if (a !== b && !gone.has(a.l) && !gone.has(b.l) && b.l.parts.length > a.l.parts.length && [...held(a.l)].every(c => held(b.l).has(c))) gone.add(a.l);
  }
  for (const s of sets) {
    s.lessons = s.lessons.filter(l => !gone.has(l));
    s.d = s.lessons.reduce((n, l) => n + l.d, 0);
  }
  return sets.filter(s => s.lessons.length);
}

/* What js/views.js shows for a lesson of a topic shelf */
const rowName = (s, i, title) => s.lessons[i].topic || (s.lessons.length > 1 ? `${title}, שיעור ${i + 1}` : title);
function nameRows(sets, title) {
  for (const s of sets) s.title = text(s.place, s.year) || (s.lessons.length > 1 ? `${s.lessons.length} שיעורים` : s.d < 20 * 60 ? "שיעור קצר" : "שיעור");
  const rows = sets.flatMap(s => s.lessons.map((l, i) => ({ s, l, i, d: l.d, langs: s.langs, name: rowName(s, i, title) })));
  const facts = [r => r.s.year, r => r.s.place, r => spoken(r)];
  for (const [name, group] of by(rows, r => r.name)) {
    if (group.length < 2) continue;
    if (new Set(group.map(r => r.s)).size === 1) { group.forEach((r, i) => { r.l.topic = `${name}, שיעור ${i + 1}`; }); continue; }
    for (const r of group) r.name = name;
    for (const fact of facts) for (const [now, equal] of by(group, r => r.name)) {
      if (equal.length > 1 && new Set(equal.map(fact)).size > 1) for (const r of equal) r.name = text(now, fact(r));
    }
    const free = (r, n) => rows.every(x => x === r || x.name !== n);
    for (const [now, equal] of by(group, r => r.name)) {
      if (equal.length < 2) continue;                       // the length stands beside the name, so it is not in the name
      for (const r of equal) r.name = "";
      for (const r of longest(equal)) { let name = now; for (let n = 2; !free(r, name); n++) name = text(now, "הקלטה " + (ORDINAL[n] || n)); r.name = name; }
    }
    for (const r of group) r.l.topic = r.name;
  }
}

/* ---- series of a book ---- */

const NUMBERED = /^(פרק|סימן|סעיף) (\S{1,6})$/;
const PLURAL = { פרק: "פרקים", סימן: "סימנים", סעיף: "סעיפים" };
/* What a series covers, from every folder where one of its lessons is listed. When folders in between are missing, it says
   how many there are. sure: the folders whose own list holds it, and not only "several chapters together". */
function span(course, units, vols, noun) {
  const all = units.filter(u => NUMBERED.test(u.title));
  if (all.length > units.length * 0.6) {
    const at = course.units.map(u => all.indexOf(u)).filter(i => i >= 0).sort((a, b) => a - b);
    if (!at.length) return { text: "", whole: false };
    const from = at[0], to = at[at.length - 1], [, word, first] = NUMBERED.exec(all[from].title), last = NUMBERED.exec(all[to].title)[2];
    const sure = all.filter(u => course.sure.includes(u)).length, gaps = at.length < to - from + 1;
    if (from < 2 && to > all.length - 3 && sure >= 0.85 * (to - from + 1)) return { text: sure === all.length ? "כל הספר" : "כמעט כל הספר", whole: true };
    if (from === to) return { text: all[from].title, whole: false };
    return { text: gaps ? `${sure === at.length ? `${sure} ${PLURAL[word]}` : `${PLURAL[word]} שונים`}, מ${word} ${first} עד ${last}` : `${word} ${first} עד ${last}`, whole: false };
  }
  const at = course.units.map(u => units.indexOf(u)).filter(i => i >= 0).sort((a, b) => a - b);
  const names = [...new Set(at.map(i => vols.get(units[i])).filter(Boolean))];
  if (names.length === 1) return { text: at.length < units.filter(u => vols.get(u) === names[0]).length ? `${at.length} ${noun} מ${names[0]}` : names[0], whole: false };
  const known = names.length ? names : at.map(i => units[i].title).filter(t => !/לא זוה|לא ידוע/.test(t));
  const openings = !names.length && known.length > 1 && !known.some(t => /״/.test(t.replace(/ \([^)]*\)$/, ""))) && [known[0], known[known.length - 1]].map(t => /^(.*?)( \([^)]*\))?$/.exec(t));
  const range = openings ? `מ״${openings[0][1]}״${openings[0][2] === openings[1][2] ? "" : openings[0][2] || ""} עד ״${openings[1][1]}״${openings[1][2] || ""}` : known.length > 1 ? `${known[0]} עד ${known[known.length - 1].replace(/^(?:מלוקט|ספר המאמרים) /, "")}` : known[0] || "";
  return { text: at.length < at[at.length - 1] - at[0] + 1 ? `${at.length} ${noun}, ${range}` : range, whole: false, titles: !names.length };
}

function courseName(c, adjective = "", range = "") {
  const series = adjective ? `הסדרה ה${adjective}` : "";
  if (c.place === PHONE) return text(PHONE, c.year, c.kind ? "סיכומים" : "", series, range);
  const noun = c.kind === "סיכום" ? "סדרת סיכומים" : c.kind || series || "סדרה";
  const name = text([noun, c.place ? `מ${c.place}` : spoken(c)].filter(Boolean).join(" "), c.year, c.kind && series, range);
  return name === "סדרה" ? text(name, c.span.text) : name;      // nothing else is known about it
}

function nameCourses(courses) {
  const taken = new Set();
  const free = (c, name) => !taken.has(name);
  const set = (c, name) => { c.name = name; taken.add(name); };
  const long = list => {
    const sorted = longest(list), words = sorted.length === 2 ? ["ארוכה", "קצרה"] : ["ארוכה", "בינונית", "קצרה"];
    if (sorted.length > 3 || !steps(sorted)) return false;
    sorted.forEach((c, i) => set(c, courseName(c, words[i])));
    return true;
  };
  for (const [name, group] of by(courses, c => courseName(c))) {
    if (group.length === 1) { set(group[0], name); continue; }
    const whole = group.filter(c => c.span.whole), rest = group.filter(c => !c.span.whole);
    if (whole.length === 1) set(whole[0], courseName(whole[0], "", whole[0].span.text)); else if (whole.length && !long(whole)) rest.push(...whole);
    if (!whole.length && rest.some(c => c.span.titles) && long(rest)) continue;
    for (const [full, equal] of by(rest, c => courseName(c, "", c.span.text))) {
      if (equal.length === 1) set(equal[0], full);
      else if (equal.length > 3 || !steps(longest(equal))) { bySize(equal, full, free, () => ""); for (const c of equal) set(c, c.name.replace("הקלטה ", "סדרה ")); }
      else longest(equal).forEach((c, i) => set(c, courseName(c, equal.length === 2 ? ["ארוכה", "קצרה"][i] : ["ארוכה", "בינונית", "קצרה"][i], c.span.text)));
    }
  }
}

/* ---- the whole shelf ---- */

/* A place or a year that everyone in the folder shares is not a difference */
const differs = (sets, key) => new Set(sets.map(s => s[key]).filter(Boolean)).size > 1;

function nameShelf(shelf, vols, factsOf, nice) {
  const units = vols.flatMap(v => v.units);
  // "סוף ההתוועדות (הקלטה נוספת)", "הקלטה ישנה": that there are more recordings is told by the page
  for (const u of units) for (const s of [...u.sets, ...u.wide]) for (const l of s.lessons) if (l.topic) l.topic = l.topic.replace(/ \(הקלטה נוספת\)$/, "").replace(/^הקלטה (?:נוספת|ישנה)$/, "");
  if (shelf.voices === "topics") { for (const u of units) nameRows([...u.sets, ...u.wide], u.title || shelf.name); return; }
  if (shelf.voices === "songs") { for (const u of units) for (const s of u.sets) s.title = u.title; return; }

  // the same recording set can stand in several folders: it has one name
  const takes = new Map();
  for (const v of vols) for (const u of v.units) for (const s of [...u.sets, ...u.wide]) {
    const id = s.key + "|" + s.lessons.map(l => l.parts.map(p => p.it.id).join("+")).join();
    if (!takes.has(id)) takes.set(id, { ...s, n: s.lessons.length, sets: [], units: [], name: "", showYear: s.year && !`${u.title} ${v.name}`.includes(s.year) ? s.year : "" });
    const t = takes.get(id);
    t.sets.push(s);
    if (!t.units.includes(u)) t.units.push(u);
  }
  const inUnit = new Map(units.map(u => [u, []]));
  for (const t of takes.values()) for (const u of t.units) inUnit.get(u).push(t);
  const free = (t, name) => t.units.every(u => inUnit.get(u).every(x => x === t || x.name !== name));

  if (shelf.voices !== "parts") {
    const volumeOf = new Map(vols.length > 1 ? vols.flatMap(v => v.units.map(u => [u, v.name])) : []);
    const full = units.filter(u => u.sets.length);
    const clip = t => t.units.every(u => scrap(t, inUnit.get(u)));
    const courses = [...by([...takes.values()].filter(t => !clip(t)).flatMap(t => [...new Set([t.key, ...(t.also || [])].map(cycleOf))].map(key => ({ key, t }))), x => x.key)].filter(([key]) => !MIXED.has(key)).map(([key, rows]) => [key, rows.map(x => x.t)]).map(([key, list]) => ({ key, list, units: full.filter(u => list.some(t => t.units.includes(u))), sure: full.filter(u => list.some(t => u.sets.some(s => t.sets.includes(s)))) }))
      .filter(c => new Set(c.list.map(t => t.units[0])).size >= 3 && c.list.reduce((n, t) => n + (cycleOf(t.key) === c.key ? t.n : t.absorbed.find(s => cycleOf(s.key) === c.key)?.lessons.length || 0), 0) >= 8)
      .filter(c => c.units.length >= 0.1 * (full.indexOf(c.units[c.units.length - 1]) - full.indexOf(c.units[0]) + 1));      // a few pieces from all over the book are no series
    for (const c of courses) if (c.key === LIGIRSA) {      // a maamar that both Drive and R2 have is heard once: the fuller of the two
      const best = new Map();
      for (const x of c.list) if (!best.has(x.units[0]) || best.get(x.units[0]).d < x.d) best.set(x.units[0], x);
      c.list = [...best.values()];
    }
    for (const c of courses) {
      const items = c.list.flatMap(t => (cycleOf(t.key) === c.key ? t.items : t.absorbed.filter(s => cycleOf(s.key) === c.key).flatMap(s => s.items)));
      Object.assign(c, factsOf(items));
      if (c.key === LIGIRSA) Object.assign(c, { kind: "לימוד לגירסא", also: [...ONE.keys()] });
      if (items.filter(i => nice(i.sy) === c.year).length < 0.8 * items.length) c.year = "";      // it went on for years
      c.d = [...new Map(c.list.flatMap(t => t.lessons).map(l => [l.parts[0].it.id, l.d])).values()].reduce((a, b) => a + b, 0);
      c.span = span(c, full, volumeOf, (NOUNS[shelf.slug] || [])[1] || "נושאים");
    }
    for (const c of courses) {                             // most of it is a second copy of a longer series: it is that series, and its old address leads there
      c.twin = courses.filter(d => d !== c && !d.twin && d.list.length >= c.list.length && c.list.filter(t => d.list.includes(t)).length > c.list.length * 0.8).sort((a, b) => b.list.length - a.list.length)[0];
      if (c.twin) (c.twin.also ??= []).push(c.key);
    }
    courses.splice(0, courses.length, ...courses.filter(c => !c.twin));
    nameCourses(courses);
    if (!isSeries(shelf.slug)) for (const c of courses) c.name = asCycle(c.name);
    for (const c of courses) for (const t of c.list) for (const s of t.sets) {
      (s.courses ??= []).push({ key: c.key, title: c.name, also: c.also || [], langs: c.langs, range: c.name.includes(c.span.text) ? "" : c.span.text });
    }
  }

  for (const u of units) {                                 // "קטע קצר בעברית", also when it belongs to a series
    const scraps = [...by(inUnit.get(u).filter(t => !t.scrap && t.units.every(x => scrap(t, inUnit.get(x)))), t => [t.n > 1 ? "קטעים קצרים" : "קטע קצר", t.showYear ? `מ${t.showYear}` : "", shelf.voices === "parts" ? "" : spoken(t)].filter(Boolean).join(" "))];
    for (const [, list] of scraps) for (const t of list) { t.scrap = true; t.name = ""; }
    for (const [name, list] of scraps) if (list.length === 1 && free(list[0], name)) list[0].name = name; else bySize(list, name, free, () => "");
  }
  for (const u of units) {
    const todo = inUnit.get(u).filter(t => !t.name);
    if (!todo.length) continue;
    if (shelf.voices === "parts" && inUnit.get(u).length > 1 && /לא ידוע|לא זוה/.test(`${u.title} ${u.note}`)) {       // nobody knows whether they are of one evening
      longest(todo).forEach((t, i) => { t.name = t.clips ? "קטעים קצרים" : `הקלטה ${i + 1}`; });
      continue;
    }
    const event = shelf.voices === "parts" && !["place", "showYear"].some(k => differs(todo, k));
    if (event || (shelf.voices === "parts" && todo.length === 1)) nameEvening(todo, free, shelf.slug === "chazaros" ? "הקלטת החזרה" : "הקלטת ההתוועדות");
    else nameLessons(todo, free, shelf.voices === "parts");
  }
  for (const t of takes.values()) for (const s of t.sets) s.title = t.name;
}

/* Stops the build when a visitor could not tell two recordings of one folder apart. */
function check(shelf, vols) {
  const wrong = [];
  for (const v of vols) for (const u of v.units) {
    const sets = [...u.sets, ...u.wide];
    const names = shelf.voices === "topics" ? sets.flatMap(s => s.lessons.map((_, i) => rowName(s, i, u.title || shelf.name)))
      : shelf.voices === "songs" ? sets.flatMap(s => s.lessons.map(l => l.topic)) : sets.map(s => s.title);
    names.forEach((n, i) => { if (!n || names.indexOf(n) !== i) wrong.push(`${shelf.slug}/${u.id} ${u.title}: "${n}"`); });
    for (const s of sets) if (!s.title) wrong.push(`${shelf.slug}/${u.id}: a recording without a name`);
  }
  return wrong;
}

/* A piece of a few minutes among whole lessons is not a lesson: the end of a side, a question, a cutting. It leaves the numbers of the
   recording, so that "שיעור 1" is a lesson, and stands at the end of the folder under "קטעים קצרים". Nothing is lost: it still plays there.
   It is measured beside the usual lesson of its own recording. One with a subject of its own stays, unless it is under three minutes. */
const isPiece = (l, usual) => l.d > 0 && usual >= 2 * l.d && (l.d < 180 || (!subject(l.topic) && usual >= 1200 && l.d < (usual >= 5 * l.d ? 900 : 600)));
/* The same piece also lies beside another recording of the folder: equal to the second, with the same name in the source. It is a spare copy, and its link opens the first. */
const sameLesson = (a, b) => a.parts.length === b.parts.length && a.parts.every((p, i) => { const x = p.it, y = b.parts[i].it; return x.d > 0 && x.d === y.d && agree(x, y) && (source(x) === source(y) || (tail(x).length > 3 && tail(x) === tail(y))); });
/* Whose piece is it? A source that numbers its files one after the other cut it off the lesson before it (or after it, when it opens the recording),
   and "5715 C5 2q" or "2c" is of the lesson "2". Then it plays as the end of that lesson, and nothing is missing from a series. */
const file = l => l.parts[l.parts.length - 1].it, ofLesson = it => /^(.*\d)\s?(?:[a-dq]|qustions)?$/.exec(source(it))?.[1];
const ASIDE = /q$|qu?e?stion|test$|שאלה|sicha/i;      // questions and the like, when nothing says of which lesson
const goesOn = (l, k) => file(l).src === file(k).src && file(l).gid === file(k).gid && l.n?.length && k.n?.length && Math.abs(l.n[0] - k.n[0]) <= 1 && ![l, k].some(x => ASIDE.test(source(file(x))));
const oneOf = (l, k) => { const a = file(l), b = file(k); return a.src === b.src && a.gid === b.gid && ((TRUST_ORD.has(a.src) && a.gid) || (ofLesson(a) && ofLesson(a) === ofLesson(b)) || goesOn(l, k)); };
function backToLessons(lessons, isSmall) {
  const out = [];
  const add = (l, parts, d) => ({ ...l, parts, d: l.d + d });
  for (const l of lessons) {
    const last = out[out.length - 1], host = out.findLastIndex(x => !isSmall(x));
    if (isSmall(l) && host >= 0 && oneOf(out[host], l)) { out[host] = add(out[host], [...out[host].parts, ...l.parts], l.d); continue; }
    if (!isSmall(l) && last && isSmall(last) && oneOf(l, last) && (out.length === 1 || !oneOf(out[out.length - 2], last))) { out[out.length - 1] = add(l, /q$/.test(source(file(last))) ? [...l.parts, ...last.parts] : [...last.parts, ...l.parts], last.d); continue; }      // q: the questions after the lesson
    out.push(l);
  }
  return out;
}
/* An evening lies in files as the recorder cut them, some of a few seconds. A part under five minutes plays with the part before it (or after it, at the beginning).
   Not where every file is a speech of its own (Heichal numbers the speeches), nor among recordings of unknown evenings. */
function withoutCrumbs(s) {
  const small = l => l.d > 0 && l.d < 300 && !l.topic;
  if (s.lessons.length < 2 || s.items.some(i => TRUST_ORD.has(i.src)) || s.lessons.every(small)) return s;
  const out = [];
  for (const l of s.lessons) {
    const last = out[out.length - 1];
    if (last && !last.topic && last.d > 0 && l.d > 0 && !l.topic && (small(l) || small(last))) out[out.length - 1] = { ...last, parts: [...last.parts, ...l.parts], d: last.d + l.d };
    else out.push(l);
  }
  return { ...s, lessons: out };
}
function withoutPieces(sets) {
  const out = [], pieces = [], seen = [];
  const second = l => {
    const own = seen.find(x => sameLesson(x, l));
    if (own) own.parts = own.parts.map((p, i) => ({ ...p, spare: [...p.spare, ...[l.parts[i].it, ...l.parts[i].spare].filter(it => it !== p.it && !p.spare.includes(it))] })); else seen.push(l);
    return !own;
  };
  for (let s of sets) {
    const known = s.lessons.map(l => l.d).filter(Boolean).sort((a, b) => a - b), whole = known.filter(d => d >= 600), of = whole.length ? whole : known, usual = of[Math.floor(of.length / 2)] || 0;
    if (s.lessons.length > 1) s = { ...s, lessons: backToLessons(s.lessons, l => isPiece(l, usual)) };
    const small = s.lessons.length > 1 ? s.lessons.filter(l => isPiece(l, usual)) : [];
    if (!small.length || small.length === s.lessons.length) { out.push(s); continue; }
    const its = list => new Set(list.flatMap(l => l.parts.flatMap(p => [p.it, ...p.spare]))), sum = list => list.reduce((n, l) => n + l.d, 0), apart = its(small);
    out.push({ ...s, items: s.items.filter(i => !apart.has(i)), lessons: s.lessons.filter(l => !small.includes(l)), d: s.d - sum(small) });
    const longest = Math.max(...sets.map(x => x.d - (x === s ? sum(small) : 0)));
    const fresh = small.map(l => ({ ...l })).filter(second);
    if (fresh.length) for (const list of isScrap(sum(fresh), false, longest) ? [fresh] : fresh.map(l => [l])) pieces.push({ ...s, key: `${s.key}|${list[0].parts[0].it.id}`, items: s.items.filter(i => its(list).has(i)), lessons: list, d: sum(list), absorbed: [], also: undefined });
  }
  /* a short recording that was a row of its own all along, and is the same file as one of these */
  const again = s => s.lessons.length === 1 && s.d < 900 && s.lessons[0].d > 0 && !second(s.lessons[0]);
  return [...out.filter(s => !again(s)), ...pieces];
}

module.exports = { withoutCrumbs, withoutPieces, nameShelf, check, joinParts, gatherClips, scrap, tubeOnly };
