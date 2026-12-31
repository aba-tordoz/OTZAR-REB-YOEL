/* The order of the shelves that have no printed order: by the calendar, by the parshiyos, or by a list of topics. */
"use strict";
const plain = s => String(s || "").replace(/["'״׳]/g, "").replace(/[-–—־,·]/g, " ").replace(/\s+/g, " ").trim();

const PARSHIYOS = ("בראשית,נח,לך לך,וירא,חיי שרה,תולדות,ויצא,וישלח,וישב,מקץ,ויגש,ויחי,שמות,וארא,בא,בשלח,יתרו,משפטים,תרומה,תצוה,כי תשא,ויקהל,פקודי,ויקרא,צו,שמיני,תזריע,מצורע,"
  + "אחרי,קדושים,אמור,בהר,בחוקותי,במדבר,נשא,בהעלותך,שלח,קרח,חוקת,בלק,פנחס,מטות,מסעי,דברים,ואתחנן,עקב,ראה,שופטים,כי תצא,כי תבוא,נצבים,וילך,האזינו,וזאת הברכה").split(",");
const MONTHS = [["תשרי"], ["חשון", "מרחשון", "מר חשון"], ["כסלו"], ["טבת"], ["שבט"], ["אדר", "אדר א", "אדר ראשון"], ["ניסן"], ["אייר"], ["סיון"], ["תמוז"], ["אב", "מנחם אב"], ["אלול"]];
const DAYS = [["ערב ראש השנה", 11, 29], ["ראש השנה", 0, 1], ["צום גדליה", 0, 3], ["עשרת ימי תשובה", 0, 4], ["שבת שובה", 0, 5], ["יום כיפור", 0, 10], ["יום הכיפורים", 0, 10], ["הושענא רבה", 0, 21], ["שמיני עצרת", 0, 22], ["סוכות", 0, 15], ["שמחת תורה", 0, 23],
  ["עשרה בטבת", 3, 10], ["אחרי החגים", 0, 26], ["חנוכה", 2, 25], ["טו בשבט", 4, 15], ["פורים קטן", 5, 13], ["פורים", 5, 14], ["פרשת שקלים", 5, 1], ["פרשת זכור", 5, 9], ["פרשת פרה", 5, 20], ["פרשת החודש", 5, 27], ["שבת הגדול", 6, 9],
  ["פסח שני", 7, 14], ["ליל הסדר", 6, 14.5], ["אחרון של פסח", 6, 22], ["פסח", 6, 15], ["ספירת העומר", 6, 16], ["לג בעומר", 7, 18], ["שבועות", 8, 6], ["מתן תורה", 8, 6], ["בין המצרים", 10, 4], ["תשעה באב", 10, 9], ["שבת נחמו", 10, 13], ["סליחות", 11, 25]];
const NUM = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ל: 30, יוד: 10 };
const number = s => NUM[s] || [...s].reduce((n, c) => n + (NUM[c] || 1000), 0);
const ONES = " אבגדהוזחט", TENS = " יכלמנסעפצ";
function year(text) {                                      // תשמ"ג -> 743; no year -> after all others
  const m = /(?:^| )תש([יכלמנסעפ]?)([א-ט]?)(?= |$)/.exec(text.replace("תשטו", "תשיה")) || /(?:^| )ת(?:נ?)ש([יכלמנסעפ]?)([א-ט]?)(?= |$)/.exec(text);
  return m ? 700 + Math.max(0, TENS.indexOf(m[1] || " ")) * 10 + Math.max(0, ONES.indexOf(m[2] || " ")) : 999;
}

/* Day of the Hebrew year, about: 13 months of 30 days, so that Adar II of a leap year has its own place.
   A month without a day comes after its days. */
const NISAN = 180;
const place = (m, d) => m * 30 + d + (m > 5 ? 30 : 0);
function day(label, month) {
  const t = plain(label.replace(/\(.*?\)/g, " "));
  const shift = /^ערב /.test(t) ? -0.5 : /^מוצ/.test(t) ? 0.5 : 0;
  const second = /אדר (?:שני|ב)(?: |$)/.test(t) ? 1 : 0;
  for (const [m, names] of MONTHS.entries()) for (const n of names) {
    const hit = new RegExp(`(?:^| )(יוד|[א-ל]{1,2})(?: ?י?[א-ל]{1,2})? ב?${n}(?: |$)`).exec(t);
    if (hit && number(hit[1]) <= 30) return place(m, number(hit[1])) + second * 30 + shift;
    if (new RegExp(`(?:רח|ראש חודש) ${n}(?: |$)`).test(t)) return place(m, 1) + second * 30 + shift;
  }
  const feast = DAYS.find(d => t.includes(d[0]));
  if (feast) return place(feast[1], feast[2]) + shift;
  const p = PARSHIYOS.map((name, i) => [name, i]).filter(([name]) => (` ${t} `).includes(` ${name} `)).sort((a, b) => b[0].length - a[0].length)[0];
  if (p) return 24 + 7 * p[1] + (24 + 7 * p[1] > NISAN ? 30 : 0) + shift;
  const only = MONTHS.findIndex(names => names.some(n => (` ${t} `).includes(` ${n} `)));
  const at = only >= 0 ? only : MONTHS.findIndex(names => names.includes(plain(month)));
  return at >= 0 ? place(at, 29.9) : 999;
}

const TOPICS = ["אמונה ואחדות ה׳", "עם ישראל", "תורה ומצוות", "תשובה ועבודת ה׳", "גאולה ותחיית המתים", "תורת החסידות", "שליחות", "סיום הרמב״ם", "נושאים נוספים", "הרצאות וכינוסים"].map(plain);
const rank = (list, name) => { const i = list.indexOf(plain(name)); return i < 0 ? list.length - 1.5 : i; };
const by = key => (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };

/* names: { "folder of the source": "volume it belongs to" }, from scripts/content/volume_names.json */
function arrange(shelf, vols, content) {
  const names = content.volumes?.[shelf.slug] || {}, out = [];
  for (const v of vols) {
    const name = names[v.raw] || names[plain(v.raw)] || null, host = name && [...out, ...vols].find(x => plain(x.raw) === plain(name));
    if (name && host && host !== v) { host.units.push(...v.units.map(u => ({ ...u, from: v.raw }))); continue; }
    if (name) v.name = name;
    out.push(v);
  }
  const own = (v, u) => (content.units?.[shelf.slug] || {})[`${u.from || v.raw}|${u.label}`] || {};
  const name = (v, u) => own(v, u).to || u.label;
  if (["moadim", "farbrengens", "chazaros"].includes(shelf.slug)) for (const v of out) v.units.sort(by(u => [undated(own(v, u), u) ? 1000 + undated(own(v, u), u) : day(`${name(v, u)} ${own(v, u).note || ""}`, v.raw), year(plain(name(v, u))), name(v, u)]));
  if (shelf.slug === "parsha") for (const v of out) v.units.sort(by(u => [PARSHIYOS.findIndex(p => plain(name(v, u)).startsWith(p)), name(v, u)]));
  if (shelf.slug === "chazaros") out.sort(by(v => [year(plain(v.raw))]));
  if (shelf.slug === "topics") out.sort(by(v => [rank(TOPICS, v.name || v.raw)]));
  return out;
}

/* A tape that carries only a number: the evenings stand at the end of their year in this order */
const undated = (own, u) => own.undated || Number(/^התוועדות ללא תאריך \(מספר (\d+)\)$/.exec(u.label)?.[1] || 0);

module.exports = { undated, arrange, day, year, PARSHIYOS };
