/* Which unit of a book (chapter, siman, maamar, sicha) each recording belongs to.
   Moved from the browser to the build step; the rules themselves are unchanged. */
"use strict";
const {
  HE_COLLATOR, EN_COLLATOR, drillSortKey, numToHebOrder, bookNumberLabel, bookUnitNumber,
  PARSHA_ORDER, HEMSHECH_SAMECH_VOV, HEMSHECH_AYEN_BEIS, IGERET_HAKODESH,
} = require("./hebrew.js");
const {
  melukatVolumes, melukatContents, melukatRecordingSection, printedBookVolume, seferHasichos5752Section, printedSection,
} = require("./contents.js");

function bookHasMultiMaamar(bookPool) {
  const distinctMas = new Set();
  for (const x of bookPool) {
    if (!x.ma) continue;
    for (const m of (x.mas || [x.ma])) distinctMas.add(m);
    if (distinctMas.size >= 2) return true;
  }
  return false;
}

const BOOK_UNIT_NUMBER = `(?:[א-ת"'״׳“”‘’]{1,8}|[0-9]{1,3})`;
const BOOK_UNIT_RANGE = new RegExp(`^(${BOOK_UNIT_NUMBER})(?:\\s*[-–—־]\\s*(${BOOK_UNIT_NUMBER}))?$`);
const IGERET_SIGNS = { פרק: "סימן", פרקים: "סימן", סימן: "סימן", סימנים: "סימן" };
const IGERET_TITLE_UNIT = new RegExp(`(?:^|\\s)אגרת הקודש סימן\\s+(${BOOK_UNIT_NUMBER})(?=$|[\\s:–—-])`);
const SHAAR_YICHUD_TITLE_UNIT = new RegExp(`(?:^|\\s)שער היחוד והאמונה פרק\\s+(${BOOK_UNIT_NUMBER})(?=$|[\\s:–—-])`);
const bookVolumeCache = new WeakMap();
const bookSectionCache = new WeakMap();

function parseUnitRangeSpec(value, labels) {
  const match = /^(פרק|פרקים|סימן|סימנים|סעיף|סעיפים)\s+(.+)$/.exec(value || "");
  if (!match) return null;
  const kind = labels[match[1]];
  if (!kind) return null;
  const numbers = [];
  const seen = new Set();
  let minNum = Infinity;
  let maxNum = -Infinity;
  for (const part of match[2].split(/\s*,\s*/)) {
    const range = BOOK_UNIT_RANGE.exec(part.trim());
    if (!range) return null;
    const first = bookUnitNumber(range[1]);
    const last = range[2] ? bookUnitNumber(range[2]) : first;
    if (!first || !last || last < first || last - first > 100) return null;
    if (first < minNum) minNum = first;
    if (last > maxNum) maxNum = last;
    for (let n = first; n <= last; n++) {
      if (!seen.has(n)) { seen.add(n); numbers.push(n); }
    }
  }
  return { kind, first: minNum, last: maxNum, numbers, labels: numbers.map(n => `${kind} ${bookNumberLabel(n)}`) };
}

function numberedBookUnits(value, labels) {
  return parseUnitRangeSpec(value, labels)?.labels || [];
}

function extractExplicitTrackUnitNumbers(item, first, last) {
  const raw = String(item?.ot || item?.t || "");   // siman numbers are written in the source title
  if (!raw) return [];
  // Inspect the track portion after any series-folder prefix ("49-88 [1] — 002 [50-51]")
  const sepIdx = raw.lastIndexOf("—");
  const target = sepIdx >= 0 ? raw.slice(sepIdx + 1) : raw;
  const found = new Set();
  const bracketRe = /\[(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\]?/g;
  let m;
  while ((m = bracketRe.exec(target)) !== null) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a >= first && b <= last && b >= a && b - a <= 20) {
      for (let n = a; n <= b; n++) found.add(n);
    }
  }
  if (!found.size) {
    // Catch compact dash-tagged files such as "009-57A" where 57 is the siman inside [49..88]
    const dashM = /(?:^|\s)\d{3}-(\d{2,3})[A-Za-z]?(?=$|\s)/.exec(target);
    if (dashM) {
      const n = Number(dashM[1]);
      if (n >= first && n <= last) found.add(n);
    }
  }
  return [...found].sort((a, b) => a - b);
}

function rangeLabelsForBook(book) {
  if (book === HEMSHECH_AYEN_BEIS) return simanLabels;
  if (book === IGERET_HAKODESH) return IGERET_SIGNS;
  if (book?.startsWith("תניא")) return chapterLabels;
  return null;
}

