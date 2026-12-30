/* Hebrew numbers, years and search spelling rules.
   Shared by the browser (search page) and by scripts/build_views.js, so an entry is indexed
   exactly the way a visitor's query is read. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OtzarText = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const chapterNumbers = new Map();
  for (let n = 1; n < 400; n++) {
    const rest = n % 100;
    const suffix = rest === 15 ? "טו" : rest === 16 ? "טז" :
      (" יכלמנסעפצ"[Math.floor(rest / 10)] + " אבגדהוזחט"[rest % 10]).trim();
    chapterNumbers.set((" קרש"[Math.floor(n / 100)] + suffix).trim(), n);
  }

  const HEB_YEAR_TO_NUM = new Map([["תרעו",676],["תערב",672],["תרעב",672],["תרסו",666],["עטרת",679],["תנשא",751],["תשנא",751]]);
  const HEB_NUM_TO_STR = new Map();
  for (const [heb, num] of chapterNumbers) HEB_NUM_TO_STR.set(num, heb);

  const SEARCH_TRANSLIT_PAIRS = [
    [/\btanya\b/g, "תניא"],
    [/\bchazar(?:a|ah|os)\b|\bchzoroh\b/g, "חזרה|חזרות"],
    [/\bchass?id(?:us|ut)\b/g, "חסידות"],
    [/\bmaamar(?:im)?\b/g, "מאמר|מאמרים"],
    [/\bsich(?:a|os|ot|ois)\b/g, "שיחה|שיחות"],
    [/\bfarbrengen\b|\bfabrengen\b/g, "התוועדות|התוועדויות"],
    [/\blikk?utei\b/g, "לקוטי"],
    [/\bsamech\s*vov\b|\bsamach\s*vav\b/g, "תרסו|סו"],
    [/\bay[ei]n\s*b(?:ei[st]|et)\b/g, "תערב"],
    [/\bmeluk(?:at|ot)\b/g, "מלוקט"],
    [/\btorah\s*o[iy]r\b/g, "תורה אור"],
    [/\bderech\s*mitzv(?:os|ot|osecha)\b/g, "דרך מצותיך"],
    [/\bba?asi\s*legani\b/g, "באתי לגני"],
    [/\bhachodesh\b/g, "החודש"],
    [/\bnig(?:un|unim)\b/g, "ניגון|ניגונים"],
    [/\bparsh(?:as|at|a)\b/g, "פרשת|פרשה"],
    [/\bvei?yadata\b/g, "וידעת"],
    [/\bveata\b/g, "ועתה"],
    [/\bshema\b/g, "שמע"],
    [/\byom\s*tov\b|\byomtov\b/g, "יום טוב"],
    [/\brosh\s*hashan(?:a|ah)\b/g, "ראש השנה"],
    [/\byom\s*kippur\b|\bkippur\b/g, "יום כיפור|כיפורים"],
    [/\bsukk?(?:os|ot)\b/g, "סוכות"],
    [/\bsimchas\s*torah\b/g, "שמחת תורה"],
    [/\bchanuk(?:ah|a)\b/g, "חנוכה"],
    [/\bpurim\b/g, "פורים"],
    [/\bpesach\b/g, "פסח"],
    [/\bshavu(?:os|ot)\b/g, "שבועות"],
    [/\bbere?ishi[st]\b/g, "בראשית"], [/\bnoach\b/g, "נח"], [/\blech\b/g, "לך"],
    [/\bvaye?ira\b/g, "וירא"], [/\bchayei\b/g, "חיי שרה"], [/\btoldo[st]\b/g, "תולדות"],
    [/\bvayetzei\b/g, "ויצא"], [/\bvayishlach\b/g, "וישלח"], [/\bvayeshev\b/g, "וישב"],
    [/\bmiketz\b/g, "מקץ"], [/\bvayigash\b/g, "ויגש"], [/\bvayechi\b/g, "ויחי"],
    [/\bshemo[st]\b/g, "שמות"], [/\bvaera\b/g, "וארא"], [/\bbesh?alach\b/g, "בשלח"],
    [/\byi[st]ro\b/g, "יתרו"], [/\bmishpatim\b/g, "משפטים"], [/\bterum(?:ah|a)\b/g, "תרומה"],
    [/\btetzaveh\b/g, "תצוה"], [/\bki\s*[st]isa\b|\btisa\b/g, "תשא"], [/\bvayakhel\b/g, "ויקהל"],
    [/\bpekudei\b/g, "פקודי"], [/\bvayikra\b/g, "ויקרא"], [/\btzav\b/g, "צו"],
    [/\bsh(?:e)?mini\b/g, "שמיני"], [/\btazria\b/g, "תזריע"], [/\bmetzora\b/g, "מצורע"],
    [/\bacharei\b/g, "אחרי"], [/\bkedoshim\b/g, "קדושים"], [/\bemor\b/g, "אמור"],
    [/\bbehar\b/g, "בהר"], [/\bbechuko[st]ai\b/g, "בחוקותי"], [/\bbamidbar\b/g, "במדבר"],
    [/\bnaso\b/g, "נשא"], [/\bbehaalo[st]echa\b|\bbehaloscha\b/g, "בהעלותך"], [/\bshelach\b|\bshlach\b/g, "שלח"],
    [/\bkorach\b/g, "קרח"], [/\bchuka[st]\b/g, "חוקת"], [/\bbalak\b/g, "בלק"],
    [/\bpinchas\b/g, "פנחס"], [/\bmato[st]\b/g, "מטות"], [/\bmasei\b/g, "מסעי"],
    [/\bdevarim\b/g, "דברים"], [/\bvae[st]chanan\b/g, "ואתחנן"], [/\be?ikev\b/g, "עקב"],
    [/\breeh\b/g, "ראה"], [/\bshoftim\b/g, "שופטים"], [/\bte[ti]zei\b/g, "תצא"],
    [/\btavo\b/g, "תבוא"], [/\bnitzavim\b/g, "נצבים"], [/\bvayeilech\b/g, "וילך"],
    [/\bhaazinu\b/g, "האזינו"], [/\bvezo[st]\b/g, "וזאת"],
  ];

  const SPECIAL_YEAR_ALIASES = new Map([
    [672, "5672 תרעב תערב עב"],
    [666, "5666 תרסו סו"],
    [679, "5679 תרעט עטרת"],
    [751, "5751 תשנא תנשא"],
  ]);

  function expandYearSearchTokens(text) {
    return text.replace(/(^| )(?:(5[67]\d\d)|((?:ה)?ת(?:ר|ש)[א-ת]{1,3}|תערב|עטרת|תנשא))(?= |$)/g, (m, sp, engYr, hebYr) => {
      if (engYr) {
        const n = Number(engYr) - 5000;
        if (SPECIAL_YEAR_ALIASES.has(n)) return `${sp}${SPECIAL_YEAR_ALIASES.get(n)}`;
        const hund = Math.floor(n / 100);
        const low = HEB_NUM_TO_STR.get(n % 100) || "";
        const prefix = hund === 6 ? "תר" : (hund === 7 ? "תש" : "");
        if (prefix && (n % 100 === 0 || low)) {
          return `${sp}${engYr} ${prefix}${n % 100 === 0 ? "" : low}`;
        }
      } else if (hebYr) {
        const clean = hebYr.replace(/^ה/, "");
        const mapped = HEB_YEAR_TO_NUM.get(clean);
        if (mapped) return SPECIAL_YEAR_ALIASES.has(mapped) ? `${sp}${SPECIAL_YEAR_ALIASES.get(mapped)} ${hebYr}` : `${sp}${hebYr} ${5000 + mapped}`;
        const cent = clean.startsWith("תר") ? 600 : (clean.startsWith("תש") ? 700 : 0);
        const tail = clean.slice(2);
        const low = tail === "" ? 0 : chapterNumbers.get(tail);
        if (cent && (tail === "" || low)) {
          const full = cent + low;
          return SPECIAL_YEAR_ALIASES.has(full) ? `${sp}${SPECIAL_YEAR_ALIASES.get(full)} ${hebYr}` : `${sp}${hebYr} ${5000 + full}`;
        }
      }
      return m;
    });
  }

  const ASCII_LOWER_RE = /[a-z]/;
  function memo(fn, max) {
    const cache = new Map();
    return (key) => {
      let hit = cache.get(key);
      if (hit === undefined) {
        hit = fn(key);
        if (cache.size > max) cache.clear();
        cache.set(key, hit);
      }
      return hit;
    };
  }

  function normalize(str, skipTranslit) {
    let s = str
      .toLowerCase()
      .replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, "")
      .replace(/([א-ת])["'״׳“”‘’`]+(?=[א-ת])/g, "$1")
      .replace(/ליקוטי/g, "לקוטי")
      .replace(/יידיש/g, "אידיש")
      .replace(/מצוותיך/g, "מצותיך")
      .replace(/־/g, " ")
      .replace(/["'״׳”’`\-–_.,:/\\()\[\]]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (s && !skipTranslit && ASCII_LOWER_RE.test(s)) {
      for (const [pat, heb] of SEARCH_TRANSLIT_PAIRS) {
        pat.lastIndex = 0;
        if (pat.test(s)) s += " " + heb.replace(/\|/g, " ");
      }
    }
    return s;
  }
  const normFull = memo((s) => normalize(s, false), 20000);
  const normRaw = memo((s) => normalize(s, true), 20000);
  function normSearchText(str, skipTranslit = false) {
    if (!str) return "";
    const key = String(str);
    return skipTranslit ? normRaw(key) : normFull(key);
  }

  function chapterNumber(word) {
    return /^\d+$/.test(word) ? Number(word) : chapterNumbers.get(word);
  }

  function expandChapters(s) {
    return s.replace(/(^| )פרק ([א-ת]+|\d+)(?= |$)/g, (match, space, word) => {
      const n = chapterNumber(word);
      return n ? space + "פרק#" + n + "#" : match;
    });
  }
  const catalogFull = memo((s) => expandYearSearchTokens(expandChapters(normSearchText(s))), 20000);
  function catalogSearchText(str, skipExpand = false) {
    if (!str) return "";
    return skipExpand ? expandChapters(normSearchText(str, true)) : catalogFull(String(str));
  }

  function buildQueryTerms(rawQuery) {
    let s = catalogSearchText(rawQuery, true);
    if (!s) return [];
    const terms = [];
    for (let i = 0; i < SEARCH_TRANSLIT_PAIRS.length; i++) {
      const [pat, heb] = SEARCH_TRANSLIT_PAIRS[i];
      s = s.replace(pat, (matched) => {
        const alts = [...new Set([...heb.split("|"), matched.trim()].filter(Boolean))];
        terms.push(alts.length > 1 ? alts : alts[0]);
        return " ";
      });
    }
    for (const tok of s.split(" ")) {
      if (tok) terms.push(tok);
    }
    return terms;
  }

  return { chapterNumbers, chapterNumber, normSearchText, catalogSearchText, expandYearSearchTokens, buildQueryTerms };
});
