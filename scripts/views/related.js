/* "More on this parsha" and "more on this day": the same parsha or day in other collections, for the foot of each page. */
"use strict";

const SHELVES = [["likutei-sichos", "ליקוטי שיחות"], ["chazaros", "חזרות מהתוועדויות הרבי"]];
const same = name => name.trim().replace("פינחס", "פנחס");

/* The names a folder may stand for: "נצבים–וילך תשמ״ט" is on two parshios */
function namesOf(slug, title, note) {
  const texts = slug === "chazaros" ? [...`${title}, ${note}`.matchAll(/פרשת ([^,(]+)/g)].map(m => m[1])
    : [title.replace(/^הוספות — /, "").split(" — ")[0].replace(/ תש\S+$/, "")];
  return texts.flatMap(t => t.split(/[־–-]/)).map(same);
}

/* The names of a day in the farbrengens and chazaros, where they are not simply the name of its folder */
const DAYS = {
  "סוכות ושמיני עצרת": ["סוכות", "שמיני עצרת", "שמחת תורה"], "ט׳-י׳ כסלו": ["ט׳ כסלו", "י׳ כסלו", "ט׳-י׳ כסלו"], "י״ט כסלו": ["י״ט כסלו", "י״ט-כ׳ כסלו", "כ׳ כסלו"],
  "חנוכה": ["חנוכה", "כ״ה כסלו"], "יו״ד שבט": ["י׳ שבט"], "פסח": ["פסח", "אחרון של פסח"], "שבועות": ["שבועות", "חג השבועות"],
  "י״ב-י״ג תמוז": ["י״ב תמוז", "י״ג תמוז", "י״ב-י״ג תמוז"], "ו׳ אב (יארצייט ר׳ יואל)": [], "ט״ו באב": ["ט״ו באב", "ט״ו אב"], "כ׳ אב": ["כ׳ אב", "כ׳ מנחם אב"],
};
const EVENINGS = [["farbrengens", "ר׳ יואל מתוועד"], ["chazaros", "חזרות מהתוועדויות הרבי"]];
const BEFORE = /^(?:ערב |מוצאי |הכנה ל|מכתב כללי ל)/;

/* "ערב י׳ שבט תשס״ח · ביתר" is on י׳ שבט; "פסח שני תשע״א" is not on פסח */
const onDay = (title, names) => {
  const text = title.replace(BEFORE, "");
  return names.some(n => text === n || (text.startsWith(n) && /^(?: \(?ת[א-ת]*״[א-ת]| \(שנה| ושבת| ופרשת|, | · )/.test(text.slice(n.length))));
};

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

function relatedDays(books) {
  const out = {};
  for (const unit of books.get("moadim").u) {
    const names = DAYS[unit[1]] || [unit[1]];
    const groups = EVENINGS.map(([slug, name]) => {
      const book = books.get(slug);
      return [slug, name, book.u.filter(u => onDay(u[1], names)).map(u => [u[0], slug === "chazaros" && !/לא ידועה/.test(u[1]) ? `${u[1]}, ${book.v[u[8]][0]}` : u[1], u[2]])];
    }).filter(([, , rows]) => rows.length);
    if (groups.length) out[unit[0]] = groups;
  }
  return out;
}

module.exports = { related, relatedDays };