function buildRangeSeriesAnalysis(items, skipDups = false) {
  const byGid = new Map();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (skipDups && item.dupOf) continue;
    const gid = item.gid || item.id;
    if (!byGid.has(gid)) byGid.set(gid, []);
    byGid.get(gid).push(item);
  }
  const analysis = new Map();
  byGid.forEach((tracks, gid) => {
    const lessonCnt = countLogicalLessons(tracks);
    const firstItem = tracks[0];
    const vol = printedBookVolume(firstItem.b, firstItem.v) || "";
    const labelsMap = rangeLabelsForBook(firstItem.b);
    const spec = labelsMap ? parseUnitRangeSpec(vol, labelsMap) : null;
    if (!spec || spec.last <= spec.first || lessonCnt < 2) return;
    // Propagate explicit numbers across A/B pairs sharing pk
    const explicitByPk = new Map();
    const explicitById = new Map();
    for (const tr of tracks) {
      const nums = extractExplicitTrackUnitNumbers(tr, spec.first, spec.last);
      if (nums.length) {
        explicitById.set(tr.id, nums);
        if (tr.pk && !explicitByPk.has(tr.pk)) explicitByPk.set(tr.pk, nums);
      }
    }
    for (const tr of tracks) {
      if (!explicitById.has(tr.id) && tr.pk && explicitByPk.has(tr.pk)) {
        explicitById.set(tr.id, explicitByPk.get(tr.pk));
      }
    }
    analysis.set(gid, {
      spec,
      explicitById,
    });
  });
  return analysis;
}

function classifyBookVolumeUnits(item, rangeAnalysis, forBook = item.b) {
  const gid = item.gid || item.id;
  const info = rangeAnalysis?.get(gid);
  if (info && forBook === item.b) {
    const nums = info.explicitById.get(item.id);
    if (nums && nums.length) {
      return { exact: nums.map(n => `${info.spec.kind} ${bookNumberLabel(n)}`), rangeOnly: [] };
    }
    // A folder range is the only evidence for this recording, even if its
    // siblings have precise track titles.
    return { exact: [], rangeOnly: info.spec.labels };
  }
  return { exact: bookVolumes(item, forBook), rangeOnly: [] };
}

function groupBookUnitsWithRanges(items, getClassified, getOrder) {
  const map = new Map();
  const ensureEntry = (label) => {
    if (!map.has(label)) {
      map.set(label, {
        tracks: [], lessonKeys: new Set(), gids: new Set(),
        rangeTracks: [], rangeGids: new Set(), order: Infinity,
      });
    }
    return map.get(label);
  };
  for (const item of items) {
    const { exact, rangeOnly } = getClassified(item);
    for (const label of new Set(exact)) {
      const entry = ensureEntry(label);
      entry.tracks.push(item);
      entry.lessonKeys.add(item.pk || item.id);
      entry.gids.add(item.gid || item.id);
      entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
    }
    for (const label of new Set(rangeOnly)) {
      const entry = ensureEntry(label);
      entry.rangeTracks.push(item);
      entry.rangeGids.add(item.gid || item.id);
      entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
    }
  }
  const labels = [...map.keys()].sort((a, b) =>
    map.get(a).order - map.get(b).order || EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b));
  return { map, labels };
}

const chapterLabels = { פרק: "פרק", פרקים: "פרק" };
const simanLabels = { סימן: "סימן", סימנים: "סימן" };
const sectionLabels = { סעיף: "סעיף", סעיפים: "סעיף" };

function tanyaBookVolumes(it, volume) {
  const isIgeret = it.b === IGERET_HAKODESH;
  if (isIgeret) {
    // The edition joins two parts of the book. Keep an explicit Kuntres Acharon heading separate.
    const kuntres = /^(?:תניא\s*[-–—:]?\s*)?קונטרס אחרון(?=$|[\s:–—-])/.test(it.t) || volume.startsWith("קונטרס אחרון");
    if (kuntres) {
      const label = volume.replace(/^קונטרס אחרון\s*[-–—:]?\s*/, "");
      const units = numberedBookUnits(label, { ...chapterLabels, ...simanLabels });
      return units.length ? units.map(unit => `קונטרס אחרון — ${unit}`) : ["קונטרס אחרון"];
    }
    const named = IGERET_TITLE_UNIT.exec(volume);
    const number = named && bookUnitNumber(named[1]);
    if (number) return [`סימן ${bookNumberLabel(number)}`];
    return numberedBookUnits(volume, IGERET_SIGNS);
  }
  const units = numberedBookUnits(volume, chapterLabels);
  if (units.length) return units;
  // These titles explicitly name the chapter even where the source classified it with its introduction.
  if (it.b === "תניא — שער היחוד והאמונה") {
    const named = SHAAR_YICHUD_TITLE_UNIT.exec(it.t);
    const number = named && bookUnitNumber(named[1]);
    if (number) return [`פרק ${bookNumberLabel(number)}`];
  }
  if (volume === "הקדמת המלקט תניא הקדמת המלקט") return ["הקדמת המלקט"];
  return [];
}

