/* What the home page offers: the weekly parsha, days of the year and first lessons for a newcomer. */
"use strict";
const fs = require("fs");
const path = require("path");
const { nice } = require("./compose.js");

const read = name => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "content", name), "utf8"));

/* What a day of the year is about, for a visitor who sees only its date */
const REASONS = new Map(Object.entries(read("holidays.json").reasons).map(([key, text]) => [key.split("|").map(nice).join("|"), text]));
const dayNote = (month, title) => REASONS.get(`${month}|${title}`) || "";

function homePage(books, content) {
  const weeks = read("parsha_weeks.json");
  const parsha = books.get("parsha");
  const byName = new Map(parsha.u.map(u => [u[1], u[0]]));
  const units = {}, langs = {};
  const spoken = (book, u) => ["yi", "he"].filter(l => u[4].some(s => book.s[s][1].split(",").includes(l))).join(",");
  for (const name of new Set(weeks.names.flatMap(n => n.split("־")))) {
    if (!byName.has(nice(name))) throw new Error(`parsha_weeks.json: no folder named ${name} in the shelf "parsha"`);
    units[name] = byName.get(nice(name));
    langs[name] = spoken(parsha, parsha.u.find(u => u[0] === units[name]));
  }

  const holidays = read("holidays.json");
  const moadim = books.get("moadim");
  const folder = key => {
    const [vol, label] = key.split("|").map(nice);
    const u = moadim.u.find(x => x[1] === label && moadim.v[x[8]][0] === vol);
    if (!u) throw new Error(`holidays.json: no folder ${key} in the shelf "moadim"`);
    return [u[0], u[1], u[2], spoken(moadim, u)];
  };
  const date = text => { const [month, day] = text.split(" "); return (holidays.months.indexOf(month) + 1) * 100 + Number(day); };
  const days = holidays.days.map(d => [date(d.from), date(d.to), d.units.map(folder)]);

  const start = read("start_here.json").lessons.map(({ id, title, note }) => {
    for (const [slug, book] of books) {
      const l = book.l.findIndex(x => x[1].some(p => p[2] === id));
      if (l < 0) continue;
      const s = book.s.findIndex(x => x[2].includes(l));
      const u = book.u.find(x => x[4].includes(s) || x[5].includes(s));
      return [slug, u[0], id, title || book.l[l][0] || u[1], note || "", Math.round(book.l[l][1].reduce((n, p) => n + p[1], 0) / 60), book.s[s][1]];
    }
    throw new Error(`start_here.json: recording ${id} is not on the site`);
  });

  return { weeks: { first: weeks.first, names: weeks.names, abroad: weeks.abroad, israel: weeks.israel, units, langs }, months: holidays.months, days, start };
}

/* The evenings offered first on the shelf of the farbrengens: [folder, why] */
const firstEvenings = book => read("start_here.json").evenings.map(({ id, why }) => {
  const u = book.u.find(x => x[4].some(s => book.s[s][2].some(l => book.l[l][1].some(p => p[2] === id))));
  if (!u) throw new Error(`start_here.json: evening ${id} is not on the shelf of the farbrengens`);
  return [u[0], why];
});

module.exports = { homePage, firstEvenings, dayNote };
