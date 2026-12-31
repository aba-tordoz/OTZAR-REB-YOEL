/* The books and collections of the site: address, name, what is in it (for bochurim and anash, who know what the book is), cover colour. */
"use strict";
const HAZAKEN = 'כ"ק אדמו"ר הזקן', TZEMACH = 'כ"ק אדמו"ר הצמח צדק', RASHAB = 'כ"ק אדמו"ר הרש"ב', RAYATZ = 'כ"ק אדמו"ר מוהריי"צ', REBBE = 'כ"ק אדמו"ר';

const SHELVES = [
  { slug: "tanya", raw: "תניא — לקוטי אמרים", rebbe: HAZAKEN, name: "תניא", part: "לקוטי אמרים", about: "נ״ג פרקים, באידיש ובעברית", cover: "wine" },
  { slug: "shaar-hayichud", raw: "תניא — שער היחוד והאמונה", rebbe: HAZAKEN, name: "שער היחוד והאמונה", part: "תניא, חלק שני", about: "חינוך קטן וי״ב פרקים", cover: "wine" },
  { slug: "igeres-hateshuvah", raw: "תניא — אגרת התשובה", rebbe: HAZAKEN, name: "אגרת התשובה", part: "תניא, חלק שלישי", about: "י״ב פרקים, ושיעורים כלליים", cover: "wine" },
  { slug: "igeres-hakodesh", raw: "תניא — אגרת הקודש וקונטרס אחרון", rebbe: HAZAKEN, name: "אגרת הקודש", part: "תניא, חלק רביעי", about: "לפי סימנים", cover: "wine" },
  { slug: "torah-or", raw: "תורה אור", rebbe: HAZAKEN, name: "תורה אור", part: "", about: "דרושים לבראשית, שמות, חנוכה ופורים", cover: "brown" },
  { slug: "likutei-torah", raw: "לקוטי תורה", rebbe: HAZAKEN, name: "לקוטי תורה", part: "", about: "דרושים לויקרא, במדבר, דברים, מועדים ושיר השירים", cover: "brown" },
  { slug: "derech-mitzvosecha", raw: "דרך מצותיך", rebbe: TZEMACH, name: "דרך מצותיך", part: "", about: "ספר המצוות להצמח צדק", cover: "olive" },
  { slug: "samech-vov", raw: 'המשך תרס"ו', rebbe: RASHAB, name: "המשך תרס״ו", part: "", about: "יום טוב של ראש השנה, תרס״ו–תרס״ח", cover: "navy" },
  { slug: "ayin-beis", raw: 'המשך תער"ב', rebbe: RASHAB, name: "המשך תער״ב", part: "", about: "בשעה שהקדימו, תער״ב–תרע״ו", cover: "navy" },
  { slug: "rashab", raw: "ספרי המאמרים וקונטרסים", rebbe: RASHAB, name: "מאמרי אדמו״ר הרש״ב", part: "ספרי המאמרים", about: "ספרי המאמרים תרמ״ג–עטר״ת", cover: "navy" },
  { slug: "rayatz", raw: "ספרי המאמרים וקונטרסים", rebbe: RAYATZ, name: "מאמרי אדמו״ר הריי״צ", part: "ספרי המאמרים", about: "ספרי המאמרים תרפ״ה–תש״י", cover: "plum" },
  { slug: "melukat", raw: "ספר המאמרים מלוקט", rebbe: REBBE, name: "מלוקט", part: "ספר המאמרים", about: "מאמרי הרבי המוגהים, חלקים א׳–ו׳", cover: "green" },
  { slug: "likutei-sichos", raw: "ליקוטי שיחות", rebbe: REBBE, name: "לקוטי שיחות", part: "", about: "לפי חלקים, פרשיות ומועדים", cover: "green" },
  { slug: "inyana", raw: "קונטרסים", rebbe: REBBE, name: "ענינה של תורת החסידות", part: "קונטרס", about: "לפי סעיפי הקונטרס, א׳–כ״א", cover: "green" },
  { slug: "hadranim", raw: "הדרנים", rebbe: REBBE, name: "הדרנים", part: "", about: "הדרנים על הרמב״ם ועל הש״ס", cover: "green" },
  { slug: "maamarim", raw: "מאמרים (בלתי מוגה ותורת מנחם)", rebbe: REBBE, name: "מאמרים בלתי מוגהים", part: "", about: "באתי לגני ומאמרים נוספים", cover: "green" },
  { slug: "sefer-hasichos", raw: "ספר השיחות", rebbe: REBBE, name: "ספר השיחות", part: "", about: "שיחות מהשנים תשמ״ט ותשנ״ב", cover: "green" },
  { slug: "reshimos", raw: "רשימות", rebbe: REBBE, name: "רשימות", part: "", about: "מתוך חוברות הרשימות", cover: "green" },
  { slug: "parsha", cat: "פרשיות השבוע", name: "פרשת השבוע", part: "", about: "שיעורים על כל פרשיות השנה", cover: "teal", volumeOf: i => i.b, unitOf: i => i.v, voices: "topics" },
  { slug: "moadim", cat: "ענינא דיומא", name: "מועדים ויומי דפגרא", part: "", about: "לפי חודשי השנה", cover: "gold", volumeOf: i => i.b, unitOf: i => i.v, voices: "topics" },
  { slug: "topics", cat: "סוגיות בחסידות", name: "סוגיות בחסידות", part: "", about: "אמונה, אחדות ה׳, תשובה, גאולה ועוד", cover: "slate", volumeOf: i => i.v, unitOf: i => i.sec, voices: "topics" },
  { slug: "chazaros", cat: "חזרות על התוועדויות הרבי", name: "חזרות", part: "מהתוועדויות הרבי", about: "תש״מ–תשנ״א, לפי שנה ופרשה", cover: "rust", volumeOf: i => i.v, unitOf: i => i.sec, voices: "parts" },
  { slug: "farbrengens", cat: "התוועדויות חסידים וזיכרונות", name: "התוועדויות ר׳ יואל", part: "", about: "לפי חודשי השנה", cover: "copper", volumeOf: i => i.v, unitOf: i => i.sec, voices: "parts" },
  { slug: "nigunim", cat: "ניגונים", name: "ניגונים", part: "", about: "לפי רביים, חסידים ומועדים", cover: "sea", volumeOf: () => "", unitOf: i => i.b, voices: "songs" },
];

