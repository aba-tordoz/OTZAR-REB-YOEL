/* Corrections proven one by one (scripts/content/edits/*.json): a list of
     { "ids": [...], "to": ["shelf|volume|unit", ...], "sy": "תשס\"ח", "loc": "...", "l": ["he"], "set": "a", "why": "the proof" }
   ids   recordings, in playing order when "set" is given
   to    where they belong ("shelf|unit" in a shelf without volumes); a unit that does not exist yet is created
   sy, loc, l   year given, place, language ("" or [] = not known)
   set   play these ids as one recording set, in this order
   one   true: a machine cut one recording into these files; they play as one lesson, in this order
   copies   true: these files are copies of other recordings, so one with the length and the title of another in its folder is the same (sets.js)
   A copy of a corrected recording follows it, unless it has a correction of its own. */
"use strict";
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..", "content", "edits");

const plain = s => String(s || "").replace(/["'״׳]/g, "").replace(/[-–—־]/g, " ").replace(/\s+/g, " ").trim();
const splitTarget = t => { const p = t.split("|"); return p.length > 2 ? { shelf: p[0], volume: p[1], unit: p.slice(2).join("|") } : { shelf: p[0], volume: null, unit: p[1] }; };

function load(dir = DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).map(e => ({ ...e, file: f })));
}

function apply(items, clusters, edits) {
  const byId = new Map(items.map(it => [it.id, it])), own = new Set(), missing = [];
  for (const e of edits) e.ids.forEach((id, n) => {
    const it = byId.get(id);
    if (!it) return missing.push(`${e.file}: no recording ${id}`);
    if (e.to?.length) { it.at = e.to.map(splitTarget); own.add(it); }
    if (e.sy !== undefined) it.sy = e.sy;
    if (e.loc !== undefined) it.loc = e.loc;
    if (e.l !== undefined) it.l = e.l;
    if (e.copies) it.copies = true;
    if (e.one) it.one = { key: `edit:${e.file}:${e.ids[0]}`, n: n + 1 };
    if (e.set) { it.setKey = `edit:${e.file}:${e.set}`; it.at_n = n + 1; }
  });
  for (const group of clusters.members.values()) {
    const lead = group.find(it => own.has(it));
    if (lead) for (const it of group) if (!it.at) it.at = lead.at;
  }
  if (missing.length) throw new Error(missing.slice(0, 20).join("\n"));
}

const same = (a, b) => a === b || plain(a) === plain(b);
function findVolume(vols, name) { return name === null ? vols[0] : vols.find(v => v.raw === name) || vols.find(v => same(v.raw, name) || same(v.name, name)); }
function findUnit(vol, label) { return vol.units.find(u => u.label === label) || vol.units.find(u => same(u.label, label)); }

/* Puts the corrected recordings of a shelf into its folders, and joins folders that are one ("into" in unit_names.json) */
function place(shelf, vols, items, names) {
  for (const it of items) for (const at of it.at || []) {
    if (at.shelf !== shelf.slug) continue;
    let vol = findVolume(vols, at.volume);
    if (!vol) vols.push(vol = { name: at.volume || "", raw: at.volume || "", units: [] });
    let unit = findUnit(vol, at.unit);
    if (!unit) vol.units.push(unit = { label: at.unit, note: "", number: "", extra: !!shelf.raw, tracks: [], range: [] });
    unit.tracks.push(it);
  }
  for (const vol of vols) for (const unit of [...vol.units]) {
    const into = names[`${vol.raw}|${unit.label}`]?.into;
    if (!into) continue;
    const [v, label] = into.includes("|") ? [findVolume(vols, into.split("|")[0]), into.split("|").slice(1).join("|")] : [vol, into];
    if (!v) throw new Error(`${shelf.slug}: no volume for "${into}"`);
    let host = findUnit(v, label);
    if (host === unit) continue;
    if (!host) { unit.label = label; if (v !== vol) { vol.units.splice(vol.units.indexOf(unit), 1); v.units.push(unit); } continue; }
    host.tracks.push(...unit.tracks); host.range.push(...unit.range);
    vol.units.splice(vol.units.indexOf(unit), 1);
  }
  return vols.filter(v => v.units.length);
}

module.exports = { load, apply, place, splitTarget, findVolume, findUnit };
