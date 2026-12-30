/* The books and collections of the site: address, name, one-line explanation for a newcomer, cover colour. */
"use strict";
const HAZAKEN = 'כ"ק אדמו"ר הזקן', TZEMACH = 'כ"ק אדמו"ר הצמח צדק', RASHAB = 'כ"ק אדמו"ר הרש"ב', RAYATZ = 'כ"ק אדמו"ר מוהריי"צ', REBBE = 'כ"ק אדמו"ר';

const SHELVES = [
  { slug: "tanya", raw: "תניא — לקוטי אמרים", rebbe: HAZAKEN, name: "תניא", part: "לקוטי אמרים", about: "ספר היסוד של חסידות חב״ד, פרק אחר פרק", cover: "wine" },
  { slug: "shaar-hayichud", raw: "תניא — שער היחוד והאמונה", rebbe: HAZAKEN, name: "שער היחוד והאמונה", part: "תניא, חלק שני", about: "אחדות ה׳ והתהוות העולם", cover: "wine" },
  { slug: "igeres-hateshuvah", raw: "תניא — אגרת התשובה", rebbe: HAZAKEN, name: "אגרת התשובה", part: "תניא, חלק שלישי", about: "מהותה של תשובה", cover: "wine" },
  { slug: "igeres-hakodesh", raw: "תניא — אגרת הקודש וקונטרס אחרון", rebbe: HAZAKEN, name: "אגרת הקודש", part: "תניא, חלק רביעי וקונטרס אחרון", about: "מכתבי הדרכה של אדמו״ר הזקן", cover: "wine" },
  { slug: "torah-or", raw: "תורה אור", rebbe: HAZAKEN, name: "תורה אור", part: "", about: "מאמרים על בראשית, שמות ומגילת אסתר", cover: "brown" },
  { slug: "likutei-torah", raw: "לקוטי תורה", rebbe: HAZAKEN, name: "לקוטי תורה", part: "", about: "מאמרים על ויקרא עד דברים, המועדים ושיר השירים", cover: "brown" },
  { slug: "derech-mitzvosecha", raw: "דרך מצותיך", rebbe: TZEMACH, name: "דרך מצותיך", part: "", about: "טעמי המצוות על פי חסידות", cover: "olive" },
  { slug: "samech-vov", raw: 'המשך תרס"ו', rebbe: RASHAB, name: "המשך תרס״ו", part: "", about: "סדרת מאמרים רצופה, תרס״ו–תרס״ח", cover: "navy" },
  { slug: "ayin-beis", raw: 'המשך תער"ב', rebbe: RASHAB, name: "המשך תער״ב", part: "", about: "סדרת המאמרים הגדולה של אדמו״ר הרש״ב", cover: "navy" },
  { slug: "rashab", raw: "ספרי המאמרים וקונטרסים", rebbe: RASHAB, name: "מאמרי הרש״ב", part: "ספרי המאמרים", about: "מאמרי אדמו״ר הרש״ב לפי שנים", cover: "navy" },
  { slug: "rayatz", raw: "ספרי המאמרים וקונטרסים", rebbe: RAYATZ, name: "מאמרי הריי״צ", part: "ספרי המאמרים", about: "מאמרי אדמו״ר הריי״צ לפי שנים", cover: "plum" },
  { slug: "melukat", raw: "ספר המאמרים מלוקט", rebbe: REBBE, name: "מלוקט", part: "ספר המאמרים", about: "מאמרי הרבי שיצאו לאור מוגהים", cover: "green" },
  { slug: "likutei-sichos", raw: "ליקוטי שיחות", rebbe: REBBE, name: "ליקוטי שיחות", part: "", about: "שיחות הרבי על הפרשה והמועדים", cover: "green" },
  { slug: "inyana", raw: "קונטרסים", rebbe: REBBE, name: "ענינה של תורת החסידות", part: "קונטרס", about: "מהי חסידות? קונטרס היסוד של הרבי", cover: "green" },
  { slug: "hadranim", raw: "הדרנים", rebbe: REBBE, name: "הדרנים", part: "", about: "סיומי הרבי על הש״ס והרמב״ם", cover: "green" },
  { slug: "maamarim", raw: "מאמרים (בלתי מוגה ותורת מנחם)", rebbe: REBBE, name: "מאמרים נוספים", part: "בלתי מוגה", about: "מאמרי הרבי שלא יצאו לאור מוגהים", cover: "green" },
  { slug: "sefer-hasichos", raw: "ספר השיחות", rebbe: REBBE, name: "ספר השיחות", part: "", about: "שיחות מהשנים תשמ״ט ותשנ״ב", cover: "green" },
  { slug: "reshimos", raw: "רשימות", rebbe: REBBE, name: "רשימות", part: "", about: "רשימותיו של הרבי", cover: "green" },
  { slug: "parsha", cat: "פרשיות השבוע", name: "פרשת השבוע", part: "", about: "שיעורים קצרים וארוכים על כל פרשה", cover: "teal", volumeOf: i => i.b, unitOf: i => i.v, voices: "topics" },
  { slug: "moadim", cat: "ענינא דיומא", name: "חגים וימי השנה", part: "", about: "שיעורים לפי חודשי השנה", cover: "gold", volumeOf: i => i.b, unitOf: i => i.v, voices: "topics" },
  { slug: "topics", cat: "סוגיות בחסידות", only: i => i.b !== "במשנת רבינו", name: "מושגים בחסידות", part: "", about: "אמונה, אחדות ה׳, תשובה, גאולה ועוד", cover: "slate", volumeOf: i => i.v, unitOf: i => i.sec, voices: "topics" },
  { slug: "bemishnas", cat: "סוגיות בחסידות", only: i => i.b === "במשנת רבינו", name: "במשנת רבינו", part: "", about: "סדרת שיעורים על יסודות משנתו של הרבי", cover: "slate", volumeOf: () => "", unitOf: () => "במשנת רבינו", voices: "topics" },
  { slug: "chazaros", cat: "חזרות על התוועדויות הרבי", name: "חזרות מהתוועדויות הרבי", part: "", about: "ר׳ יואל חוזר בעל פה על דברי הרבי בהתוועדות", cover: "rust", volumeOf: i => i.v, unitOf: i => i.sec, voices: "parts" },
  { slug: "farbrengens", cat: "התוועדויות חסידים וזיכרונות", name: "התוועדויות", part: "", about: "ר׳ יואל מתוועד: דיבורים, סיפורים וניגונים", cover: "copper", volumeOf: i => i.v, unitOf: i => i.sec, voices: "parts" },
  { slug: "nigunim", cat: "ניגונים", name: "ניגונים", part: "", about: "ניגוני חב״ד, מסודרים לפי מקורם", cover: "sea", volumeOf: () => "", unitOf: i => i.b, voices: "songs" },
];

