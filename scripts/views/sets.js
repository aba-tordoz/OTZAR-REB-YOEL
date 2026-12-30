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
    l.parts.sort((a, b) => SIDES.indexOf(a.p.side || " ") - SIDES.indexOf(b.p.side || " ") || a.p.piece - b.p.piece);
    l.d = sum(l.parts);
  }
  return lessons;
}

/* same: lists of ids proven to be one recording although the sources do not link them (scripts/content/same_recordings.json) */
function buildClusters(items, same = []) {
  const parent = new Map(items.map(it => [it.id, it.id]));
  const find = id => { let r = id; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(id) !== r) { const n = parent.get(id); parent.set(id, r); id = n; } return r; };
  for (const it of items) if (it.dupOf && parent.has(it.dupOf)) parent.set(find(it.id), find(it.dupOf));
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
  return { of: it => (parent.has(it.id) ? find(it.id) : it.id), members, join, twins: new Set() };
}

/* Two recordings of one folder that are proven to be one file, saved twice: equal to the second, lesson by lesson and side
   by side, and nothing known about them disagrees. One lesson must also have the same source title. Several lessons must
   not all be of one length: many tapes were copied in pieces of a fixed length, so 2826 + 2826 seconds proves nothing. */
const FACTS = ["l", "sy", "loc"];
const told = v => (Array.isArray(v) ? [...v].sort().join() : v || "");
const agree = (a, b) => FACTS.every(k => !told(a[k]) || !told(b[k]) || told(a[k]) === told(b[k]));
const source = it => (it.ot || it.t).toLowerCase().replace(/\s*(?:\(\d{1,2}\)|- copy)\s*$/, "").replace(/\s+/g, "");
function sameFile(a, b) {
  if (a.lessons.length !== b.lessons.length) return null;
  const pairs = [];
  for (const [i, x] of a.lessons.entries()) {
    const y = b.lessons[i];
    if (x.parts.length !== y.parts.length) return null;
    x.parts.forEach((p, k) => pairs.push([p.it, y.parts[k].it]));
  }
  if (!pairs.every(([x, y]) => x.d && x.d === y.d && agree(x, y))) return null;
  const proven = a.lessons.length > 1 ? new Set(a.lessons.map(l => l.d)).size > 1 : pairs.every(([x, y]) => source(x) === source(y));
  return proven ? pairs : null;
}
/* The second file stays as a spare copy, and what is known about one of them is known about the other. */
function joinSameFiles(vols, clusters) {
  let joined = 0;
  for (const vol of vols) for (const u of vol.units) {
    const sets = unitSets([...new Set([...u.tracks, ...u.range])], clusters);
    sets.forEach((a, i) => sets.slice(i + 1).forEach(b => {
      const pairs = sameFile(a, b);
      if (!pairs) return;
      if (pairs.some(([x, y]) => clusters.of(x) !== clusters.of(y))) joined++;
      for (const s of [a, b]) clusters.twins.add(s.items[0]);
      for (const [x, y] of pairs) {
        clusters.join(x, y);
        for (const k of FACTS) if (told(x[k])) y[k] = x[k]; else if (told(y[k])) x[k] = y[k];
      }
    }));
  }
  return joined;
}

/* All sets of one unit, whole, without the ones that a fuller set already contains. */
function unitSets(tracks, clusters) {
  const byKey = new Map();
  for (const it of tracks) { const k = setKey(it); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(it); }
  let sets = [...byKey].map(([key, list]) => {
    const lessons = toLessons(list, clusters.of);
    return { key, items: list, lessons, clusters: new Set(list.map(clusters.of)), d: lessons.reduce((n, l) => n + l.d, 0), absorbed: [] };
  });
  sets.sort((a, b) => b.clusters.size - a.clusters.size || direct(b) - direct(a) || known(b) - known(a) || (a.key < b.key ? -1 : 1));
  const kept = [];
  for (const s of sets) {
    const host = kept.find(k => [...s.clusters].every(c => k.clusters.has(c)));
    if (!host) { kept.push(s); continue; }
    host.absorbed.push(s);
    if (clusters.twins.has(s.items[0]) && host.clusters.size === s.clusters.size) (host.also ??= []).push(s.key);      // stands for it in its series too
  }
  return kept;
}

const known = s => s.items.filter(it => it.l?.length).length / s.items.length;
const direct = s => s.items.filter(it => it.au).length / s.items.length;

module.exports = { setKey, trackNumbers, toLessons, buildClusters, unitSets, joinSameFiles, direct };