function bookVolumesSingle(it) {
  const volume = printedBookVolume(it.b, it.v) || "כללי";
  let units = [];
  if (it.b.startsWith("תניא")) units = tanyaBookVolumes(it, volume);
  else if (it.b === HEMSHECH_AYEN_BEIS) units = numberedBookUnits(volume, simanLabels);
  else if (it.b === "ספר המאמרים מלוקט") {
    const sourceIndex = melukatVolumes.indexOf(volume);
    const labels = it.mas || [it.ma || it.sec || it.t];
    units = [...new Set(labels.flatMap(label => {
      const matchesVolume = (candidate, index) =>
        melukatContents[index].includes(melukatRecordingSection(it, candidate, label));
      if (sourceIndex >= 0 && matchesVolume(volume, sourceIndex)) return [volume];
      if (sourceIndex >= 0 && !it.y?.length) return [volume];
      const matches = melukatVolumes.filter(matchesVolume);
      return matches.length === 1 ? matches : sourceIndex >= 0 ? [volume] : [];
    }))];
  }
  if (!units.length && (it.b === HEMSHECH_SAMECH_VOV || it.b === HEMSHECH_AYEN_BEIS) && it.ma) {
    units = it.mas || [it.ma];
    if (it.b === HEMSHECH_SAMECH_VOV) {
      units = units.map(unit => unit.replace(/ - (תרס"[זח])$/, " ($1)"));
      units = units.flatMap(unit => {
        if (unit === 'כל השונה הלכות (תרס"ז)') return ["כל השונה הלכות"];
        if (unit === 'בסוכות תשבו - ביום השמיני (תרס"ז)') {
          return ['בסוכות תשבו (תרס"ז)', 'ביום השמיני עצרת (תרס"ז)'];
        }
        return [unit];
      });
    }
  }
  if (it.b === HEMSHECH_AYEN_BEIS && volume === 'ואלה שמות העת"ר - וידבר אלקים העת"ר') {
    if (it.t.includes("ואלה שמות")) units = ['ואלה שמות העת"ר'];
    else if (it.t.includes("וידבר אלקים")) units = ['וידבר אלקים העת"ר'];
  }
  if (!units.length) units = [volume];
  return units;
}

function itemMatchesBook(it, book) {
  return book === "all" || it.b === book || !!it.dups?.some(d => d.b === book);
}

function dupBookItemView(it, d) {
  const sameB = !d.b || d.b === it.b;
  return {
    ...it,
    ...d,
    b: d.b || it.b,
    v: d.v || (sameB ? it.v : ""),
    sec: d.sec || (sameB ? it.sec : ""),
    ma: d.ma || (sameB ? it.ma : undefined),
    mas: (sameB && !d.ma) ? it.mas : d.mas,
  };
}

function bookVolumes(it, forBook = it.b) {
  const isDefaultBook = !forBook || forBook === it.b;
  let units = isDefaultBook ? bookVolumeCache.get(it) : null;
  if (units) return units;
  const merged = isDefaultBook ? [...bookVolumesSingle(it)] : [];
  if (it.dups?.length) {
    for (const d of it.dups) {
      const dBook = d.b || it.b;
      if (dBook === (forBook || it.b) && (d.b || d.v || d.sec || d.ma)) {
        const dView = dupBookItemView(it, d);
        const lMap = rangeLabelsForBook(dBook);
        const rSpec = lMap && d.v ? parseUnitRangeSpec(printedBookVolume(dBook, d.v) || "", lMap) : null;
        const dUnits = rSpec && rSpec.last > rSpec.first
          ? extractExplicitTrackUnitNumbers(d, rSpec.first, rSpec.last).map(n => `${rSpec.kind} ${bookNumberLabel(n)}`)
          : bookVolumesSingle(dView);
        for (const u of dUnits) {
          if (u && u !== "כללי" && !merged.includes(u)) merged.push(u);
        }
      }
    }
  }
  if (isDefaultBook) bookVolumeCache.set(it, merged);
  return merged;
}

function bookSectionsSingle(it, volume) {
  if (volume === 'ספר השיחות תשנ"ב') {
    const section = seferHasichos5752Section(it);
    if (section) return [section];
  }
  if (it.b === "ספר המאמרים מלוקט" && volume !== it.v) {
    return (it.mas || [it.ma || it.sec || it.t]).map(label => melukatRecordingSection(it, volume, label));
  }
  const section = it.sec || it.t;
  let units = it.b === "קונטרסים" ? numberedBookUnits(section, sectionLabels) : [];
  if (!units.length) units = it.mas || [it.ma || section];
  if (it.b === "ליקוטי שיחות" && it.v === 'חלק י"ז' && /^Parshas Tazriah-Hachodesh\b/i.test(it.ot || it.t)) {
    units = ["תזריע — פרשת החודש"];
  }
  if (it.b === "ליקוטי שיחות" && it.v === "חלק ו" && /^YISRO 6 2\b/i.test(it.ot || it.t)) {
    units = ["יתרו — שיחה ב"];
  }
  if (it.b === "ספרי המאמרים וקונטרסים" && it.v === 'ספר המאמרים תש"ח' && it.sec === 'תשרי תש"ח') {
    if (/\[OLOH ELOKIM\]/i.test(it.ot || it.t)) units = ["עלה אלקים בתרועה"];
    if (/\[ZEH HAYOM\]/i.test(it.ot || it.t)) units = ["זה היום תחילת מעשיך"];
    if (/\[SHIR H-END KI CHELK\]/i.test(it.ot || it.t)) units = ["שיר המעלות ממעמקים", "כי חלק הוי׳ עמו"];
  }
  return units.map(label => it.b === "ספר המאמרים מלוקט"
    ? melukatRecordingSection(it, it.v, label) : printedSection(it.b, label, it.v));
}

function bookSections(it, volume = it.v, forBook = it.b) {
  const isDefaultBook = !forBook || forBook === it.b;
  let units = (isDefaultBook && volume === it.v) ? bookSectionCache.get(it) : null;
  if (units) return units;
  const out = isDefaultBook ? [...bookSectionsSingle(it, volume)] : [];
  if (it.dups?.length) {
    for (const d of it.dups) {
      const dBook = d.b || it.b;
      if (dBook === (forBook || it.b) && (d.b || d.v || d.sec || d.ma)) {
        const dView = dupBookItemView(it, d);
        const dv = dView.v;
        if (dv === volume || printedBookVolume(dBook, dv) === volume || (!isDefaultBook && bookVolumesSingle(dView).includes(volume))) {
          const extra = bookSectionsSingle(dView, volume);
          for (const s of extra) {
            if (s && !out.includes(s)) out.push(s);
          }
        }
      }
    }
  }
  if (isDefaultBook && volume === it.v) bookSectionCache.set(it, out);
  return out;
}

function bookContentsSortKey(label) {
  if (label === "הקדמת המלקט") return "0_0001";
  const numbered = /^(פרק|סימן|סעיף) (\S+)$/.exec(label);
  const number = numbered && bookUnitNumber(numbered[2]);
  if (number) return "0_" + String(number + 10).padStart(5, "0");
  if (/^קונטרס אחרון/.test(label)) return "6_" + label;
  if (/^פרקים שונים$|^כמה פרקים$|^כל הפרקים/.test(label)) return "8_" + label;
  return drillSortKey(label).replace(/^0_(\d{4})$/, "0_0$1");
}

function bookSectionOrder(item) {
  if (item.mo != null) return item.mo;
  if (item.b !== "תורה אור" && item.b !== "לקוטי תורה") return undefined;
  const sectionParsha = item.sec.includes("›") ? item.sec.split("›", 1)[0].trim() : "";
  const titleParsha = /פרשת\s+(.+?)\s+ד["״]ה/.exec(item.t)?.[1] || "";
  const parsha = (sectionParsha || titleParsha).replace(/^אחרי$/, "אחרי מות").replace("כי תבא", "כי תבוא");
  const order = PARSHA_ORDER.indexOf(parsha);
  return order < 0 ? undefined : order;
}

function countLogicalLessons(items) {
  const keys = new Set();
  for (const x of items) keys.add(x.pk || x.id);
  return keys.size;
}

function groupTracksIntoLessons(tracks) {
  const byPk = new Map();
  for (const t of tracks) {
    if (!t.pk) continue;
    let arr = byPk.get(t.pk);
    if (!arr) { arr = []; byPk.set(t.pk, arr); }
    arr.push(t);
  }
  const units = [];
  const consumedPk = new Set();
  for (const t of tracks) {
    const pairArr = t.pk ? byPk.get(t.pk) : null;
    if (pairArr && pairArr.length === 2) {
      if (consumedPk.has(t.pk)) continue;
      consumedPk.add(t.pk);
      const p0 = pairArr[0], p1 = pairArr[1];
      const swap = p0.sd === "B" && p1.sd !== "B";
      const sorted = swap ? [p1, p0] : pairArr;
      units.push({
        type: "pair",
        pk: t.pk,
        sideA: sorted[0],
        sideB: sorted[1],
        tracks: sorted,
        title: sorted[0].pt || sorted[1].pt || sorted[0].t,
      });
    } else {
      units.push({ type: "single", item: t, tracks: [t], title: t.t });
    }
  }
  return units;
}

function groupBookUnits(items, getLabels, getOrder) {
  const map = new Map();
  for (const item of items) {
    for (const label of new Set(getLabels(item))) {
      if (!map.has(label)) map.set(label, { tracks: [], lessonKeys: new Set(), gids: new Set(), order: Infinity });
      const entry = map.get(label);
      entry.tracks.push(item);
      entry.lessonKeys.add(item.pk || item.id);
      entry.gids.add(item.gid || item.id);
      entry.order = Math.min(entry.order, getOrder(item) ?? Infinity);
    }
  }
  const labels = [...map.keys()].sort((a, b) =>
    map.get(a).order - map.get(b).order || EN_COLLATOR.compare(bookContentsSortKey(a), bookContentsSortKey(b)) || HE_COLLATOR.compare(a, b));
  return { map, labels };
}

const _tanyaUnitsCache = new WeakMap();
function extractTanyaUnitsFromTrack(tr, bookName) {
  const isDefault = !bookName || bookName === tr.b;
  if (isDefault) {
    const cached = _tanyaUnitsCache.get(tr);
    if (cached) return cached;
  }
  const isIgeret = bookName === IGERET_HAKODESH;
  const maxN = isIgeret ? 32 : (bookName && bookName.includes("שער היחוד") ? 12 : 53);
  const nounWord = isIgeret ? "סימן" : "פרק";
  const vols = bookVolumes(tr, bookName).filter((v) => v && !/^(?:כללי|פרקים שונים|כמה פרקים|שיעורים לפי פרשיות|כל הפרקים)/.test(v));
  let result;
  if (vols.length) {
    result = vols;
  } else if (tr.v === "שיעורים לפי פרשיות" || /PHONE/i.test(tr.ts || tr.ser || "")) {
    result = [];
  } else {
    const rawT = String(tr.t || "").replace(/^\[[^\]]+\][^—–-]*[—–-]\s*/, "").trim();
    if (/hakdama|הקדמה/i.test(rawT) && /\b0?01\b/.test(rawT)) {
      result = ["הקדמה"];
    } else {
      const nums = [];
      const pushNum = (n) => { if (n >= 1 && n <= maxN && !nums.includes(n)) nums.push(n); };
      for (const m of rawT.matchAll(/(?:Likutei Amarim|Shaar Haichud|TANIA|Igeres Hakodesh)\s*0?(\d{1,2})(?:\s*[-–,]+\s*0?(\d{1,2}))?/gi)) {
        pushNum(Number(m[1]));
        if (m[2]) pushNum(Number(m[2]));
      }
      if (!nums.length) {
        const mLead = rawT.match(/^0?(\d{1,2})(?=\s|[a-d]?\b|\[|[-–,])/i);
        if (mLead) pushNum(Number(mLead[1]));
      }
      if (!nums.length) result = [];
      else {
        nums.sort((a, b) => a - b);
        result = nums.map((n) => `${nounWord} ${numToHebOrder(n)}`);
      }
    }
  }
  if (isDefault) _tanyaUnitsCache.set(tr, result);
  return result;
}

module.exports = {
  bookHasMultiMaamar, buildRangeSeriesAnalysis, classifyBookVolumeUnits, groupBookUnitsWithRanges, groupBookUnits,
  bookVolumes, bookSections, bookSectionOrder, bookContentsSortKey, itemMatchesBook, extractTanyaUnitsFromTrack,
  groupTracksIntoLessons, countLogicalLessons, parseUnitRangeSpec, rangeLabelsForBook,
};
