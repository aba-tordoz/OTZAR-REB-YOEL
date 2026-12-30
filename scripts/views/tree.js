/* The library as a visitor walks through it: book -> volume -> unit (maamar, chapter, sicha, farbrengen).
   Every recording is filed by its own labels. Which copies to show is decided later, in sets.js. */
"use strict";
const F = require("./filing.js");
const C = require("./contents.js");
const {
  HE_COLLATOR, EN_COLLATOR, drillSortKey, bookNumberLabel, HEMSHECH_SAMECH_VOV, HEMSHECH_AYEN_BEIS, MONTH_ORD, CHUMASH_ORD,
} = require("./hebrew.js");

const BOOKS = "ספרים";
const ARCHIVE_ONLY = /כללי|ללא ציון|פרקים שונים|כמה פרקים|^כל הפרקים|^שיחות שונות|^שיחות לפי/;
const SUCCOS_5667 = 'בסוכות תשבו - ביום השמיני (תרס"ז)';

function volumeName(book, volume) {
  if (book === "ספר המאמרים מלוקט") return volume.replace(' (מהדורת קה"ת) — חלק', "").replace(/'$/, "׳");
  return volume;
}

function unitNote(book, volume, label) {
  if (book === "ספר המאמרים מלוקט") return C.melukatIssue(volume, label);
  if (!volume) return "";
  const rows = book === "ליקוטי שיחות" ? C.sichosVolumeContents(volume)
    : book === "ספרי המאמרים וקונטרסים" ? C.annualMaamarContents.get(volume)
    : book === "ספר השיחות" && volume === 'ספר השיחות תשמ"ט' ? C.seferHasichos5749
    : book === "ספר השיחות" && volume === 'ספר השיחות תשנ"ב' ? C.seferHasichos5752 : null;
  const page = rows?.find(([title]) => title === label)?.[1];
  return page ? `עמ׳ ${page}` : "";
}

// ספרים: the same order and headings as the printed book.
function bookTree(book, pool) {
  const own = new Map(pool.map(it => [it, it.dups ? { ...it, dups: undefined } : it]));
  const byMaamar = book === HEMSHECH_SAMECH_VOV || book === HEMSHECH_AYEN_BEIS;
  const direct = book.startsWith("תניא") || byMaamar || book === "דרך מצותיך";
  const range = F.buildRangeSeriesAnalysis([...own.values()]);
  const classify = it => {
    const cls = F.classifyBookVolumeUnits(own.get(it), range, book);
    if (book === HEMSHECH_SAMECH_VOV && cls.exact.includes('בסוכות תשבו (תרס"ז)')) return cls;
    return cls;
  };
  const volumeOrder = it => (byMaamar && !(book === HEMSHECH_AYEN_BEIS && it.v.startsWith("סימנים")) ? it.mo ?? it.vo : it.vo);
  const printed = C.printedBookContents(book);
  const level = F.groupBookUnitsWithRanges(pool, classify, volumeOrder);
  const labels = printed || level.labels.filter(l => !ARCHIVE_ONLY.test(l));
  const known = new Set(printed || []);
  const rest = level.labels.filter(l => (printed ? !known.has(l) : ARCHIVE_ONLY.test(l)));
  const numbered = book === HEMSHECH_SAMECH_VOV ? C.samechVovContents.length : book === HEMSHECH_AYEN_BEIS ? 56 : 0;

  if (direct) {
    const units = [...labels, ...rest].map(label => {
      const e = level.map.get(label);
      const at = (printed?.indexOf(label) ?? -1) + 1;
      return {
        label, note: unitNote(book, "", label), extra: !!printed && !known.has(label),
        number: at > 0 && at <= numbered ? bookNumberLabel(at).replace(/"/g, "") : "",
        tracks: e?.tracks || [], range: e?.rangeTracks || [],
      };
    });
    return [{ name: "", raw: "", units }];
  }

  return [...labels, ...rest].map(volume => {
    const e = level.map.get(volume);
    const tracks = [...new Set([...(e?.tracks || []), ...(e?.rangeTracks || [])])];
    const sections = F.groupBookUnits(tracks, it => F.bookSections(own.get(it), volume, book), F.bookSectionOrder);
    const list = C.printedBookContents(book, volume);
    const inList = new Set(list || []);
    const names = list || sections.labels.filter(l => !ARCHIVE_ONLY.test(l));
    const more = sections.labels.filter(l => (list ? !inList.has(l) : ARCHIVE_ONLY.test(l)));
    return {
      name: volumeName(book, volume), raw: volume, extra: !!printed && !known.has(volume),
      units: [...names, ...more].map(label => ({
        label, note: unitNote(book, volume, label), extra: !!list && !inList.has(label), number: "",
        tracks: sections.map.get(label)?.tracks || [], range: [],
      })),
    };
  });
}

function grouped(items, key, order, sortKey = drillSortKey) {
  const map = new Map();
  for (const it of items) {
    const k = key(it);
    if (!map.has(k)) map.set(k, { items: [], order: Infinity });
    const e = map.get(k);
    e.items.push(it);
    e.order = Math.min(e.order, order(it) ?? Infinity);
  }
  return [...map].sort(([a, x], [b, y]) => (x.order === y.order ? 0 : x.order - y.order)
    || EN_COLLATOR.compare(sortKey(a), sortKey(b)) || HE_COLLATOR.compare(a, b))
    .map(([label, e]) => ({ label, items: e.items, order: e.order }));
}

function shelfTree(items, volumeOf, unitOf, volumeRank) {
  return grouped(items, volumeOf, it => volumeRank?.(it) ?? it.vo).map(vol => ({
    name: vol.label, raw: vol.label,
    units: grouped(vol.items, unitOf, it => it.mo).map(u => ({ label: u.label, note: "", number: "", tracks: u.items, range: [] })),
  }));
}

module.exports = { BOOKS, bookTree, shelfTree, grouped, volumeName, ARCHIVE_ONLY, SUCCOS_5667 };