/* What is on the shelf, at the top of its page. The visitors are bochurim and anash: facts about the contents, no explaining what Tanya or a farbrengen is. */
const ABOUT = {
  tanya: "לקוטי אמרים, נ״ג פרקים, עם דף השער וההקדמות.",
  "shaar-hayichud": "חינוך קטן וי״ב פרקים.",
  "igeres-hateshuvah": "י״ב פרקים, ושיעורים כלליים בענין התשובה.",
  "igeres-hakodesh": "אגרות הקודש של אדמו״ר הזקן, לפי סימנים.",
  "torah-or": "דרושי אדמו״ר הזקן לפרשיות בראשית ושמות, לחנוכה ולפורים.",
  "likutei-torah": "דרושי אדמו״ר הזקן לפרשיות ויקרא, במדבר ודברים, למועדים ולשיר השירים.",
  "derech-mitzvosecha": "ספר המצוות לאדמו״ר הצמח צדק, ועמו שרש מצות התפלה.",
  "samech-vov": "המשך ״יום טוב של ראש השנה״: 61 מאמרים, מראש השנה תרס״ו עד תרס״ח. לחלק מהם עדיין אין כאן שיעור.",
  "ayin-beis": "המשך ״בשעה שהקדימו״, מחג השבועות תער״ב עד תרע״ו.",
  rashab: "לפי ספרי המאמרים, תרמ״ג–עטר״ת.",
  rayatz: "לפי ספרי המאמרים, תרפ״ה–תש״י.",
  melukat: "מאמרי הרבי שהוגהו על ידו, בששה חלקים. ליד כל מאמר השנה שבה נאמר.",
  "likutei-sichos": "לפי חלקים, א׳–ל״ט, ושיחות לפי פרשיות ומועדים.",
  inyana: "הקונטרס לפי סעיפים, א׳–כ״א, ושיעורים כלליים עליו.",
  hadranim: "הדרנים של הרבי על הרמב״ם ועל הש״ס.",
  maamarim: "מאמרי הרבי, בלתי מוגהים, ובהם באתי לגני מהשנים תשכ״ד, תשכ״ו ותשכ״ז.",
  "sefer-hasichos": "שיעורים על שיחות מספר השיחות תשמ״ט ותשנ״ב.",
  reshimos: "רשימות הרבי, לפי החוברות שבהן נדפסו.",
  parsha: "בעמוד של כל פרשה גם החזרות והשיחות על אותה פרשה.",
  moadim: "שיעורים למועדים וליומי דפגרא, לפי חודשי השנה.",
  topics: "אמונה ואחדות ה׳, תורה ומצוות, תשובה, גאולה, סיום הרמב״ם ועוד.",
  chazaros: "חזרות ר׳ יואל על התוועדויות הרבי, תש״מ–תשנ״א, לפי שנה ופרשה.",
  farbrengens: "ר׳ יואל מתוועד, לפי חודשי השנה.",
  nigunim: "ניגוני חב״ד, לפי רביים, חסידים ומועדים.",
};

const REBBES = [
  { raw: HAZAKEN, name: "אדמו״ר הזקן", about: "רבי שניאור זלמן מליאדי" },
  { raw: TZEMACH, name: "אדמו״ר הצמח צדק", about: "רבי מנחם מענדל מליובאוויטש" },
  { raw: RASHAB, name: "אדמו״ר הרש״ב", about: "רבי שלום דובער מליובאוויטש" },
  { raw: RAYATZ, name: "אדמו״ר הריי״צ", about: "רבי יוסף יצחק מליובאוויטש" },
  { raw: REBBE, name: "הרבי", about: "רבי מנחם מענדל שניאורסון מליובאוויטש" },
];

/* The library page: the seforim by Rebbe, and then what is not a sefer. */
const GROUPS = [
  ["אדמו״ר הזקן", ["tanya", "shaar-hayichud", "igeres-hateshuvah", "igeres-hakodesh", "torah-or", "likutei-torah"]],
  ["אדמו״ר הצמח צדק", ["derech-mitzvosecha"]],
  ["אדמו״ר הרש״ב", ["samech-vov", "ayin-beis", "rashab"]],
  ["אדמו״ר הריי״צ", ["rayatz"]],
  ["הרבי", ["melukat", "maamarim", "likutei-sichos", "sefer-hasichos", "inyana", "hadranim", "reshimos"]],
  ["פרשה, מועדים וסוגיות", ["parsha", "moadim", "topics"]],
  ["חזרות, התוועדויות וניגונים", ["chazaros", "farbrengens", "nigunim"]],
];

function poolOf(shelf, all) {
  const items = all.filter(i => !i.at);                    // corrected recordings are placed by scripts/views/edits.js
  if (shelf.raw) return items.filter(i => i.cat === "ספרים" && i.b === shelf.raw && i.r === shelf.rebbe);
  return items.filter(i => i.cat === shelf.cat && (!shelf.only || shelf.only(i)));
}

module.exports = { SHELVES, ABOUT, REBBES, GROUPS, poolOf };
