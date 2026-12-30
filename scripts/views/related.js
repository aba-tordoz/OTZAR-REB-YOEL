/* "More on this parsha": the lessons on the same parsha in other collections, for the foot of each parsha page. */
"use strict";

const SHELVES = [["likutei-sichos", "ליקוטי שיחות"], ["chazaros", "חזרות מהתוועדויות הרבי"]];
const same = name => name.trim().replace("פינחס", "פנחס");

/* The names a folder may stand for: "נצבים–וילך תשמ״ט" is on two parshios */
function namesOf(slug, title, note) {
  const texts = slug === "chazaros" ? [...`${title}, ${note}`.matchAll(/פרשת ([^,(]+)/g)].map(m => m[1])
    : [title.replace(/^הוספות — /, "").split(" — ")[0].replace(/ תש\S+$/, "")];
  return texts.flatMap(t => t.split(/[־–-]/)).map(same);
}

function related(books) {
  const out = {};
  for (const unit of books.get("parsha").u) {
    const groups = SHELVES.map(([slug, name]) => {
      const book = books.get(slug);
      return [slug, name, book.u.filter(u => namesOf(slug, u[1], u[2]).includes(same(unit[1])))
        .map(u => (slug === "chazaros" ? [u[0], `${u[1]}, ${book.v[u[8]][0]}`, u[2]] : [u[0], u[1], book.v[u[8]][0]]))];
    }).filter(([, , rows]) => rows.length);
    if (groups.length) out[unit[0]] = groups;
  }
  return out;
}

module.exports = { related };
