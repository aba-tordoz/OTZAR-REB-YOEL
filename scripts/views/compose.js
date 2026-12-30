/* From filed recordings to what a visitor sees: units with clear names, recording sets and lessons. */
"use strict";
const crypto = require("crypto");
const T = require("./tree.js");
const E = require("./edits.js");
const O = require("./order.js");
const S = require("./sets.js");
const N = require("./naming.js");
const { poolOf } = require("./shelves.js");
const { MONTH_ORD, CHUMASH_ORD, drillSortKey, EN_COLLATOR } = require("./hebrew.js");

const shortId = s => BigInt("0x" + crypto.createHash("sha1").update(s).digest("hex").slice(0, 12)).toString(36).slice(0, 7);

/* Hebrew typography: תשמ"ג -> תשמ״ג, ר' -> ר׳ ; ordinary quotation marks stay as they are */
function nice(s) {
  return String(s || "")
    .replace(/([א-ת])["”“](?=[א-ת])/g, "$1״").replace(/([א-ת])['’‘](?=$|[^A-Za-z])/g, "$1׳")
    .replace(/\s+/g, " ").replace(/\s+([,.:;!?])/g, "$1").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

function common(list) {
  const m = new Map();
  for (const v of list) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0] || ["", 0];
}

const PLACE = { "שיעורי טלפון": "שיעורים בטלפון", "התוועדות חסידים": "", "כינוס השלוחים": "כינוס השלוחים", 'ירושלים (בנייני האומה)': "בנייני האומה, ירושלים" };
const LANG = { yi: "אידיש", he: "עברית", en: "אנגלית" };

/* Where, when, in which language: the facts that tell two recordings of one maamar apart. */
function facts(set) {
  const n = set.items.length;
  const [year, yn] = common(set.items.map(i => i.sy));
  const [placeRaw, pn] = common(set.items.map(i => i.loc));
  const place = PLACE[placeRaw] ?? placeRaw;
  const langs = new Map();
  for (const i of set.items) for (const l of i.l || []) langs.set(l, (langs.get(l) || 0) + 1);
  const top = [...langs].filter(([, c]) => c >= n / 4).map(([l]) => l);
  const names = set.items.map(i => `${i.t} ${i.sub || ""} ${i.ser || ""}`);
  const kind = names.every(s => /סיכום/.test(s)) ? "סיכום קצר"
    : names.every(s => /לגירסא/.test(s)) ? "לגירסא"
    : names.every(s => /לעיונא/.test(s)) ? "לעיונא"
    : names.every(s => /קיצור/.test(s)) ? "קיצור" : "";
  return { year: yn > n / 2 ? year : "", place: pn > n / 2 ? place : "", langs: top, kind };
}

function setTitle(f) {
  const where = [f.place, f.year].filter(Boolean).join(", ");
  return nice([f.kind, where].filter(Boolean).join(" · "));
}

function composeShelf(shelf, items, clusters, content) {
  const pool = poolOf(shelf, items);
  const names = content.units?.[shelf.slug] || {};
  const vols = O.arrange(shelf, E.place(shelf, shelf.raw ? T.bookTree(shelf.raw, pool) : T.shelfTree(pool, shelf.volumeOf, shelf.unitOf), items, names), content);
  const out = [];
  for (const vol of vols) {
    const units = [];
    for (const u of vol.units) {
      const from = u.from || vol.raw, own = names[`${from}|${u.label}`] || {};
      const label = own.to || u.label;
      const base = { id: shortId(`${shelf.slug}|${from}|${u.label}`), raw: u.label, title: nice(label), note: nice(own.note || u.note), number: u.number, extra: u.extra };
      if (!u.tracks.length && !u.range.length) { units.push({ ...base, sets: [], wide: [] }); continue; }
      const sets = (shelf.voices === "songs" || shelf.slug === "bemishnas")
        ? [oneSet(u.tracks, clusters)] : S.unitSets(u.tracks, clusters);
      sets.sort((a, b) => brief(a) - brief(b));               // short summaries after the full lessons
      const have = new Set(sets.map(s => s.key));
      const wide = S.unitSets(u.range, clusters).filter(s => !have.has(s.key));
      units.push({ ...base, sets: sets.map(s => composeSet(s, u, vol, shelf, content)), wide: wide.map(s => ({ ...composeSet(s, u, vol, shelf, content), title: nice(common(s.items.map(i => i.v))[0]) })) });
    }
    out.push({ name: nice(vol.name), raw: vol.raw, extra: vol.extra, units });
  }
  return out;
}

const brief = s => (s.items.every(i => /סיכום|קיצור/.test(`${i.t} ${i.ser || ""}`)) ? 1 : 0);

function oneSet(tracks, clusters) {
  const best = new Map();                                  // one row per song, not per copy
  for (const it of tracks) { const c = clusters.of(it); if (!best.has(c) || (best.get(c).dupOf && !it.dupOf)) best.set(c, it); }
  const list = [...best.values()].sort((a, b) => (a.ord || 0) - (b.ord || 0) || N.NATURAL.compare(a.t, b.t));
  const lessons = list.map(it => ({ parts: [{ it, p: N.parsePart(it), spare: [] }], d: it.d || 0 }));
  return { key: "all", items: list, lessons, clusters: new Set(list.map(clusters.of)), d: lessons.reduce((n, l) => n + l.d, 0), absorbed: [] };
}

function composeSet(s, u, vol, shelf, content) {
  const f = facts(s);
  const many = s.lessons.length > 1;
  const topics = s.lessons.map(l => lessonTopic(l, u, vol, shelf, content));
  const same = many && new Set(topics).size === 1;
  return {
    key: s.key, title: setTitle(f), ...f, d: s.d, items: s.items, absorbed: s.absorbed,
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

function songName(it) {
  return nice(it.t.replace(/\s*[-–—]\s*#?\d+\s*$/, "").replace(/\s*\((?:\d+)\)\s*$/, ""));
}

module.exports = { composeShelf, nice, shortId, facts, setTitle, LANG };