const REBBES = [
  { raw: HAZAKEN, name: "אדמו״ר הזקן", about: "רבי שניאור זלמן מליאדי" },
  { raw: TZEMACH, name: "אדמו״ר הצמח צדק", about: "רבי מנחם מענדל מליובאוויטש" },
  { raw: RASHAB, name: "אדמו״ר הרש״ב", about: "רבי שלום דובער מליובאוויטש" },
  { raw: RAYATZ, name: "אדמו״ר הריי״צ", about: "רבי יוסף יצחק מליובאוויטש" },
  { raw: REBBE, name: "הרבי", about: "רבי מנחם מענדל שניאורסון מליובאוויטש" },
];

/* The library page: shelves by group. */
const GROUPS = [
  ["ספרי חסידות", ["tanya", "shaar-hayichud", "igeres-hateshuvah", "igeres-hakodesh", "torah-or", "likutei-torah", "derech-mitzvosecha", "samech-vov", "ayin-beis", "rashab", "rayatz"]],
  ["תורת הרבי", ["inyana", "melukat", "likutei-sichos", "maamarim", "sefer-hasichos", "hadranim", "reshimos"]],
  ["לפי זמן ונושא", ["parsha", "moadim", "topics", "bemishnas"]],
  ["ר׳ יואל מתוועד", ["farbrengens", "chazaros", "nigunim"]],
];

function poolOf(shelf, all) {
  const items = all.filter(i => !i.at);                    // corrected recordings are placed by scripts/views/edits.js
  if (shelf.raw) return items.filter(i => i.cat === "ספרים" && i.b === shelf.raw && i.r === shelf.rebbe);
  return items.filter(i => i.cat === shelf.cat && (!shelf.only || shelf.only(i)));
}

module.exports = { SHELVES, REBBES, GROUPS, poolOf };
