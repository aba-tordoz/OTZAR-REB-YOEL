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
    [/\bb(?:a?a|o)[st]i\s*l\s*e?gani\b/g, "באתי לגני"],
    [/\bhachodesh\b/g, "החודש"],
    [/\bnigg?un(?:im)?\b/g, "ניגון|ניגונים"],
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

  /* Days, months and topics a visitor may write in English. Read in the question only, never added to the index. */
  const QUESTION_PAIRS = [
    [/\brosh\s*cho?desh\b/g, "ראש חודש"],
    [/\byud\s*(?:shvat|shevat|sh vat)\b/g, "י שבט|יוד שבט"], [/\byud\s*(?:te[st]|tet)\s*kislev\b/g, "יט כסלו"], [/\byud\s*beis\s*tamm?uz\b/g, "יב תמוז"],
    [/\bgimm?[ae]l\s*tamm?uz\b/g, "ג תמוז"], [/\byud\s*alef\s*niss?[ae]n\b/g, "יא ניסן"], [/\bcha?i\s*elul\b/g, "חי אלול"], [/\bchof\s*(?:beis|bet)\s*(?:shvat|shevat)\b/g, "כב שבט"],
    [/\bchof\s*(?:av|menachem\s*av)\b/g, "כ אב"], [/\bhe[iy]\s*te[bv]e[st]\b/g, "ה טבת"], [/\bchof\s*dal[ei][dt]\s*te[bv]e[st]\b/g, "כד טבת"], [/\btu\s*b[ei]?\s*(?:shvat|shevat|sh vat)\b/g, "טו בשבט"], [/\blag\s*b[ao]\s*omer\b/g, "לג בעומר"],
    [/\bsh(?:e|\s)?mini\s*atzere[st]\b/g, "שמיני עצרת"], [/\bhosh?ana\s*rab?b?a?h?\b/g, "הושענא רבה"], [/\bhann?ukk?ah?\b|\bchann?ukk?ah?\b/g, "חנוכה"],
    [/\btishre?i\b/g, "תשרי"], [/\b(?:mar)?cheshvan\b/g, "חשון"], [/\bkisle[vw]\b/g, "כסלו"], [/\bte[bv]e[st]h?\b/g, "טבת"], [/\bshvat\b|\bshevat\b/g, "שבט"], [/\badar\b/g, "אדר"], [/\bniss?[ae]n\b/g, "ניסן"],
    [/\biyy?ar\b/g, "אייר"], [/\bsivan\b/g, "סיון"], [/\btamm?uz\b/g, "תמוז"], [/\belul\b/g, "אלול"],
    [/\bahav(?:as|at)\s*(?:yisroel|yisrael)\b/g, "אהבת ישראל"], [/\btechi[yi]a[st]\s*ham[ei]+[st]im\b/g, "תחיית המתים"], [/\bhashgach(?:a|ah|as)\s*prat(?:is|it)\b/g, "השגחה פרטית"], [/\bba?al\s*shem\s*tov\b|\bbesht\b/g, "בעל שם טוב"],
    [/\b(?:sefer\s*)?hamaamarim\b/g, "ספר המאמרים"], [/\bachdu[st]\b/g, "אחדות"], [/\bhashem\b/g, "ה"], [/\bahava[hst]?\b/g, "אהבה"], [/\byira[hst]?\b/g, "יראה"], [/\bemuna[hst]?\b/g, "אמונה"], [/\bbitachon\b/g, "בטחון"], [/\bsimchah?\b/g, "שמחה"],
    [/\btes?huvah?\b|\btshuvah?\b/g, "תשובה"], [/\bgeul+ah?\b/g, "גאולה"], [/\bmos?hiach\b|\bmashiach\b/g, "משיח"], [/\btefill?ah?\b/g, "תפלה"], [/\btorah\b/g, "תורה"], [/\bmitzvah?\b|\bmitzvo(?:s|t|th)\b/g, "מצוה"],
    [/\bneshamah?\b/g, "נשמה"], [/\btzimtzum\b/g, "צמצום"], [/\bshabb?o?a?[st]\b/g, "שבת"], [/\byisroel\b|\byisrael\b/g, "ישראל"], [/\brambam\b/g, "רמבם"], [/\bshlichu[st]\b/g, "שליחות"], [/\bshluchim\b/g, "שלוחים"],
    [/\bhadran\b/g, "הדרן"], [/\bkuntre[st]\b/g, "קונטרס"], [/\bhemshech\b/g, "המשך"], [/\bstor(?:y|ies)\b|\bsippur(?:im)?\b/g, "סיפור"], [/\bzohar\b/g, "זהר|זוהר"], [/\bpirkei\s*avo[st]\b/g, "פרקי אבות"],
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

  // השם, ה׳, הוי׳: one word, "ה", also with a letter in front (בה׳). A single letter is never matched as the beginning of a word.
  const NAME = /(^|[^א-ת"״'׳])[ובלמכשד]{0,2}(?:השם|ה['׳’`]|הוי['׳’`]ה?|הוי[-־–]?ה)(?![א-ת"״])/g;

  function normalize(str, skipTranslit) {
    let s = str
      .toLowerCase()
      .replace(NAME, "$1ה ")
      .replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, "")
      .replace(/([א-ת])["'״׳“”‘’`]+(?=[א-ת])/g, "$1")
      .replace(/ליקוטי/g, "לקוטי")
      .replace(/יידיש/g, "אידיש")
      .replace(/מצוותיך/g, "מצותיך")
      .replace(/־/g, " ")
      .replace(/["'״׳“”‘’`\-–—_.,:;/\\()\[\]{}<>?!*+=^$#%&|~@]+/g, " ")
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
  /* Abbreviations written in full, the same way for the site's own names and for a question, so that both forms always meet.
     The tables stand in scripts/content/search_words.json: short is read with or without its sign (ר״ח, רח); signed only with it,
     because without it שמ״ע is the word שמע; phrases are full forms that people shorten differently (חג הסוכות = סוכות). */
  function speller({ short, signed, phrases }) {
    const SIGN = /["״“”'׳‘’`]/g, EDGE = /^["״“”]+|["״“”]+$/g;
    const rules = Object.entries(phrases).map(([from, to]) => [new RegExp(`(^|[^א-ת"״'׳])([ובלכמשד]?)${from.split(" ").join("[\\s־-]+")}(?![א-ת"״'׳])`, "g"), "$1" + to]);
    const word = (token, next) => {
      const core = token.replace(EDGE, ""), bare = core.replace(SIGN, ""), sign = /[א-ת]["״“”'׳‘’`]+[א-ת]$|[א-ת]['׳‘’`]$/.test(core);
      if (/^(?:פ|פר)$/.test(bare) && (sign || /^[\dא-ת]/.test(next))) {                       // פ׳ נח is a parsha, פ׳ ל״ב a chapter
        const n = next.replace(SIGN, "");
        return chapterNumber(n) && !/^(?:נח|צו)$/.test(n) ? "פרק" : "פרשת";
      }
      if (short[bare]) return short[bare];
      if (!sign) return token;
      for (let cut = 0; cut < 3 && cut < bare.length; cut++) {                                // also with letters in front: בר״ח, וש״פ, לפ׳
        const rest = bare.slice(cut);
        if (cut && !/^[ובלכמשדה]+$/.test(bare.slice(0, cut))) break;
        if (cut && rest === "פ") return "פרשת";
        if (signed[rest] || (cut && short[rest])) return signed[rest] || short[rest];
      }
      return token;
    };
    const spell = str => String(str || "").replace(/([א-ת"״“”'׳‘’`]+)(?=([\s־-]*)([\dא-ת"״“”'׳‘’`]*))/g, (m, token, gap, next) => (/[א-ת]/.test(token) ? word(token, gap ? next : "") : token));
    return { spell, canon: str => rules.reduce((s, [from, to]) => s.replace(from, to), spell(str)) };
  }
  const catalogFull = memo((s) => expandYearSearchTokens(expandChapters(normSearchText(s))), 20000);
  function catalogSearchText(str, skipExpand = false) {
    if (!str) return "";
    return skipExpand ? expandChapters(normSearchText(str, true)) : catalogFull(String(str));
  }

  function buildQueryTerms(rawQuery) {
    let s = catalogSearchText(rawQuery, true);
    if (!s) return [];
    const found = [];                                      // ~n~ keeps the place of a translated word in the question
    for (const [pat, heb] of ASCII_LOWER_RE.test(s) ? [...QUESTION_PAIRS, ...SEARCH_TRANSLIT_PAIRS] : []) {
      s = s.replace(pat, (matched) => " ~" + (found.push([...heb.split("|"), matched.trim()]) - 1) + "~ ");
    }
    return s.split(" ").filter(Boolean).map((tok) => (tok[0] === "~" ? found[parseInt(tok.slice(1), 10)] : tok));
  }

  /* English spellings of one Hebrew name brought to one form: likkutei = likutei, sichot = sichos, torah = tora. For names of books only. */
  function latin(str) {
    return str.replace(/kh/g, "ch").replace(/ts/g, "tz").replace(/(.)\1/g, "$1").replace(/[aeo][iy]/g, "e").replace(/([aeiou])(?:th|t)\b/g, "$1s").replace(/([a-z])h(?=r|\b)/g, (m, c) => (/[cs]/.test(c) ? m : c));
  }

  /* The same for names of parshiyos and days, however they are cut into words: ki sisa = kisisa, re'eh = reeh */
  const englishKey = tokens => tokens.map(latin).join("").replace(/kh/g, "ch").replace(/w/g, "v").replace(/(.)\1+/g, "$1");

  return { englishKey, speller, chapterNumbers, chapterNumber, normSearchText, catalogSearchText, expandYearSearchTokens, buildQueryTerms, latin, chapterLetters: (n) => HEB_NUM_TO_STR.get(n) || "" };
});
