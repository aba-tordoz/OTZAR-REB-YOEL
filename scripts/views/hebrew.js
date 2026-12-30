/* Hebrew numerals and the canonical order of chapters, parshiyos, months and years. */
"use strict";
const { chapterNumber } = require("../../js/text.js");
const HE_COLLATOR = new Intl.Collator("he");
const EN_COLLATOR = new Intl.Collator("en");

// Canonical Hebrew Sort Helpers
const GEM_MAP = { א:1, ב:2, ג:3, ד:4, ה:5, ו:6, ז:7, ח:8, ט:9, י:10, כ:20, ך:20, ל:30, מ:40, ם:40, נ:50, ן:50, ס:60, ע:70, פ:80, ף:80, צ:90, ץ:90, ק:100, ר:200, ש:300, ת:400 };
function parseHebNum(str) {
  const clean = (str || "").replace(/["'״׳\s]/g, "");
  if (!clean) return null;
  let sum = 0;
  for (const ch of clean) {
    if (!GEM_MAP[ch]) return null;
    sum += GEM_MAP[ch];
  }
  return sum || null;
}

const CHUMASH_ORD = { "ספר בראשית": 1, "ספר שמות": 2, "ספר ויקרא": 3, "ספר במדבר": 4, "ספר דברים": 5, "ספר דברים / שיר השירים": 5.5, "ימים טובים — מועדים": 6, "חנוכה ופורים": 6, "שיר השירים": 7, "שיר השירים / אלול": 7.5 };
const MONTH_ORD = { תשרי:1, חשון:2, כסלו:3, טבת:4, שבט:5, אדר:6, ניסן:7, אייר:8, סיון:9, תמוז:10, אב:11, אלול:12 };
const PARSHA_ORDER = ["בראשית","נח","לך לך","וירא","חיי שרה","תולדות","ויצא","וישלח","וישב","מקץ","ויגש","ויחי","שמות","וארא","בא","בשלח","יתרו","משפטים","תרומה","תצוה","כי תשא","ויקהל","פקודי","ויקרא","צו","שמיני","תזריע","מצורע","אחרי מות","קדושים","אמור","בהר","בחוקותי","במדבר","נשא","בהעלותך","שלח","קרח","חוקת","בלק","פנחס","מטות","מסעי","דברים","ואתחנן","עקב","ראה","שופטים","כי תצא","כי תבוא","נצבים","וילך","האזינו","וזאת הברכה"];
const YEAR_ALIAS = { עטרת: 679, עתר: 670, תנשא: 751, תש: 700, תערב: 672, תרסו: 666 };

function drillSortKey(val) {
  if (!val) return "9_";
  if (val.includes("דף השער")) return "0_0000";
  if (val.includes("חינוך קטן")) return "0_0001";
  let m = val.match(/^(?:פרק(?:ים)?|סימן(?:ים)?|סעיף(?:ים)?)\s+([א-ת"'״׳]+)/);
  if (m) {
    const n = parseHebNum(m[1]);
    if (n !== null) return "0_" + String(n + 10).padStart(4, "0");
  }
  const mChov = val.match(/חוברת\s+([א-ת"'״׳]+|\d+)/);
  if (mChov) {
    const n = /^\d+$/.test(mChov[1]) ? Number(mChov[1]) : parseHebNum(mChov[1]);
    if (n !== null) return "0_" + String(n + 10).padStart(4, "0");
  }
  m = val.match(/^(?:חלק|מלוקט[^ח]*חלק)\s+([א-ת"'״׳]+)/);
  if (m) {
    const n = parseHebNum(m[1]);
    if (n !== null) {
      const prefix = val.includes("מלוקט (מהדורת") ? "2_" : "1_";
      return prefix + String(n).padStart(4, "0");
    }
  }
  if (CHUMASH_ORD[val]) return "2_" + String(Math.round(CHUMASH_ORD[val] * 10)).padStart(4, "0");
  if (MONTH_ORD[val]) return "2_" + String(MONTH_ORD[val] * 10).padStart(4, "0");
  const parCand = val.split(/\s*›\s*/)[0].replace(/^פרשת\s+|^פר['׳"]?\s+/, "").replace(/\s*\([^)]*\)\s*$/, "").replace("כי תבא", "כי תבוא").trim();
  const pi = PARSHA_ORDER.indexOf(parCand);
  if (pi !== -1) return "3_" + String(pi).padStart(3, "0") + "_" + val;
  const mNum = val.match(/^(?:\[|Drive\s*\[|סדרה\s*#?|\s*)(\d{1,4})(?:[-_\s\]]|$)/i);
  if (mNum) return "4_" + String(Number(mNum[1])).padStart(4, "0") + "_" + val;
  const yrM = val.match(/(?:^|\s|מאמרים\s+)(עטר["'״׳]?ת|עת["'״׳]?ר|תנש["'״׳]?א|ת["'״׳]ש|תער["'״׳]?[א-ת]|ת[רש][א-ת"'״׳]{1,3}|ה'ת[א-ת"'״׳]{2,4})(?:\s|$|\))/);
  if (yrM) {
    const cleanYr = yrM[1].replace(/^ה'/, "").replace(/["'״׳]/g, "");
    const yrVal = YEAR_ALIAS[cleanYr] || parseHebNum(cleanYr);
    if (yrVal) return "5_" + String(yrVal).padStart(5, "0") + "_" + val;
  }
  if (val.includes("כללי") || val.includes("שונות")) return "8_" + val;
  return "6_" + val;
}

function sortValuesClean(arr) {
  if (arr.length < 2) return [...arr];
  const keyed = arr.map((val) => [val, drillSortKey(val)]);
  keyed.sort((a, b) => (a[1] !== b[1] ? EN_COLLATOR.compare(a[1], b[1]) : HE_COLLATOR.compare(a[0], b[0])));
  return keyed.map((pair) => pair[0]);
}

function numToHebOrder(n) {
  const ones = ["", "א'", "ב'", "ג'", "ד'", "ה'", "ו'", "ז'", "ח'", "ט'"];
  const tens = ["", "י'", "כ'", "ל'", "מ'", "נ'", "ס'", "ע'", "פ'", "צ'"];
  if (n <= 0 || n >= 100) return String(n);
  if (n === 15) return 'ט"ו';
  if (n === 16) return 'ט"ז';
  const t = Math.floor(n / 10), o = n % 10;
  if (!t) return ones[o];
  if (!o) return tens[t];
  return tens[t].replace("'", "") + '"' + ones[o].replace("'", "");
}

const HEMSHECH_SAMECH_VOV = 'המשך תרס"ו';
const HEMSHECH_AYEN_BEIS = 'המשך תער"ב';
const IGERET_HAKODESH = "תניא — אגרת הקודש וקונטרס אחרון";
function bookUnitNumber(value) {
  return chapterNumber(value.replace(/["'״׳“”‘’]/g, ""));
}

function bookNumberLabel(n) {
  if (n < 100) return numToHebOrder(n).replace(/'$/, "");
  if (n >= 400) return String(n);
  const suffix = n % 100 ? bookNumberLabel(n % 100).replace(/"/g, "") : "";
  const letters = " קרש"[Math.floor(n / 100)] + suffix;
  return letters.length < 2 ? letters : letters.slice(0, -1) + '"' + letters.slice(-1);
}

module.exports = {
  HE_COLLATOR, EN_COLLATOR, parseHebNum, drillSortKey, sortValuesClean, numToHebOrder, bookNumberLabel, bookUnitNumber,
  PARSHA_ORDER, MONTH_ORD, CHUMASH_ORD, HEMSHECH_SAMECH_VOV, HEMSHECH_AYEN_BEIS, IGERET_HAKODESH,
};
