/* Folder names in links of the previous site (?cat=..&b=..&v=..&sec=..&ma=..) -> where those recordings are now.
     "abc"            the folder abc of the same shelf
     3                the shelf, opened at its volume 3
     "/other/abc"     another shelf
   A name that is spread over a whole shelf is left out: the link opens the shelf. */
"use strict";

const plain = s => String(s || "").replace(/["'״׳’“”]/g, "").replace(/[-–—־]/g, " ").replace(/\s+/g, " ").trim();
const add = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
const tally = list => { const m = new Map(); for (const x of list) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };

function addressMap(items, cats, where, books, labels) {
  const unitsOf = new Map();                               // shelf -> lesson -> its folders
  for (const [slug, b] of books) {
    const at = new Map();
    b.u.forEach((u, i) => { for (const s of [...u[4], ...u[5]]) for (const l of b.s[s][2]) if (!at.get(l)?.includes(i)) add(at, l, i); });
    unitsOf.set(slug, at);
  }
  const names = new Map(), raw = new Map();
  for (const it of items) {
    const home = cats[it.cat === "ספרים" ? `${it.cat}|${it.r}|${it.b}` : `${it.cat}||`];
    if (!home) continue;
    if (!names.has(home)) names.set(home, new Map());
    const map = names.get(home), [slug, lesson] = where.get(it.id), place = { slug, units: unitsOf.get(slug).get(lesson) || [] };
    if (it.cat !== "ספרים" && it.b) add(map, it.b, place);
    if (it.v) add(map, it.v, place);
    for (const name of new Set([it.sec, it.ma, ...(it.mas || [])].flat().filter(Boolean))) {
      if (name === it.v) continue;
      add(map, name, place);
      if (it.v) add(map, `${it.v}|${name}`, place);
    }
  }
  for (const [slug, vol, label, unit] of labels) { add(raw, `${slug}|${label}`, unit); add(raw, `${slug}|${vol}|${label}`, unit); }

  function resolve(home, name, places) {
    const go = (slug, tail) => (slug === home ? tail : `/${slug}${typeof tail === "number" ? `?open=${tail}` : `/${tail}`}`);
    const label = plain(name.split("|").pop()), all = places.length, own = raw.get(`${home}|${name}`);
    const units = tally(places.flatMap(p => p.units.map(u => `${p.slug}|${u}`))).map(([k, n]) => { const [slug, u] = k.split("|"), unit = books.get(slug).u[u]; return { slug, unit, n, title: plain(unit[1]) === label, own: slug === home && own?.length === 1 && own[0] === +u }; });
    const unit = units.find(u => u.title) || units.find(u => u.own && u.n >= all / 2) || units.find(u => u.n === all);
    if (unit) return go(unit.slug, unit.unit[0]);
    const [volume, n] = tally(places.flatMap(p => [...new Set(p.units.map(u => `${p.slug}|${books.get(p.slug).u[u][8]}`))]))[0] || [];
    if (n > all * 0.6) { const [slug, v] = volume.split("|"); if (books.get(slug).v.length > 1) return go(slug, +v); }
    const [shelf, m] = tally(places.map(p => p.slug))[0];
    return shelf !== home && m > all * 0.6 ? `/${shelf}` : null;
  }

  const out = Object.fromEntries([...new Set(Object.values(cats))].map(slug => [slug, {}]));
  for (const [home, map] of names) for (const [name, places] of map) { const to = resolve(home, name, places); if (to !== null) out[home][name] = to; }
  for (const [slug, , label, unit] of labels) if (out[slug] && raw.get(`${slug}|${label}`).length === 1) out[slug][label] ??= books.get(slug).u[unit][0];
  for (const names of Object.values(out)) for (const key of Object.keys(names)) {      // "volume|name" is kept only where it leads to a folder that the name alone does not
    const [, name] = key.split("|");
    if (name && (names[name] === names[key] || typeof names[key] === "number")) delete names[key];
  }
  return out;
}

module.exports = { addressMap };
