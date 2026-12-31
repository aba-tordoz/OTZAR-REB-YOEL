/* Recording sets ("albums") and lessons ("songs") inside one unit.
   - the two sides of a tape become one lesson that plays as one piece
   - a set is always shown whole, also when some of its recordings have a copy elsewhere
   - a set whose lessons all exist in a fuller set of the same unit is folded into it as a spare copy */
"use strict";
const { parsePart, NATURAL } = require("./naming.js");

const TRUST_ORD = new Set(["heichal", "otzer", "podcast_study", "podcast_fabrenguen", "podcast_tanya", "podcast_chazara", "video_chasidut", "monsey", "merkaz_anash"]);
const SIDES = " אבגדהו";

function setKey(it) {
  if (it.setKey) return it.setKey;
  // One Tanya course is split over folders per chapter; its course name keeps it together
  if (it.ts && it.b.startsWith("תניא")) return `course:${it.b}|${it.ts}`;
  if (it.src === "r2_archive") {
    const m = /_([0-9a-f]{6})$/.exec(it.gid || "");
    if (m) return "r2_" + m[1];
  }
  return it.gid || it.id;
}

/* The number a recording carries inside its set: "חלק 11, צד ב' (2)" -> [11] */
function trackNumbers(tape) {
  const s = tape.replace(/\(\s*עמ['׳][^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ");
  const part = /חלק\s+(\d[\d\-–, ]*)(?!.*חלק\s+\d)/.exec(s);
  const raw = part ? part[1] : /#\s*(\d+)/.exec(s)?.[1]
    ?? /(?:^|[—–-]\s*)(\d{1,3}(?:[-–,]\s*\d{1,3})*)\s*(?=$|[א-ת(])/.exec(s)?.[1]
    ?? /\s(\d{1,3})(?:\s*\(\d+\))?\s*$/.exec(s)?.[1]
    ?? /^(\d{1,3}(?:[-–]\d{1,3})*)\b/.exec(s)?.[1];
  const nums = raw ? raw.split(/[^\d]+/).filter(Boolean).map(Number) : [];
  const piece = /\((\d{1,2})\)\s*$/.exec(s);
  if (piece) nums.push(+piece[1]);
  return nums;
}

function compareNumbers(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1, y = b[i] ?? -1;
    if (x !== y) return (a.length ? 0 : 1) - (b.length ? 0 : 1) || x - y;
  }
  return 0;
}

/* דרך מצותיך: tapes of an hour and a half that a machine cut into six equal quarters, "05(5)-4" is the fourth of tape 5 */
const CUT = /(?:^|— )(\d{1,2}[AB]?)\([^()]*\)-([1-9])$/;
function cutOf(it) {
  const m = it.b === "דרך מצותיך" && it.d < 1000 && CUT.exec(it.ot || it.t);
  return m && { key: "cut:" + m[1], n: +m[2] };
}

/* Which whole lesson a quarter was cut out of, and where in it. The sound led to a lesson for most of them. Quarters with hardly any speech were led astray:
   a lesson belongs to the tape that most of its quarters are of, and one that points to a lesson of another tape follows the quarter before it.
   By hand, by the names and lengths of the files: the two sides of these tapes also lie there whole. */
const SIDES_OF = { "דין עבד עברי|cut:2": ["r2_d3b599e2", "r2_d3b599e2", "r2_e0fd9d0c", "r2_e0fd9d0c"], "דין עבד עברי|cut:9": [null, null, "r2_9eae1c03", "r2_9eae1c03"] };
function placeQuarters(items) {
  const tapes = new Map(), owner = new Map(), all = new Set(items.map(it => it.id));
  for (const it of items) {
    const c = cutOf(it), tape = c && `${it.ma || it.sec}|${c.key}`;
    if (!c) continue;
    const rows = tapes.get(tape) || tapes.set(tape, []).get(tape), row = rows[c.n] ||= { its: [], to: "" };
    row.its.push(it);
    if (it.dupOf) { row.to = it.dupOf; const n = owner.get(it.dupOf) || owner.set(it.dupOf, new Map()).get(it.dupOf); n.set(tape, (n.get(tape) || 0) + 1); }
  }
  const places = new Map();
  for (const [tape, rows] of tapes) {
    const from = new Map();
    let before = "";
    rows.forEach((row, n) => {
      const hand = SIDES_OF[tape]?.[n - 1], lengths = row.its.map(it => it.d);
      const mine = to => [...owner.get(to)].sort((a, b) => b[1] - a[1] || NATURAL.compare(a[0], b[0]))[0][0] === tape;
      const to = hand && all.has(hand) ? hand : row.to && mine(row.to) ? row.to : before;
      before = to;
      if (to && !from.has(to)) from.set(to, n);
      for (const it of row.its) places.set(it, { to, start: to ? (n - from.get(to)) * lengths[0] : 0 });
    });
  }
  return places;
}

function orderTracks(tracks) {
  const rows = tracks.map(it => { const p = parsePart(it); return { it, p, n: trackNumbers(p.tape) }; });
  const trust = tracks.every(it => TRUST_ORD.has(it.src));
  rows.sort((a, b) => (a.it.at_n || 0) - (b.it.at_n || 0) || (trust ? (a.it.ord || 0) - (b.it.ord || 0) : 0)
    || compareNumbers(a.n, b.n)
    || NATURAL.compare(a.p.tape, b.p.tape)
    || SIDES.indexOf(a.p.side || " ") - SIDES.indexOf(b.p.side || " ")
    || a.p.piece - b.p.piece
    || (a.it.ord || 0) - (b.it.ord || 0)
    || (a.it.id < b.it.id ? -1 : 1));
  return rows;
}

const sum = parts => parts.reduce((n, p) => n + (p.it.d || 0), 0);

/* rows (ordered) -> lessons: [{ parts: [item...], d }] ; clusterOf tells which recordings are copies of each other */
function toLessons(tracks, clusterOf) {
  const rows = orderTracks(tracks);
  const lessons = [];
  const open = new Map();
  for (const row of rows) {
    const { it, p } = row;
    // "צד א' (2)" as long as a full tape side is a second tape, not a second piece of the first
    const tape = p.piece > 0 && (it.d || 0) > 35 * 60 ? p.tape + " #" + p.piece : p.tape;
    const one = it.one || cutOf(it), whole = one && lessons.find(l => l.one === one.key && one.n - l.last <= 1);
    if (whole) {                                            // the next piece of a recording that was cut; where one is missing, a new lesson begins
      const last = whole.parts[whole.parts.length - 1];
      if (one.n === whole.last) last.spare.push(it); else { whole.parts.push({ it, p, spare: [] }); whole.last = one.n; }
      continue;
    }
    if (one) { lessons.push({ parts: [{ it, p, spare: [] }], n: row.n, one: one.key, last: one.n }); continue; }
    const key = it.pk ? "pk:" + it.pk : p.side ? "tape:" + tape : "";
    const lesson = key && open.get(key);
    if (lesson) {
      // two sides can both be copies of one long recording: they are still two sides
      const twin = lesson.parts.find(x => (clusterOf(x.it) === clusterOf(it) && (x.p.side === p.side || !x.p.side || !p.side)) || (x.p.side === p.side && x.p.piece === p.piece));
      if (twin) {
        if (clusterOf(twin.it) === clusterOf(it) || Math.abs((twin.it.d || 0) - (it.d || 0)) < 4) { twin.spare.push(it); continue; }
      } else if (p.piece === -1 && SIDES.indexOf(p.side) > 2 && (it.d || 0) > 25 * 60) {
        // "1ג" as long as a full side is a lesson of its own
      } else {
        lesson.parts.push({ it, p, spare: [] });
        continue;
      }
    }
    // the same recording saved twice in one folder
    const again = lessons.find(l => l.parts.length === 1 && clusterOf(l.parts[0].it) === clusterOf(it) && l.parts[0].p.side === p.side);
    if (again) { again.parts[0].spare.push(it); continue; }
    const made = { parts: [{ it, p, spare: [] }], n: row.n };
    lessons.push(made);
    if (key) open.set(key, made);
  }
  for (const l of lessons) {
    if (!l.one) l.parts.sort((a, b) => SIDES.indexOf(a.p.side || " ") - SIDES.indexOf(b.p.side || " ") || a.p.piece - b.p.piece);
    l.d = sum(l.parts);
  }
  return lessons;
}

/* same: lists of ids proven to be one recording although the sources do not link them (scripts/content/same_recordings.json) */
function buildClusters(items, same = []) {
  const parent = new Map(items.map(it => [it.id, it.id]));
  const find = id => { let r = id; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(id) !== r) { const n = parent.get(id); parent.set(id, r); id = n; } return r; };
  const quarters = placeQuarters(items);
  for (const it of items) { const to = quarters.has(it) ? quarters.get(it).to : it.dupOf; if (to && parent.has(to)) parent.set(find(it.id), find(to)); }
  /* a quarter of a tape in the bucket is the file of Drive with the same name and length, whose sound was found inside a whole lesson */
  const cuts = new Map();
  for (const it of items) { const c = cutOf(it); if (c) { const k = `${it.ma || it.sec}|${c.key}|${c.n}`; if (!cuts.has(k)) cuts.set(k, it); else if (Math.abs(cuts.get(k).d - it.d) <= 1) parent.set(find(it.id), find(cuts.get(k).id)); } }
  for (const [first, ...rest] of same) for (const id of rest) if (parent.has(first) && parent.has(id)) parent.set(find(id), find(first));
  const members = new Map();
  for (const it of items) { const r = find(it.id); if (!members.has(r)) members.set(r, []); members.get(r).push(it); }
  const join = (a, b) => {
    const to = find(a.id), from = find(b.id);
    if (to === from) return;
    parent.set(from, to);
    members.get(to).push(...members.get(from));
    members.delete(from);
  };
  const first = new Map(items.map(it => [it.id, find(it.id)]));
  /* first: the copies the sources know of. join adds those of joinSameFiles, and twins says which lesson each of them is. series: how many recordings a set has in the whole book. */
  return { quarters, of: it => (parent.has(it.id) ? find(it.id) : it.id), first: it => first.get(it.id) || it.id, members, join, twins: new Map(), series: new Map() };
}

/* Two recordings of one folder that are proven to be one, saved twice: every lesson of the shorter one is in the fuller one,
   equal to the second, side by side, and nothing known about them disagrees. Equal lengths are a proof only for two or more
   lessons that stand one after the other in the fuller one too, and that are not all of one length: many tapes were copied in
   pieces of a fixed length, so 2826 + 2826 seconds proves nothing. Otherwise the source titles must be the same as well, and one
   lesson out of a fuller recording also needs a note that calls it a copy ("copies" in scripts/content/edits).
   With such a note a second more or less is only the rounding of another source. */
const FACTS = ["l", "sy", "loc"];
const told = v => (Array.isArray(v) ? [...v].sort().join() : v || "");
const agree = (a, b) => FACTS.every(k => !told(a[k]) || !told(b[k]) || told(a[k]) === told(b[k]));
const source = it => (it.ot || it.t).toLowerCase().replace(/\s*(?:\(\d{1,2}\)|- copy)\s*$/, "").replace(/\s+/g, "");
const tail = it => source(it).replace(/^.*—/, "").replace(/(?<!\d)0+(?=\d)/g, "").replace(/[^a-z0-9א-ת]/g, "");      // without the name of its source folder; "009-10" is "9-10"
const variety = list => new Set(list).size;
function sameFile(a, b) {
  const x = a.lessons.flatMap(l => l.parts.map(p => p.it)), y = b.lessons.flatMap(l => l.parts.map(p => p.it));
  const equal = (p, q, off = 0) => p.d && Math.abs(p.d - q.d) <= off && agree(p, q);
  if (x.length > y.length || !x.every(p => y.some(q => equal(p, q, 1)))) return null;
  const pairs = list => (list.every(Boolean) && variety(list) === x.length ? x.map((p, i) => [p, list[i]]) : null);
  const several = a.lessons.length > 1 && variety(a.lessons.map(l => l.d)) > 1, copies = x.every(p => p.copies) || y.every(q => q.copies);
  if (!several && !copies) return a.lessons.length === 1 && b.lessons.length === 1 && x.length === y.length && x.every((p, i) => equal(p, y[i]) && source(p) === source(y[i])) ? pairs(y) : null;
  if (several) {
    const shape = s => s.lessons.map(l => l.parts.length), starts = b.lessons.map((_, i) => shape(b).slice(0, i).reduce((n, k) => n + k, 0));
    const whole = i => shape(b).slice(starts.indexOf(i), starts.indexOf(i) + a.lessons.length).join() === shape(a).join();      // the same lessons, and not only the same files
    const runs = y.map((_, i) => i).filter(i => x.every((p, k) => y[i + k] && equal(p, y[i + k])) && (whole(i) || variety(x.map(p => p.d)) > 3));
    if (runs.length === 1) return pairs(x.map((_, k) => y[runs[0] + k]));
  }
  const alone = p => { const like = y.filter(q => equal(p, q)); return like.length === 1 ? like[0] : null; };
  return pairs(x.map(p => y.find(q => equal(p, q, copies ? 1 : 0) && tail(p) === tail(q)))) || (several && copies ? pairs(x.map(alone)) : null);
}
/* The second file stays as a spare copy, and what is known about one of them is known about the other. */
function joinSameFiles(vols, clusters) {
  let joined = 0;
  for (const it of new Set(vols.flatMap(v => v.units.flatMap(u => u.tracks)))) clusters.series.set(setKey(it), (clusters.series.get(setKey(it)) || 0) + 1);
  for (const vol of vols) for (const u of vol.units) {
    const sets = unitSets([...new Set([...u.tracks, ...u.range])], clusters);
    sets.forEach((b, i) => sets.slice(i + 1).forEach(a => {      // the fuller one comes first
      const pairs = sameFile(a, b) || sameFile(b, a);
      if (!pairs) return;
      if (pairs.some(([x, y]) => clusters.of(x) !== clusters.of(y))) joined++;
      for (const [x, y] of pairs) {
        for (const [p, q] of [[x, y], [y, x]]) clusters.twins.set(p, [...clusters.twins.get(p) || [], q]);
        clusters.join(x, y);
        for (const k of FACTS) if (told(x[k])) y[k] = x[k]; else if (told(y[k])) x[k] = y[k];
      }
    }));
  }
  return joined;
}

/* All sets of one unit, whole, without the ones that a fuller set already contains. */
function unitSets(all, clusters) {
  /* a quarter hour that is known to be cut out of a whole lesson of this folder is not offered beside it: its link opens the lesson */
  const wholes = new Set(all.filter(it => !cutOf(it) && it.d > 1200).map(clusters.first)), cut = all.filter(it => cutOf(it) && wholes.has(clusters.first(it)));
  const tracks = cut.length ? all.filter(it => !cut.includes(it)) : all;
  const byKey = new Map();
  for (const it of tracks) { const k = setKey(it); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(it); }
  let sets = [...byKey].map(([key, list]) => {
    const lessons = toLessons(list, clusters.first);
    return { key, items: list, lessons, clusters: new Set(list.map(clusters.first)), d: lessons.reduce((n, l) => n + l.d, 0), absorbed: [] };
  });
  sets.sort((a, b) => b.clusters.size - a.clusters.size || direct(b) - direct(a) || known(b) - known(a) || (a.key < b.key ? -1 : 1));
  const played = s => s.lessons.flatMap(l => l.parts.map(p => p.it));      // the other items are second copies of these
  const twin = (i, k) => clusters.twins.get(i)?.some(t => k.items.includes(t));
  const holds = (k, s) => played(s).every(i => k.clusters.has(clusters.first(i)) || twin(i, k));
  const more = (k, s) => played(k).length - played(s).length || (clusters.series.get(k.key) || 0) - (clusters.series.get(s.key) || 0);
  sets.forEach((s, i) => {                                 // of two that are one recording, the one that plays more goes first, or that belongs to the longer series
    const j = sets.findIndex((k, n) => n > i && s.items.some(x => twin(x, k)) && more(k, s) > 0 && holds(k, s));
    if (j > 0) [sets[i], sets[j]] = [sets[j], s];
  });
  const kept = [];
  for (const s of sets) {
    const host = kept.find(k => holds(k, s));
    if (!host) { kept.push(s); continue; }
    host.absorbed.push(s);
    if (s.items.some(i => twin(i, host))) (host.also ??= []).push(s.key);      // stands for it in its series too
  }
  if (cut.length) {
    const host = kept.filter(k => cut.some(it => k.clusters.has(clusters.first(it)))).sort((a, b) => b.d - a.d)[0];
    host.absorbed.push({ key: setKey(cut[0]), items: cut, lessons: [], clusters: new Set(), d: 0, absorbed: [] });
  }
  return kept;
}

const known = s => s.items.filter(it => it.l?.length).length / s.items.length;
const direct = s => s.items.filter(it => it.au).length / s.items.length;

module.exports = { TRUST_ORD, agree, source, tail, cutOf, setKey, trackNumbers, toLessons, buildClusters, unitSets, joinSameFiles, direct };
