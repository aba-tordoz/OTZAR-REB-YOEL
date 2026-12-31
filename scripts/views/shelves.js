/* The books and collections of the site: address, name, one-line explanation for a newcomer, cover colour. */
"use strict";
const HAZAKEN = 'כ"ק אדמו"ר הזקן', TZEMACH = 'כ"ק אדמו"ר הצמח צדק', RASHAB = 'כ"ק אדמו"ר הרש"ב', RAYATZ = 'כ"ק אדמו"ר מוהריי"צ', REBBE = 'כ"ק אדמו"ר';

const SHELVES = [
  { slug: "tanya", raw: "תניא — לקוטי אמרים", rebbe: HAZAKEN, name: "תניא", part: "לקוטי אמרים", about: "ספר היסוד של חסידות חב״ד, פרק אחר פרק", cover: "wine" },
  { slug: "shaar-hayichud", raw: "תניא — שער היחוד והאמונה", rebbe: HAZAKEN, name: "שער היחוד והאמונה", part: "תניא, חלק שני", about: "אחדות ה׳ והתהוות העולם", cover: "wine" },
  { slug: "igeres-hateshuvah", raw: "תניא — אגרת התשובה", rebbe: HAZAKEN, name: "אגרת התשובה", part: "תניא, חלק שלישי", about: "מהותה של תשובה", cover: "wine" },
  { slug: "igeres-hakodesh", raw: "תניא — אגרת הקודש וקונטרס אחרון", rebbe: HAZAKEN, name: "אגרת הקודש", part: "תניא, חלק רביעי", about: "מכתבי הדרכה של אדמו״ר הזקן", cover: "wine" },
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

/* For someone who never held the book: what it is and who wrote it. Shown at the top of its page. */
const WRITER = {
  hazaken: "אדמו״ר הזקן, רבי שניאור זלמן מליאדי, מייסד חב״ד",
  rashab: "אדמו״ר הרש״ב, רבי שלום דובער שניאורסון מליובאוויטש, הרבי החמישי של חב״ד",
  rebbe: "הרבי מליובאוויטש, רבי מנחם מענדל שניאורסון",
};
const ABOUT = {
  tanya: `הספר שחסידות חב״ד עומדת עליו: איך כל אדם יכול לעבוד את ה׳ בלב ובמעשה, צעד אחר צעד. כתב אותו ${WRITER.hazaken}.`,
  "shaar-hayichud": `החלק השני של ספר התניא: איך הבורא מחדש את העולם בכל רגע, ומה פירוש ״ה׳ אחד״. כתב אותו ${WRITER.hazaken}.`,
  "igeres-hateshuvah": `החלק השלישי של ספר התניא: מהי תשובה, ואיך כל אחד יכול לחזור אל ה׳. כתב אותו ${WRITER.hazaken}.`,
  "igeres-hakodesh": `מכתבים על צדקה, תפילה ואהבת ישראל, שנדפסו כחלק הרביעי של ספר התניא. כתב אותם ${WRITER.hazaken}.`,
  "torah-or": `מאמרי חסידות על פרשיות בראשית ושמות, ועל חנוכה ופורים. אמר אותם ${WRITER.hazaken}.`,
  "likutei-torah": `ההמשך של ״תורה אור״: מאמרי חסידות על הפרשיות מויקרא עד דברים, על המועדים ועל שיר השירים. אמר אותם ${WRITER.hazaken}.`,
  "derech-mitzvosecha": "מה עומד מאחורי המצוות: ספר שמסביר את הטעם הפנימי של מצווה אחר מצווה, ובו גם מאמר ארוך על התפילה. כתב אותו אדמו״ר הצמח צדק, רבי מנחם מענדל שניאורסון מליובאוויטש, הרבי השלישי של חב״ד.",
  "samech-vov": `״המשך״ הוא שרשרת של מאמרים, שכל אחד מהם ממשיך את קודמו. בהמשך הזה 61 מאמרים שאמר ${WRITER.rashab}, מראש השנה תרס״ו עד תרס״ח, ולחלק מהם עדיין אין כאן שיעור.`,
  "ayin-beis": `ההמשך הארוך ביותר בחסידות חב״ד, ״בשעה שהקדימו״: שרשרת של מאמרים שהתחילה בשנת תער״ב ונמשכה כמה שנים. כתב אותה ${WRITER.rashab}.`,
  rashab: `מאמרי חסידות של ${WRITER.rashab}. הם מסודרים לפי הספרים שבהם נדפסו.`,
  rayatz: "מאמרי חסידות של אדמו״ר הריי״צ, רבי יוסף יצחק שניאורסון מליובאוויטש, הרבי השישי של חב״ד. הם מסודרים לפי הספרים שבהם נדפסו.",
  melukat: `מאמרי חסידות של ${WRITER.rebbe}, שהוא עצמו הגיה לפני שנדפסו. כל מאמר לוקח פסוק או רעיון אחד, ומסביר אותו לעומק.`,
  "likutei-sichos": `שיחות של ${WRITER.rebbe}, על פרשת השבוע ועל החגים, ב־39 כרכים. רבות מהן פותחות בשאלה פשוטה, למשל על פירוש רש״י, ומגיעות ממנה להוראה לחיי היום־יום.`,
  inyana: `חוברת קצרה שעונה על שאלה אחת: מהי תורת החסידות, ומה היא חידשה? כתב אותה ${WRITER.rebbe}, על יסוד דברים שאמר בהתוועדות.`,
  hadranim: `״הדרן״ הוא מה שאומרים כשמסיימים ללמוד מסכת או ספר, וקושרים את הסוף אל ההתחלה. כאן הדרנים של ${WRITER.rebbe}, על הש״ס ועל הרמב״ם.`,
  maamarim: `מאמרי חסידות שאמר ${WRITER.rebbe}, בהתוועדויות. ״בלתי מוגה״ פירושו שהמאמר נרשם מפיו, והוא עצמו לא הגיה אותו.`,
  "sefer-hasichos": `שיחות של ${WRITER.rebbe}, שהוגהו ונדפסו סמוך לזמן שבו נאמרו. כאן שיעורים על שיחות מהשנים תשמ״ט ותשנ״ב.`,
  reshimos: `רשימות בתורה ובחסידות שכתב לעצמו ${WRITER.rebbe}, רובן לפני שהתמנה לרבי. הן נדפסו בחוברות קטנות.`,
  parsha: "שיעורים על פרשת השבוע, מבראשית עד וזאת הברכה. בוחרים פרשה, ור׳ יואל מסביר מה החסידות מוצאת בה.",
  moadim: "שיעורים לקראת החגים והימים המיוחדים של חב״ד, לפי חודשי השנה. ליד כל יום כתוב מה מיוחד בו.",
  topics: "שאלות יסוד ותשובות: איך יודעים שיש בורא, מהי תשובה, מה יהיה בגאולה. כל נושא עומד בפני עצמו, ואפשר להתחיל מכל מקום.",
  bemishnas: `סדרת הרצאות של ר׳ יואל על הרעיונות המרכזיים בתורתו של ${WRITER.rebbe}. כדאי לשמוע לפי הסדר, מההרצאה הראשונה.`,
  chazaros: "בשבת ובחג אי אפשר להקליט, ולכן ר׳ יואל זכר את דברי הרבי וחזר עליהם בעל פה. אלה הקלטות של החזרות, לפי שנה ופרשה.",
  farbrengens: "התוועדות היא ישיבה של חסידים יחד, עם דיבורים מהלב, סיפורים וניגונים. כאן ר׳ יואל מתוועד, לפי חודשי השנה.",
  nigunim: "ניגון הוא שיר חסידי, לפעמים בלי מילים, שפותח את הלב. כאן ניגוני חב״ד, לפי מי שחיבר אותם או שר אותם.",
};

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

module.exports = { SHELVES, ABOUT, REBBES, GROUPS, poolOf };
