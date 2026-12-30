/* Turns file names into names a newcomer understands.
   A label on the site is composed from facts (maamar, lesson number, topic, year, place) and never shows
   tape numbers, side letters, source folders or part codes. The source title stays searchable. */
"use strict";
const { normSearchText } = require("../../js/text.js");

const SIDE_RE = /[\s,—–-]*צד\s*([אבגד])(?:['׳](?!["״])|(?=$|[\s,\[(—–-]))/;
const YEAR_RE = /(?:^|[\s(,\-–—])(?:ה['׳]?)?ת(?:ש|נש|רצ|רפ|ר)[א-ת]{0,2}["״'׳]{1,2}[א-ת](?=$|[\s),.\-–—])/g;

/* One tape side or file piece: which physical tape it is, which side, which piece. */
function parsePart(item) {
  const t = String(item.t || "").replace(/\s+/g, " ").trim();
  let side = "";
  let piece = 0;
  let base = t;
  const m = SIDE_RE.exec(t);
  if (m) {
    side = m[1];
    base = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).trim();
    const p = /\((\d{1,2})\)\s*$/.exec(base);
    if (p) { piece = +p[1]; base = base.slice(0, p.index).trim(); }
  } else {
    // "חלק 18-19ב": the letter is the side of the tape
    const l = /(חלק [\d\-, ]*\d)([א-ו])$/.exec(t);
    if (l) { side = l[2]; base = t.slice(0, l.index) + l[1]; piece = -1; }
  }
  if (!side && item.sd) side = item.sd === "A" ? "א" : "ב";
  return { side, piece, tape: base.replace(/[\s—–-]+$/, "") };
}

const NATURAL = new Intl.Collator("he", { numeric: true, sensitivity: "base" });

const DROP = [
  /\(?\s*עמ['׳]\s*\d[\d\-–, ]*\)?/g,                          // page numbers
  /\bחלק\s+\d[\d\-–, ]*[א-ת]?(?![א-ת])/g,
  /\bחלק\s+[א-ת]{1,2}['׳]?(?=$|[\s,.(])/g,
  /#\s*\d+/g,
  /\[[\d\s\-–,]*\]/g,
  /\(\s*[\d\s\-–,]*\s*\)/g,
  /\(\s*(?:לגירסא|לעיונא)\s*\)/g,
  /\[?לשמיעה בלבד\]?/g,
  /(?:הרה["״]ח|הרב|ר['׳])\s+יואל\s+(?:הכהן\s+)?(?:כהן|כאן|קאהן)(?:\s+(?:שליט["״]?א|ע["״]ה|ז["״]ל))?/g,
  /הרב\s+כהן(?=$|\s)/g,
  /(?:^|\s)שנת(?=\s|$)/g,
  /\bשיעור(?:ים)?\s+\d+/g,
];

function hebWords(s) {
  return normSearchText(s, true).split(" ").filter(w => /[א-ת]/.test(w));
}

const STOP = new Set(("חלק צד המשך מאמר מאמרי ספר המאמרים מלוקט דה ד ה שיעור שיעורים שיעורי סדרה סדרת אוסף הקלטה פרק פרקים סימן סימנים סעיף "
  + "תניא לקוטי אמרים אגרת התשובה הקודש שער היחוד והאמונה תורה אור דרך מצותיך קונטרס ענינה של החסידות הרב יואל כהן כאהן כאן רי "
  + "פרשת פ רבי הרבי נשיא דורנו עם על כללי שונים שונות קטעים מיידיש אידיש עברית לשון הקודש drive google מתוך בלתי מוגה סדר מצות מצוות ענין").split(" "));

/* What the lesson itself is about, when its title says more than the maamar and a number. */
function topicOf(title, context) {
  let s = String(title || "");
  s = s.replace(/^\s*(?:אוסף\s*)?\[\d+\][^—]*—\s*/, "").replace(/^\s*Drive\s*\[[^\]]*\][^—]*—\s*/i, "");
  s = s.replace(SIDE_RE, " ");
  for (const re of DROP) s = s.replace(re, " ");
  s = s.replace(/(^|[\s—–-])\d[\d\-–.,]*[א-ת]?(?=$|[\s—–-])/g, "$1");
  const ctx = new Set(context.flatMap(hebWords));
  const isKnown = w => ctx.has(w) || STOP.has(w) || /^ת[שנר][א-ת]{0,3}$/.test(w) || w.length < 2;
  const segs = s.split(/\s+[—–-]+\s+|\s*›\s*|\s*\|\s*|\s*\/\s*/).map(x => x.trim()).filter(Boolean);
  const keep = segs.filter(seg => {
    const ws = hebWords(seg);
    if (!ws.length) return false;
    return ws.some(w => !isKnown(w));
  });
  let out = keep.join(" — ").replace(/\s+/g, " ").replace(/^[\s,.:;—–\-)\]]+|[\s,:;—–\-(\[]+$/g, "").trim();
  if (/^\[[^\[\]]+\]$/.test(out) || /^\([^()]+\)$/.test(out)) out = out.slice(1, -1).trim();
  return out;
}

/* Two spellings of the same name ("והי' עקב" / "והיה עקב") share most of their letter pairs. */
function plain(s) {
  return normSearchText(String(s || "").replace(YEAR_RE, " ").replace(/\((?:הא|הב|א|ב|1|2)['׳]?\)/g, " "), true)
    .replace(/(^| )ו?(?:גו|כו|וכו|וגו|דה|ד ה)(?= |$)/g, " ").replace(/הוי(?= |$)/g, "ה").replace(/אלוק/g, "אלק").replace(/[^א-ת ]/g, " ").replace(/\s+/g, " ").trim();
}
function pairs(s) {
  const out = new Map();
  const t = s.replace(/ /g, "");
  for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); out.set(k, (out.get(k) || 0) + 1); }
  return out;
}
/* 0..1: how much of the shorter text is contained in the longer one */
function likeness(a, b) {
  const x = pairs(plain(a)), y = pairs(plain(b));
  let nx = 0, ny = 0, both = 0;
  for (const [k, n] of x) { nx += n; both += Math.min(n, y.get(k) || 0); }
  for (const n of y.values()) ny += n;
  return nx && ny ? both / Math.min(nx, ny) : 0;
}

const DATES = new Set(("בראשית נח לך וירא חיי שרה תולדות ויצא וישלח וישב מקץ ויגש ויחי שמות וארא בא בשלח יתרו משפטים תרומה תצוה תשא ויקהל פקודי ויקרא צו "
  + "שמיני תזריע מצורע אחרי מות קדושים אמור בהר בחוקותי בחקתי במדבר נשא בהעלותך שלח קרח חוקת חקת בלק פנחס פינחס מטות מסעי דברים ואתחנן עקב ראה שופטים "
  + "תצא תבוא תבא נצבים וילך האזינו הברכה וזאת פורים פסח שני שבועות חנוכה סוכות שמחת תורה ראש השנה יום כיפור שבת שובה הגדול חזון נחמו החודש שקלים זכור פרה "
  + "לג בעומר אחרון של ערב בין המצרים תשרי חשון כסלו טבת שבט אדר ניסן אייר סיון תמוז אב אלול שמיני עצרת חול המועד מרגלים כי ליל מוצאי מוצש ר\"ח ראש חודש "
  + "ימים נוראים חג השבועות הסוכות בשבט יוד יט יא כד יב יג כ י ו ז ב ט").split(" "));

/* "לך לך תשל\"ט", "ל\"ג בעומר — שבועות": tells when the lesson was given, not what it is about. */
function isDate(topic) {
  const ws = hebWords(topic.replace(YEAR_RE, " "));
  return ws.length > 0 && ws.every(w => DATES.has(w) || /^ת[שנ][א-ת]{0,3}$/.test(w));
}

module.exports = { parsePart, topicOf, hebWords, likeness, plain, isDate, NATURAL, SIDE_RE, YEAR_RE };
