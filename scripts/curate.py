"""
Placement rules every recording passes through, whatever its source.

Called by build_site_data.py:
  place(items)     after maamar tagging, before years / A-B pairing / duplicate detection.
  hebraize(items)  after duplicate detection, before titles are copied into dup links.

Rules are written per folder/label, never per screen, so a new import with the same
kind of label lands in the right place without further work. When a recording cannot be
identified with certainty it is left where it is.
"""
import collections
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))

ZAKEN = 'כ"ק אדמו"ר הזקן'
ZZ = 'כ"ק אדמו"ר הצמח צדק'
RASHAB = 'כ"ק אדמו"ר הרש"ב'
RAYATZ = 'כ"ק אדמו"ר מוהריי"צ'
REBBE = 'כ"ק אדמו"ר'

MELUKAT = "ספר המאמרים מלוקט"
MUGA = "מאמרים (בלתי מוגה ותורת מנחם)"
ANNUAL = "ספרי המאמרים וקונטרסים"
SUGYOS = "סוגיות בחסידות"
SUGYOS_B = "מושגים וסוגיות בחסידות"
FARB = "התוועדויות חסידים וזיכרונות"
CHAZ = "חזרות על התוועדויות הרבי"

V_BASI = "באתי לגני"
V_MUGA = "מאמרים בלתי מוגה"
V_5752 = 'ספר השיחות תשנ"ב'
V_5665 = 'המשך חג השבועות תרס"ה'
V_5659 = 'המשך תרנ"ט'

_Q = str.maketrans("", "", "\"'״׳”“’‘`")


def _load(name, default):
    p = os.path.join(HERE, name)
    if not os.path.exists(p):
        return default
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


# --------------------------------------------------------------------------- years
_ONES = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"]
_TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"]


def heb_year(n):
    """5743 -> תשמ"ג"""
    n -= 5000
    s = "ת" * (n // 400)
    n %= 400
    s += {0: "", 1: "ק", 2: "ר", 3: "ש"}[n // 100]
    n %= 100
    s += {15: "טו", 16: "טז"}.get(n) or _TENS[n // 10] + _ONES[n % 10]
    s = {"תרעט": "עטרת", "תרע": "עתר"}.get(s, s)
    return f'{s[:-1]}"{s[-1]}'


def numeral(n):
    """49 as a Hebrew number with its quote mark"""
    s = {0: "", 1: "ק", 2: "ר", 3: "ש", 4: "ת"}[n // 100]
    n %= 100
    s += {15: "טו", 16: "טז"}.get(n) or _TENS[n // 10] + _ONES[n % 10]
    return f'{s[:-1]}"{s[-1]}' if len(s) > 1 else s + "'"


_YEAR_BY_KEY = {heb_year(n).translate(_Q): n for n in range(5630, 5790)}
_YEAR_BY_KEY.update({"תרעט": 5679, "תרע": 5670, "תשדמ": 5744, "תנשא": 5751, "תשחי": 5718, "העתר": 5675})
# Unquoted spellings that are also ordinary words must carry a quote mark to count as a year.
_WORDS = {"תשא", "תשב", "תרע", "עתר", "תרף", "תשמח"[:3] + "ע", "תשע", "תשי", "תרצה", "תרפא", "תשיב", "תרפה"}


def year_num(text):
    """The Hebrew or Gregorian-style (57xx) year named in a label, or 0."""
    t = str(text or "")
    m = re.search(r"(?<!\d)5[67]\d\d(?!\d)", t)
    if m:
        return int(m.group())
    for m in re.finditer(r"(?<![א-ת])([א-ת]{1,4}(?:[\"״”']{1,2}[א-ת]))(?![א-ת])", t):
        k = m.group(1).translate(_Q)
        n = _YEAR_BY_KEY.get(k) or (_YEAR_BY_KEY.get(k[1:]) if k[:1] == "ה" else None)
        if n:
            return n
    for w in re.findall(r"(?<![א-ת\"״'׳])([א-ת]{3,4})(?![א-ת\"״'׳])", t):
        if w not in _WORDS and w in _YEAR_BY_KEY:
            return _YEAR_BY_KEY[w]
    return 0


def quote_year(text):
    """Write unquoted Hebrew years with their quote mark: תשכו -> תשכ"ו"""
    def f(m):
        w = m.group(1)
        if w in _WORDS or w not in _YEAR_BY_KEY or w[0] != "ת":
            return w
        return heb_year(_YEAR_BY_KEY[w]) if w not in ("תרעט", "תרע") else w
    return re.sub(r"(?<![א-ת\"״'׳])([א-ת]{3,4})(?![א-ת\"״'׳])", f, text)


def set_year(x, n):
    x["y"], x["yn"] = [heb_year(n)], n
    x["decs"] = [heb_year(n // 10 * 10)] if x.get("decs") else x.get("decs") or []


# --------------------------------------------------------------------------- Melukat
def _norm(s):
    s = s.translate(_Q).replace("־", " ").replace("אלוקים", "אלקים").replace("עניין", "ענין").replace("רבינו", "רבנו")
    s = re.sub(r"\bהוי\b", "ה", s)
    for a, b in (("יוט של רה", "יום טוב של ראש השנה"), ("יום טוב של רה", "יום טוב של ראש השנה"),
                 ("תר מצות", "תנו רבנן מצות"), ("תר נר", "תנו רבנן מצות נר"), ("תנו רבנן נר", "תנו רבנן מצות נר"),
                 ("ועתה ברחמיך", "ואתה ברחמיך"), ("ואתה יגדל", "ועתה יגדל"), ("את ה האמרנו", "את ה האמרת"),
                 ("אתה האמרת", "את ה האמרת"), ("והנה פרח", "הנה פרח"), ("ויקרא משה", "ויקרא אל משה"),
                 ("זאת חוקת", "וידבר גו זאת חוקת"), ("זאת חקת", "וידבר גו זאת חוקת"), ("אמר רב אושעיא", "אמר ר אושעיא"),
                 ("ואלה פקודי", "אלה פקודי"), ("קדושים תהיו", "דבר אל כל עדת בני ישראל קדושים תהיו"),
                 ("דבר אל בני ישראל", "דבר אל כל עדת בני ישראל"), ("דבר אל בני", "דבר אל כל עדת בני"),
                 ("להבין ענין התורה", "להבין ענין שמחת תורה"), ("להבין נר חנוכה", "להבין ענין נרות חנוכה"),
                 ("להבין ענין נר חנוכה", "להבין ענין נרות חנוכה"), ("מצה יד", "מצה זו"), ("וחזקת", "וחזקת והיית"),
                 ("הדרן יארצייט", "הדרן על סדר הלימוד ליארצייט"), ("מרגלה", "מרגלא"), ("והי עקב", "והיה עקב"),
                 ("והי ביום", "והיה ביום"), ("רוני ושמחי", "רני ושמחי"), ("על כן קראו לימים וכו", "על כן קראו לימים"),
                 ("ויאמר גו מחר", "ויאמר מחר"), ("להבין ענין רשבי", "להבין ענין רשבי"), ("בבאים", "הבאים"),
                 ("ארבע ראשי", "ארבעה ראשי"), ("בעוזרו", "בעוזרי"), ("השקיפה", "השקיפה ממעון"), ("גדול יהיה", "גדול יהי")):
        if a in s and (b in a or b not in s):
            s = s.replace(a, b)
    return s


def _skel(w):
    return w[:1] + re.sub("[יו]", "", w[1:]) if len(w) > 2 else w


def _words(s):
    s = re.sub(r"\([^)]*\)", " ", _norm(s))
    return [_skel(w) for w in re.findall("[א-ת]+", s)]


TOC = []  # (volume 1..6, index, printed title, year, words)
for _vi, _v in enumerate(_load("melukat_toc.json", [])):
    for _i, _n in enumerate(_v):
        TOC.append((_vi + 1, _i, _n, year_num(_n) if "קונטרס" not in _n else 0, _words(_n)))
VOLS = {i + 1: f"מלוקט (מהדורת קה\"ת) — חלק {c}'" for i, c in enumerate("אבגדהו")}
_VOL_LETTER = {c: i + 1 for i, c in enumerate("אבגדהו")}

# Opening words of the Rebbe's maamarim as the English-speaking archives spell them.
TRANSLIT = [
    (r"a[ln]\s*i?\s*k[ea]i?n\s*karu", "על כן קראו לימים האלה פורים"),
    (r"kim[ae]i?y?\s*tz", "כימי צאתך"), (r"g[ao]dol\s*(?:y?ihi?y?i?[eh]*|yhi[eh]*|iye|yihye)", "גדול יהי' כבוד הבית הזה"),
    (r"i?y?i?vchar", "יבחר לנו"), (r"ha?s?hama?im\s*kis|hashomayim", "השמים כסאי"),
    (r"b[ao]y?oi?m\s*hasheni|\bbayoim\b", "ביום השני הקריב"), (r"b.?[aeo]?y?o[iy]?m\s*asht", "ביום עשתי עשר יום"),
    (r"barr?[ou]+ch\d?\s*shea?s", "ברוך שעשה נסים"), (r"bas+[iu]\s*l[e'’]?\s*g|bosi\s*l|\bbasi\b", "באתי לגני"),
    (r"be?a?ch?o[iy]?desh\s*h?|bachoidesh", "בחודש השלישי"), (r"\bhachodesh\b(?!\s*hashlishi)", "החודש הזה"),
    (r"hachodesh\s*hashlishi", "בחודש השלישי"),
    (r"balail?a[yh]*\s*h", "בלילה ההוא"), (r"b['’]?assuko[ts]|b['’]sukk?os", "בסוכות תשבו"),
    (r"bishoah?\s*she", "בשעה שעלה משה"), (r"ke?t[sz]\s*l", "קץ שם לחושך"), (r"ki\s*y?i?[sh]+a?lch", "כי ישאלך בנך"),
    (r"lehavin\s*in+yan\s*n", "להבין ענין נרות חנוכה"), (r"m[ae]r[ag]+[el]*a?\d?\s*(?:b|mi)", "מרגלא בפומי' דרבא"),
    (r"p[ao]s?[ts]*[ao]ch\s*eli", "פתח אליהו"), (r"p[ao]d[oa]?h?\s*b[ei'’\s]*\s*sh[oa]", "פדה בשלום"),
    (r"shuv[ao]h?\s*[yi]s", "שובה ישראל"), (r"tz?iy?on\s*be?mish", "ציון במשפט תפדה"),
    (r"va[iy]e?daber\s*el", "וידבר אלקים"), (r"ve?['’]?ata[h]?\s*te?['’]?tzav", "ואתה תצוה"),
    (r"vechol\s*ad", "וכל אדם"), (r"ve?a?i?n[ao]c[h]?[ao]?h?\s*al|\bvinacha\b|\bvenoch\b|\bnocha\b", "ונחה עליו"),
    (r"ve?ata\s*yigd", "ועתה יגדל נא"), (r"v['’]?e?ch[oa]?z[ao]", "וחזקת והיית לאיש"), (r"v['’e]?eileh\s*hamish", "ואלה המשפטים"),
    (r"v['’]?david\s*avd|ve'dovid", "ודוד עבדי"), (r"v['’]atah\s*berach", "ואתה ברחמיך הרבים"),
    (r"v['’]yiten", "ויתן לך האלקים"), (r"beha['’]alose?ch|beha['’]alasch", "בהעלותך את הנרות"),
    (r"vehinei\s*parach", "הנה פרח מטה אהרן"), (r"vw?e?shavti", "ושבתי בשלום"), (r"v?ele\s*pikud", "אלה פקודי"),
    (r"\bz['’]?e?h?[-\s]*hayom\s*tech", "זה היום תחלת מעשיך"), (r"\bzeh?[-\s]*h?ayom\b", "זה היום"),
    (r"m['’]?achar\s*chodesh", "מחר חודש"), (r"ani\s*le?dodi", "אני לדודי"), (r"habaim\s*ya", "הבאים ישרש יעקב"),
    (r"havaya\w*\s*li", "ה' לי בעוזרי"), (r"zos\s*chukas", "זאת חוקת התורה"), (r"kol\s*yisroel", "כל ישראל"),
    (r"mayim\s*rab", "מים רבים"), (r"ve?haya\s*eikev", "והיה עקב"), (r"lecha\s*dodi", "לכה דודי"),
    (r"al\s*shlosha", "על שלשה דברים"), (r"adon\s*olam", "אדון עולם"), (r"vaeirah?\s*el", "וארא אל אברהם"),
    (r"hasom\s*naf|hashem\s*naf", "השם נפשנו בחיים"), (r"bas+uk+ot", "בסוכות תשבו"), (r"es\s*havaya", "את ה' האמרת"),
    (r"bereishis\s*barah", "בראשית ברא"), (r"gal\s*einai", "גל עיני"), (r"lehavin\s*in+yan\s*sim", "להבין ענין שמחת תורה"),
    (r"lehavin\s*in+yan\s*tech", "להבין ענין תחיית המתים"), (r"lehavin\.\.ch", "להבין ענין נרות חנוכה"),
    (r"tanu\s*rab", "תנו רבנן מצות נר"), (r"v['’]?isha\s*achas", "ואשה אחת"), (r"kedoshim\s*teh", "קדושים תהיו"),
    (r"vayatzay\s*yakov", "ושבתי בשלום"), (r"kimey", "כימי צאתך"), (r"barouch\s*she", "ברוך שעשה נסים"), (r"vechoz[ao]h?to", "וחזקת והיית"), (r"matza\s*zu", "מצה זו"), (r"hayoi?sheves", "היושבת בגנים"),
]
TRANSLIT = [(re.compile(a, re.I), b) for a, b in TRANSLIT]


def head_of(text):
    """Opening words of the maamar named in a label, in Hebrew; '' when none is recognised."""
    s = str(text or "")
    s = re.sub(r"^.*?ד[\"״'׳]{1,2}ה\s+", "", s)
    heb = re.sub(r"^(?:[\d\s\-–.]+)", "", s)
    if len(re.findall("[א-ת]", heb)) >= 4 and not re.match(r"\s*[A-Za-z]{3}", heb):
        return heb
    for rx, h in TRANSLIT:
        if rx.search(s):
            return h
    return ""


def vol_hint(x):
    blob = " ".join(str(x.get(k) or "") for k in ("v", "gid", "sub", "ser", "alb"))
    m = re.search(r"Mi?e?lukat[-\s]*(\d)", blob, re.I) or re.search(r"מלוקט\s+(?:חלק\s+)?([א-ו])(?![א-ת\"״])", blob) \
        or re.search(r"קה\"ת\) — חלק ([א-ו])'", blob)
    if not m:
        return 0
    g = m.group(1)
    return int(g) if g.isdigit() and 1 <= int(g) <= 6 else _VOL_LETTER.get(g, 0)


def melukat_match(text, year=0, vol=0, need_year=False):
    """Printed entry for a label. A name alone is accepted only when it can mean one entry."""
    w = _words(re.sub(r"\s-\s*(?:ת\S+)?\s*$", "", head_of(text) or ""))
    if not w:
        return None
    # A known year decides first, so that a longer name of another year cannot win.
    pool = [e for e in TOC if e[3] == year] if year else TOC
    if year and not pool:
        return None
    if w[0] == _skel("ויאמר") and "מחר" in w:
        pool = [e for e in pool if "מחר" in e[4]]
        w = pool[0][4] if len(pool) == 1 else w
    best, hits = 0, []
    for e in pool:
        n = 0
        while n < min(len(w), len(e[4])) and w[n] == e[4][n]:
            n += 1
        # "מחר חודש" is how the archives shorten the two entries that open ויאמר ...
        if n == 0 and w[:2] == ["מחר", "חדש"] and "מחר" in e[4]:
            n = 2
        if n >= min(2, len(e[4])) and n or (n and year and len(w) == 1 and len(w[0]) > 2):
            if n > best:
                best, hits = n, []
            if n == best:
                hits.append(e)
    if not hits:
        return None
    if year:
        same = hits
        if len(same) > 1 and vol:
            same = [e for e in same if e[0] == vol] or same
        if len(same) > 1 and same[0][2] == same[-1][2]:   # printed in two volumes: the later, full edition
            same = same[-1:]
        m = re.search(r"\((הא|הב)'?\)", text)
        if m and len(same) == 2:
            return same[0 if m.group(1) == "הא" else 1]
        return same[0] if len(same) == 1 else None
    if need_year:
        return None
    if vol:
        hits = [e for e in hits if e[0] == vol] or hits
    m = re.search(r"\((?:הא|הב)'?\)", text)
    if m and len(hits) == 2:
        return hits[0 if "הא" in m.group() else 1]
    return hits[0] if len(hits) == 1 else None


def melukat_label(e):
    """Label used on the recordings: 'name - year', the form the site already uses."""
    m = re.match(r"^(.*?) \((ת[^()\s]*[\"״][א-ת])\)$", e[2])
    if not m or "(" in m.group(1):
        return e[2].replace("׳", "'").replace("״", '"')
    return f"{m.group(1)} - {m.group(2)}".replace("׳", "'").replace("״", '"')


# Labels whose year is known to be a slip in the source: (words, wrong year) -> right year
YEAR_SLIPS = {
    ("להבין ענין נרות חנוכה", 5727): 5726, ("ביום עשתי עשר יום", 5749): 5731,
    ("ה' לי בעוזרי", 5717): 5714, ("ברוך שעשה נסים", 5738): 5715,
    ("שיר המעלות", 5729): 5722, ("להבין ענין תחיית המתים", 5733): 5746,
    ("ואשה אחת", 5726): 5746,
}


def _slip(head, year):
    w = _words(head)
    for (h, bad), good in YEAR_SLIPS.items():
        hw = _words(h)
        if year == bad and w[:len(hw)] == hw:
            return good
    return year


def set_melukat(x, e, log):
    lab = melukat_label(e)
    log["melukat: " + ("moved in" if x["b"] != MELUKAT else "labelled")] += 1
    x.update(cat="ספרים", r=REBBE, b=MELUKAT, v=VOLS[e[0]], vo=e[0], sec=lab, ma=lab)
    x.pop("mas", None)
    if e[3]:
        set_year(x, e[3])
        x["mo"] = e[3] * 100 + e[1] + 1
    return x


def _labels(x):
    """Labels of a recording, most specific first."""
    sub = [p.strip() for p in str(x.get("sub") or "").split("›")]
    return [x.get("t") or "", x.get("ma") or "", x.get("sec") or "", *reversed(sub), x.get("alb") or ""]


def resolve_melukat(x, need_year=False):
    vol = vol_hint(x)
    labels = _labels(x)
    yfall = next((y for y in map(year_num, labels) if 5710 <= y <= 5752), 0) or (
        x.get("yn") if 5710 <= (x.get("yn") or 0) <= 5752 else 0)
    for lab in labels:
        h = head_of(lab)
        if not h:
            continue
        y = year_num(lab)
        y = _slip(h, y if 5710 <= y <= 5752 else yfall)
        e = melukat_match(h if "(ה" not in lab else lab, y, vol, need_year)
        if not e and vol and not need_year and "igirsa" in f"{x.get('sub')} {x.get('gid')} {x.get('alb')}":
            e = melukat_match(h, 0, vol)   # a reading of the printed book: the volume is certain, the year is not
        if e:
            return e
    return None


# --------------------------------------------------------------------------- moves
def move(x, log, why, **kw):
    log[why] += 1
    x.update(kw)
    if "ma" in kw:
        x.pop("mas", None)


MONTHS = ["תשרי", "חשון", "כסלו", "טבת", "שבט", "אדר", "ניסן", "אייר", "סיון", "תמוז", "אב", "אלול"]
EVENT_MONTH = [
    ("תשרי", r"סוכות|sukkos|שמחת תורה|simchas|שמיני עצרת|ראש השנה|rosh hash|יום כיפור|kippur|6 ?tish|ו['׳]? תשרי|תשרי|tishr"),
    ("חשון", r"כ['׳]?[\"״]?ף? (?:מר)?חשון|חשון|חשוון|cheshv"),
    ("כסלו", r"חנוכה|chanu|kislev|kislav|כסלו"), ("טבת", r"טבת|teves|nitul|ניטל"),
    ("שבט", r"יו\"?ד שבט|שבט|shvat|shevat|shivat"), ("אדר", r"פורים|purim|אדר|\badar"),
    ("ניסן", r"פסח(?! שני)|pesach(?! sheni)|ניסן|nis+an"), ("אייר", r"ל['\"״-]*ג[\s-]*בעומר|lag b|פסח שני|אייר|iyar|iy+ar"),
    ("סיון", r"שבועות|shavu|סיון|סיוון|sivan"), ("תמוז", r"תמוז|tamm?uz"),
    ("אב", r"מנחם[- ]אב|menachem av|\bכ['׳\"]?ף? (?:מנ)?[\"״]?אב\b|chof av"), ("אלול", r"אלול|elul"),
]
EVENT_MONTH = [(m, re.compile(r, re.I)) for m, r in EVENT_MONTH]


def month_of(*texts):
    for t in texts:
        for m, rx in EVENT_MONTH:
            if rx.search(str(t or "")):
                return m
    return ""


TOPIC_MERGE = {
    "אחדות השם": "אחדות ה'", "יג עיקרים": 'י"ג עיקרים', "סיום הרמבם": 'סיום הרמב"ם', "Siyum Harambam": 'סיום הרמב"ם',
}
TOPIC_RULES = [
    (r"Shlichus|kinnus|kinus hashl", SUGYOS, SUGYOS_B, "כינוס השלוחים וענייני שליחות"),
    (r"siyum ho?a?rambam", SUGYOS, SUGYOS_B, 'סיום הרמב"ם'),
    (r"^BiMishnas|\bBiMishnas Rabaynu", SUGYOS, "במשנת רבינו", "שיעורי במשנת רבינו"),
    (r"י-שבט", "ענינא דיומא", "שבט", 'יו"ד שבט'),
    (r"ראש-השנה|rosh ?hash", "ענינא דיומא", "תשרי", "ראש השנה"), (r"yom kip", "ענינא דיומא", "תשרי", "יום כיפור"),
    (r"19 kisl|yud tes kis", "ענינא דיומא", "כסלו", 'י"ט כסלו'), (r"lag bu", "ענינא דיומא", "אייר", 'ל"ג בעומר'),
    (r"^Kuntris|(?<!\S)רשימות$", "ספרים", "רשימות", "רשימות"),
]
DM_MITZVOS = [
    (r"amal[ei]i?k|amoleik|עמלק", "זכירת ומחיית עמלק"),
]
# Tape sets of one folder ("י כהן דרך מצוותיך"): each numbering style is one mitzvah. Established from the
# recordings of the same tapes that were matched by sound to labelled recordings already on the site.
DM_TAPES = [
    (r"^Derech Mitzvotecha \d+b?$", "אחדות ה'"),
    (r"^(?:.* — )?(?:1 A\[3\]|6 [AB])$", "האמנת אלקות"),
    (r"^0?(?:6|7|8)\(3\)-\d$(?<=0\d\(3\)-\d)|^09[AB]\(3\)$|^10\(3,4\)", "זכירת ומחיית עמלק"),
    (r"^0[1235]\(\d\)-\d$", "ציצית"),
    (r"^\d\([\d,]+\)-\d$|^2\(Hemshech\)", "דין עבד עברי"),
    (r"Chelek Aleph|^1\d\(Hemshech\)|^1[123]\([\d,]+\)-\d$", "מילה"),
]
SV_RANGES = [(1, 1, 'יו"ט של ר"ה — תחלת ההמשך'), (19, 24, 'המשך החודש הזה (י"ט–כ"ד)'), (27, 27, "כי תבואו וגו' ושבתה"),
             (34, 34, "אז ישיר ישראל"), (35, 35, "כי מראש אמנה"), (51, 52, "כל השונה הלכות - אם בחקותי"),
             (53, 56, 'בשעה שהקדימו (תרס"ז)')]
# A tape whose own name states the maamar goes there; the album number only gives the range
SV_NAMED = [(r"bati legani", 'לפני "באתי לגני" (תשל"א)'), (r"yom ?-?tov", 'יו"ט של ר"ה'), (r"v[ei]shavsa|veshov", "כי תבואו וגו' ושבתה"),
            (r"adam ki yakriv", "אדם כי יקריב"), (r"adam [iky]+h?ie? b", "אדם כי יהיה בעור"), (r"va?yolech", "ויולך ה'"), (r"k[ie] imcha", "כי עמך מקור חיים"),
            (r"zot chukat|zos chuk", "זאת חוקת"), (r"az yashir", "אז ישיר ישראל"), (r"ki hamitz", "כי המצוה"),
            (r"kal hash?one", "כל השונה הלכות"), (r"hachodesh", "החודש הזה")]
PARSHA_EN = {
    "bereishis": ("בראשית", "ספר בראשית"), "noach": ("נח", "ספר בראשית"), "lech lecha": ("לך לך", "ספר בראשית"),
    "vayeira": ("וירא", "ספר בראשית"), "chayei sara": ("חיי שרה", "ספר בראשית"), "toldos": ("תולדות", "ספר בראשית"),
    "vayetze": ("ויצא", "ספר בראשית"), "vayishlach": ("וישלח", "ספר בראשית"), "vayeshev": ("וישב", "ספר בראשית"),
    "mikeitz": ("מקץ", "ספר בראשית"), "vayigash": ("ויגש", "ספר בראשית"), "vayechi": ("ויחי", "ספר בראשית"),
    "shmos": ("שמות", "ספר שמות"), "va'eira": ("וארא", "ספר שמות"), "bo": ("בא", "ספר שמות"),
    "beshalach": ("בשלח", "ספר שמות"), "yisro": ("יתרו", "ספר שמות"), "mishpatim": ("משפטים", "ספר שמות"),
    "terumah": ("תרומה", "ספר שמות"), "tetzaveh": ("תצוה", "ספר שמות"), "ki sisa": ("כי תשא", "ספר שמות"),
    "vayakhel": ("ויקהל", "ספר שמות"), "pikudei": ("פקודי", "ספר שמות"),
    "vayikra": ("ויקרא", "ספר ויקרא"), "tzav": ("צו", "ספר ויקרא"), "shemini": ("שמיני", "ספר ויקרא"),
    "tazria": ("תזריע", "ספר ויקרא"), "metzora": ("מצורע", "ספר ויקרא"), "acharei": ("אחרי מות", "ספר ויקרא"),
    "kedoshim": ("קדושים", "ספר ויקרא"), "emor": ("אמור", "ספר ויקרא"), "behar": ("בהר", "ספר ויקרא"),
    "bechukosai": ("בחוקותי", "ספר ויקרא"),
    "bamidbar": ("במדבר", "ספר במדבר"), "naso": ("נשא", "ספר במדבר"), "behaaloscha": ("בהעלותך", "ספר במדבר"),
    "shlach": ("שלח", "ספר במדבר"), "korach": ("קרח", "ספר במדבר"), "chukas": ("חוקת", "ספר במדבר"),
    "balak": ("בלק", "ספר במדבר"), "pinchas": ("פנחס", "ספר במדבר"), "mattos": ("מטות", "ספר במדבר"),
    "masei": ("מסעי", "ספר במדבר"),
    "devarim": ("דברים", "ספר דברים"), "vaeschanan": ("ואתחנן", "ספר דברים"), "ekev": ("עקב", "ספר דברים"),
    "re'eh": ("ראה", "ספר דברים"), "shoftim": ("שופטים", "ספר דברים"), "ki seitzei": ("כי תצא", "ספר דברים"),
    "ki savo": ("כי תבוא", "ספר דברים"), "nitzavim": ("נצבים", "ספר דברים"), "vayeilech": ("וילך", "ספר דברים"),
    "haazinu": ("האזינו", "ספר דברים"), "ve'zos ha'beracha": ("וזאת הברכה", "ספר דברים"),
}
PARSHA_BOOK = {h: b for h, b in PARSHA_EN.values()}
PARSHA_BOOK["וזאת ברכה"] = "ספר דברים"


def _rashab_hemshech_5665(x):
    """Maamar within the Shavuos 5665 hemshech, or '' when only the hemshech is known."""
    t = " ".join([x.get("t") or "", x.get("ma") or ""])
    for rx, ma in ((r"ויחד לבבנו", 'ויחד לבבנו (תרס"ה)'), (r"וכל העם|vechol", 'וכל העם (תרס"ה)'),
                   (r"תדמיוני|tidam", 'ואל מי תדמיוני (תרס"ה)'), (r"נשא את|\bnaso", 'נשא את ראש (תרס"ה)'),
                   (r"ועתה יגדל|yigdal", 'ועתה יגדל (תרס"ה)')):
        if re.search(rx, t, re.I):
            return ma
    return ""


SOUND_LABELS = {   # one tape number of the "Ligirsa" readings = one maamar; confirmed by matching recordings
    "033-": 'עשרה שיושבין ועוסקים בתורה (י"ג תמוז) (תשמ"ב)', "034-": 'עשרה שיושבין ועוסקים בתורה (ט"ו תמוז תשמ"ב)',
    "007-": 'ויהיו חיי שרה (כ' + "' מרחשון) (תשמ\"ה)", "025-": 'ונקדשתי בתוך בני ישראל - תשכ"ה',
}


LATIN_T = re.compile("[A-Za-z]")


def by_sound(items):
    """The same recording cannot be two different maamarim: a confirmed copy follows the primary's place."""
    log = collections.Counter()
    by_id = {x["id"]: x for x in items}
    keys = ("cat", "r", "b", "v", "sec", "ma")
    for x in items:
        for d in x.get("dups") or []:
            if x.get("cat") != "ספרים" or x["b"].startswith("תניא"):
                continue
            other_rebbe = d.get("b") == x["b"] == ANNUAL and d.get("r", x.get("r")) != x.get("r")
            same_maamar = d.get("v") and d["v"] != x.get("v") and d.get("ma") in (None, x.get("ma"))
            twin = by_id.get(d["id"])
            own = (twin or {}).get("ma") or ""
            if own and own in x.get("t", "") and own not in (x.get("ma") or ""):
                continue      # both titles name the copy's maamar: its own label is the better one
            if re.match("סימ(?:ן|נים) ", (twin or {}).get("v") or ""):
                continue      # filed by siman, which is more exact than the maamar
            if (d.get("sim") or 0) >= 85 or other_rebbe or same_maamar:
                if any(d.get(k) and d[k] != x.get(k) for k in keys):
                    log["copy filed with its matching recording"] += 1
                for k in keys:
                    d.pop(k, None)
                    if twin and x.get(k):
                        twin[k] = x[k]
    return log


NO_NAME = "מאמר שלא זוהה"
NO_YEAR = " (שנה לא ידועה)"


def mark_unknown(items):
    """Name known but year missing: take the year where the evidence proves it, otherwise say it is unknown."""
    log = collections.Counter()
    by_id = {x["id"]: x for x in items}
    books = (MELUKAT, MUGA, "הדרנים")
    place_keys = ("cat", "r", "b", "v", "vo", "sec", "ma", "mo", "y", "yn", "decs")
    stem = lambda x: " ".join((x.get("ma") or x.get("sec") or "").split()[:2])
    pool = [x for x in items if x.get("b") in books]
    changed = set()

    def adopt(x, m, why):
        old, new = x.get("ma") or x.get("sec") or "", m.get("ma") or m.get("sec") or ""
        for k in place_keys:
            if m.get(k):
                x[k] = list(m[k]) if isinstance(m[k], list) else m[k]
        for f in ("t", "pt"):
            if old and new and old != new and new not in (x.get(f) or "") and (x.get(f) or "").startswith(old):
                x[f] = new + x[f][len(old):]
        changed.add(x["id"])
        log[why] += 1

    for x in sorted(pool, key=lambda z: z["src"] == "r2_archive"):    # R2 last: its copies may get their year here first
        if x.get("yn"):
            continue
        main = by_id.get(x.get("dupOf") or "")
        if main and main.get("yn") and main.get("b") in books:
            adopt(x, main, "year taken from the matching recording")
            continue
        if not x.get("ma"):
            continue
        same = [m for m in pool if m.get("yn") and stem(m) == stem(x)]
        folder = {m["ma"]: m for m in same if m.get("ma") and m["v"] == x["v"]}
        copies = {m["ma"]: m for m in same if m.get("ma") and x.get("d") and m.get("d") == x["d"]}
        if re.search(r"Milukat-\d", x.get("gid") or "") and len(folder) == 1:
            adopt(x, *folder.values(), "year taken from the volume's only maamar of that name")
        elif x["src"] == "r2_archive" and len(copies) == 1:
            adopt(x, *copies.values(), "year taken from a copy of the same length and name")

    has_year = {(x["b"], x["v"], x.get(f)) for x in pool if x.get("yn") for f in ("ma", "sec")}
    for x in pool:
        if x.get("yn"):
            continue
        for f in ("t", "pt", "ma", "sec"):
            if (x.get(f) or "").startswith("ללא שם"):
                x[f] = NO_NAME + x[f][len("ללא שם"):]
                changed.add(x["id"])
        for f in ("ma", "sec"):
            n = x.get(f) or ""
            if n and n != NO_NAME and not n.endswith(NO_YEAR) and not re.search(r"ת[א-ת]*\"[א-ת]", n) and (x["b"], x["v"], n) not in has_year:
                x[f] = n + NO_YEAR
                changed.add(x["id"])
                log["marked: year unknown"] += f == "sec"

    for x in items:                                                  # "no name" was the source's folder, not information
        for f in ("ser", "sub"):
            if (x.get(f) or "").endswith("ללא שם"):
                x[f] = re.sub(r"\s*[—›]?\s*ללא שם$", "", x[f])
                log['"no name" removed from source label'] += f == "ser"
    for x in items:                                                  # what a recording remembers about its copies
        for d in x.get("dups") or []:
            if d["id"] in changed or x["id"] in changed:
                twin = by_id.get(d["id"]) or {}
                for k in ("cat", "r", "b", "v", "sec", "ma"):
                    if twin.get(k) and twin[k] != x.get(k):
                        d[k] = twin[k]
                    else:
                        d.pop(k, None)
    return log


def place(items):
    log = collections.Counter()
    identified = _load("identified_recordings.json", {})
    for x in items:
        cat, b, v, t = x.get("cat", ""), x.get("b", ""), x.get("v", ""), x.get("t", "")
        sub, gid = x.get("sub") or "", x.get("gid") or ""
        alb = x.get("alb") or ""
        blob = f"{t} {sub} {gid} {alb}"

        # Verified by audio fingerprint against a labelled recording (scripts/identified_recordings.json, optional)
        fixed = identified.get(x["id"])
        if fixed:
            move(x, log, "identified by audio match", **{k: q for k, q in fixed.items() if k != "via"})
            cat, b, v = x["cat"], x["b"], x["v"]
            if x.get("y"):
                set_year(x, year_num(x["y"][0]) or x.get("yn") or 0) if year_num(x["y"][0]) else None
            continue

        if b == MELUKAT:
            num = re.search(r"(?:^|[-— ])(0\d\d-)(?:\d-)?[AB]", t)
            lab = SOUND_LABELS.get(num.group(1)) if num and re.search("asarah|chai sarah|chayai|venikd", t, re.I) else None
            if lab:
                move(x, log, "identified by its matching recording", v=VOLS[5 if num.group(1) == "007-" else 4], sec=lab, ma=lab)
                continue
            if "Shuva Yisroel KUN" in t:   # which of the two maamarim is not stated: say what is known
                lab = "שובה ישראל (מתוך קונטרס תש\"נ)"
                move(x, log, "doubtful שובה ישראל", v=VOLS[4], sec=lab, ma=lab)
                continue
            if "Pada Bishalom 5741" in alb:
                t = x["t"] = "Pada Bishalom 5741 — 1 A"

        # A folder's own words outrank the shelf it was imported to.
        if re.search(r"mosc?kv?|moscow|מוסק|מאסק", blob, re.I) and re.search(r"v[ei]?y[ao]d|וידעת", blob, re.I) \
                and (re.search(r"moscow|moskv|מוסק|מאסק", t, re.I) or b in (ANNUAL,)):
            move(x, log, "וידעת מוסקבה → תרנ\"ז", cat="ספרים", r=RASHAB, b=ANNUAL, v='ספר המאמרים תרנ"ז',
                 vo=5657, sec='וידעת - מאסקאווא', ma='וידעת - מאסקאווא (תרנ"ז)')
            set_year(x, 5657)
            continue
        if cat == SUGYOS and re.match(r"(?:Likutei Amarim|tania)\s*\d", t, re.I) or (
                cat == SUGYOS and "ר' יואל כהן › אידיש" in sub):
            move(x, log, "tanya out of sugyos", cat="ספרים", r=ZAKEN, b="תניא — לקוטי אמרים", v="פרקים שונים")
            nums = re.match(r"(?:Likutei Amarim |0)(\d{1,2})(?!\d)", t)
            if nums and 1 <= int(nums.group(1)) <= 53 and re.match(r"Likutei Amarim \d+[a-f]?q?$", t):
                x["v"] = f"פרק {_heb_num(int(nums.group(1)))}"
                x["vo"] = int(nums.group(1))
            continue
        if re.search(r"5665|תרסה", t) and re.search(r"vechol", t, re.I) and b != ANNUAL:
            move(x, log, "5665 out of sugyos", cat="ספרים", r=RASHAB, b=ANNUAL, v=V_5665, vo=5665, sec="וכל העם", ma='וכל העם (תרס"ה)')
            set_year(x, 5665)
            continue

        # ----- Likutei Torah: אני לדודי is on parshas Re'eh
        if (b == "לקוטי תורה" or "likutey tora" in sub.lower() or "אני לדודי - לקוטי תורה" in blob or "אני לדודי לקות" in blob
                or re.search(r"likutei tora ani|liktorahani|ani ledodi - likutei", t, re.I)) \
                and re.search(r"אני לדודי|an[iy] ?l[ei]?d[ao]d|aniledod", blob, re.I):
            move(x, log, "אני לדודי → ספר דברים", cat="ספרים", r=ZAKEN, b="לקוטי תורה", v="ספר דברים", vo=5, sec="אני לדודי")
            x.pop("ma", None)
            continue
        if b == "לקוטי תורה" and v in ("ימים טובים — מועדים", "שיר השירים") and re.search(r"sos (?:osis|tasis)|שוש ת?א?שיש", blob, re.I):
            if re.search(r"sos osis|שוש אשיש", blob, re.I):
                move(x, log, "שוש אשיש → ספר דברים", v="ספר דברים", vo=5, sec="שוש אשיש")
            else:
                move(x, log, "שוש תשיש → ספר ויקרא", v="ספר ויקרא", vo=3, sec="שוש תשיש", ma="שוש תשיש")
            continue

        # ----- Melukat and the recordings of its maamarim filed elsewhere
        if b == MELUKAT:
            if re.search(r"beis rabeynu|בית רבינו", blob, re.I):
                move(x, log, "kuntres → ספר השיחות תשנ\"ב", b="ספר השיחות", v=V_5752, vo=5752,
                     sec="קונטרס בענין מקדש מעט זה בית רבינו שבבבל")
                x["y"], x["yn"] = ['תשנ"ב'], 5752
                x.pop("ma", None)
                continue
            if re.search(r"chelek\s*17", t, re.I):
                move(x, log, "likkutei sichos out of melukat", b="ליקוטי שיחות", v='חלק י"ז', vo=17, sec="שמיני")
                x.pop("ma", None)
                continue
            e = resolve_melukat(x)
            if e:
                set_melukat(x, e, log)
                continue
            if re.search("באתי לגני|bas+i l", " ".join(_labels(x)[:3]), re.I) and not e:
                _basi(x, log)
                continue
        elif cat == SUGYOS and x.get("src") == "r2_archive" and not re.match(r"דרך מצות", v):
            e = resolve_melukat(x, need_year=True) or (
                resolve_melukat(x) if re.search(r"ביום עשתי עשר|beyom ashtei", blob, re.I) else None)
            if e:
                set_melukat(x, e, log)
                continue
            if re.search(r"באתי לגני|bas+i l|bosi l", blob, re.I):
                _basi(x, log)
                continue

        # ----- Unedited maamarim: באתי לגני on its own, everything else together
        if b == MUGA:
            if re.search(r"באתי לגני|bas+i leg", f"{t} {x.get('sec')}", re.I):
                e = resolve_melukat(x, need_year=True)
                if e and x.get("src") != "heichal" and "15 Shevat" not in t:
                    set_melukat(x, e, log)
                else:
                    _basi(x, log)
            else:
                move(x, log, "unedited maamarim in one folder", v=V_MUGA, vo=2)
                if "בשעה שהקדימו" in t:
                    x["sec"] = x["ma"] = 'בשעה שהקדימו - תשי"ג'
                elif 'bacho' in t.lower():
                    x["sec"] = x["ma"] = 'בך בטחו - תשכ"ט'
            continue

        # ----- Kuntresim of 5752 belong to that year's Sefer HaSichos
        if b in ("קונטרסים", "הדרנים"):
            if re.search(r"בית רבינו|beis rab", blob, re.I):
                move(x, log, "kuntres → ספר השיחות תשנ\"ב", b="ספר השיחות", v=V_5752, vo=5752,
                     sec="קונטרס בענין מקדש מעט זה בית רבינו שבבבל")
                x["y"], x["yn"] = ['תשנ"ב'], 5752
                x.pop("ma", None)
                continue
            if re.search(r"תורה שב|תושבע|הלכות שאינן|tosh?bap|torah?s? she", blob, re.I):
                move(x, log, "kuntres → ספר השיחות תשנ\"ב", b="ספר השיחות", v=V_5752, vo=5752,
                     sec="קונטרס הלכות של תורה שבעל פה שאינן בטלין לעולם")
                x["y"], x["yn"] = ['תשנ"ב'], 5752
                x.pop("ma", None)
                continue
        if b == "הדרנים":
            yn = x.get("yn") or 0
            if re.search(r"ברכות ומועד|brochos moed", blob, re.I):
                move(x, log, "hadran year", v='הדרנים על הש"ס', sec="הדרן על מסכתות ברכות ומועד קטן", ma="הדרן על מסכתות ברכות ומועד קטן")
                set_year(x, 5752)
            elif re.search(r"יארצ|yortz|mishnayos", blob, re.I):
                move(x, log, "hadran year", v='הדרנים על הש"ס', sec="הדרן על סדר הלימוד ליארצייט", ma="הדרן על סדר הלימוד ליארצייט")
                set_year(x, 5750)
            else:
                if yn == 5646 or "5746" in blob:   # "5646" is a slip for 5746 inside folder 5746 [4]
                    yn = 5746
                if yn in (5735, 5746, 5751):
                    set_year(x, yn)
                    lab = f'הדרן על הרמב"ם {"תנש" + chr(34) + "א" if yn == 5751 else heb_year(yn)}'
                    move(x, log, "hadran year", v='הדרנים על הרמב"ם', sec=lab, ma=lab)
            continue

        if x["id"] == "yt_3pu_0mzhIPw" or (b == 'המשך תער"ב' and v == "כללי" and x.get("src") == "youtube"):
            move(x, log, 'תער"ב without a siman', v="שיעורים ללא ציון סימן", sec="שיעורים ללא ציון סימן", ma="שיעורים ללא ציון סימן")
            continue
        if b == 'המשך תער"ב' and v == "כללי" and x.get("src") == "r2_archive":
            if "Gadol Yihiye" in alb:           # 5722 read as 5672
                e = resolve_melukat({"t": "Gadol Yihiye 5722"})
                x["r"] = 'כ"ק אדמו"ר'
                set_year(x, 5722)
                set_melukat(x, e, log)
                continue
            for tag, vv in (("49-88", 'סימנים מ"ט–פ"ח'), ("384-399", 'סימנים שפ"ד–שצ"ט')):
                if tag in alb:
                    move(x, log, 'תער"ב by album siman range', v=vv, sec=vv, ma=vv)
                    n = re.search(r"(?:— |^תרע\"ב )0*(\d+)(?:\[0\])?$", t)
                    if n and not LATIN_T.search(t):
                        x["t"] = f"{vv} — חלק {n.group(1)}"
            continue

        if b == 'המשך תרס"ו':
            m = re.match(r"0(\d\d)[- ]", alb)
            n = int(m.group(1)) if m else 0
            named = next((q for p, q in SV_NAMED if re.search(p, t, re.I)), "") if x.get("src") == "r2_archive" else ""
            if n and not named and not re.match(r"019-024|001 \(", alb):    # an album of one maamar
                named = next((q for p, q in SV_NAMED if re.search(p, alb.split("|")[0], re.I)), "")
            if named:
                move(x, log, 'תרס"ו by maamar', v=named, sec=named, ma=named)
            elif n:
                vv = next((q for lo, hi, q in SV_RANGES if lo <= n <= hi), "")
                if "(Yom-tov)-49" in alb:
                    vv = "שיעורים על כל ההמשך"
                if vv:
                    ma = {'המשך החודש הזה (י"ט–כ"ד)': "המשך החודש הזה — כללי", "כל השונה הלכות - אם בחקותי": "כל השונה הלכות",
                          "שיעורים על כל ההמשך": "תחילת ההמשך — שיעורים ללא ציון מאמר"}.get(vv, vv)
                    move(x, log, 'תרס"ו by maamar', v=vv, sec=vv, ma=ma)
            elif re.search("veshov", blob, re.I) or v == "כי תבואו גו' ושבתה הארץ":
                move(x, log, 'תרס"ו by maamar', v="כי תבואו וגו' ושבתה", sec="כי תבואו וגו' ושבתה", ma="כי תבואו וגו' ושבתה")
            continue
        # ----- Annual maamarim: the year decides whose maamarim they are
        if b == ANNUAL:
            _annual(x, log, blob)
            continue

        # ----- Chazaros
        if cat == CHAZ and re.fullmatch(r"57\d\d", v or ""):
            move(x, log, "chazaros year in Hebrew", v=heb_year(int(v)), vo=int(v))
            if not x.get("yn"):
                set_year(x, int(v if v.isdigit() else x["vo"]))
            continue
        if cat == FARB and re.search(r"חזרה מה?התוועדות", t):
            y = year_num(t) or x.get("syn") or 0
            if y:
                move(x, log, "chazara out of farbrengens", cat=CHAZ, b=CHAZ, v=heb_year(y), vo=y)
                continue

        # ----- Farbrengens
        # The source's own folder path says "farbrengens"; the importer kept only the month and the event.
        path = [p.strip() for p in re.sub("[״”]", '"', sub).replace("׳", "'").split("›")]
        if cat == "ענינא דיומא" and "התוועדויות" in path[1:] and len(path) > 2:
            m = path[path.index("התוועדויות") - 1]
            m = m if m in MONTHS else month_of(t, x.get("p")) or b
            leaf = path[-1].replace("ה'תש", "תש")
            move(x, log, "farbrengens out of inyana dyoma", cat=FARB, b=FARB, v=m, vo=MONTHS.index(m) + 1 if m in MONTHS else 0,
                 sec=leaf if leaf != "התוועדויות" else (x.get("sec") or t))
            continue
        if cat == "ענינא דיומא" and (v == "התוועדויות" or re.search(r"התוו?עדות ר|farbreng", t, re.I)):
            m = month_of(t, x.get("p"), x.get("sec")) or b
            move(x, log, "farbrengens out of inyana dyoma", cat=FARB, b=FARB, v=m, vo=MONTHS.index(m) + 1 if m in MONTHS else 0)
            continue
        if cat == SUGYOS and re.search(r"פאנל חוזרים|נאומי ר' יואל", v):
            m = month_of(t)
            move(x, log, "speeches → farbrengens", cat=FARB, b=FARB,
                 v="נאומי ר' יואל" if "נאומי" in v else "פאנל חוזרים", vo=60)
            continue
        if cat == FARB and (v in ("התוועדויות", "מועדי השנה") or re.fullmatch(r"תש[א-ת]?\"[א-ת]", v or "")):
            m = month_of(t, x.get("sec"), sub, x.get("p"))
            if m:
                move(x, log, "farbrengens by month", v=m, vo=MONTHS.index(m) + 1)
            elif re.fullmatch(r"תש[א-ת]?\"[א-ת]", v or "") or v == "התוועדויות":
                move(x, log, "farbrengens without a date", v="מועדי השנה")
            continue

        # ----- Derech Mitzvosecha
        if v == "דרך מצותיך (לא ממופה)":
            mz = next((m for rx, m in DM_MITZVOS if re.search(rx, blob, re.I)), "") or next(
                (m for rx, m in DM_TAPES if re.search(rx, t.strip())), "")
            move(x, log, "derech mitzvosecha " + ("by mitzvah" if mz else "without a named mitzvah"),
                 cat="ספרים", r=ZZ, b="דרך מצותיך", v=mz or "שיעורים ללא ציון מצוה", vo=x.get("vo") if mz else 900,
                 sec=mz or "שיעורים ללא ציון מצוה")
            continue
        if cat == SUGYOS and v == "מחיית עמלק":
            move(x, log, "derech mitzvosecha by mitzvah", cat="ספרים", r=ZZ, b="דרך מצותיך", v="זכירת ומחיית עמלק", sec="זכירת ומחיית עמלק")
            continue
        if cat == SUGYOS and x.get("src") == "r2_archive":
            hit = next(((c, bb, vv) for rx, c, bb, vv in TOPIC_RULES if re.search(rx, f"{t} {alb} {v}", re.I)), None)
            if hit:
                move(x, log, "talk under its own subject", cat=hit[0], b=hit[1], v=hit[2])
                if hit[1] == "רשימות":
                    x["r"] = REBBE
                continue
        if cat == SUGYOS and v in TOPIC_MERGE:
            move(x, log, "same topic, two spellings", v=TOPIC_MERGE[v])
            continue

        # ----- Parshios
        if cat == "פרשיות השבוע":
            m = re.search(r"Parsha - \w+-([A-Za-z' ]+?) \((\d)\)", v) or re.search(r"Parsha - \w+-([A-Za-z' ]+?) \((\d)\)", gid)
            if m and m.group(1).lower() in PARSHA_EN:
                h, bk = PARSHA_EN[m.group(1).lower()]
                move(x, log, "English parsha folder merged", b=bk, v=h, p=h, sec=h, t=f"{h} ({m.group(2)})")
            if x["v"] == "וזאת ברכה":
                x["v"] = "וזאת הברכה"
            bk = PARSHA_BOOK.get(x["v"])
            if bk and x["b"] != bk:
                move(x, log, "parsha in the wrong chumash", b=bk)
            continue
        if cat == "ניגונים":
            x["l"] = []

        # ----- Inyana dyoma folders named after the uploader instead of the subject
        if cat == "ענינא דיומא" and v == "רעיונות" and len(path) > 2 and path[-1] not in ("רעיונות", b):
            move(x, log, "named by its event", v=path[-1])
        elif cat == "ענינא דיומא" and v == "רעיונות" and x.get("p"):
            move(x, log, "named by its event", v=x["p"])
        if cat == "ענינא דיומא" and re.search(r"ענינא דיומא$", v) and "יואל" in v:
            move(x, log, "folder named after the speaker", v=x.get("p") or "רעיונות")
        if cat == "ענינא דיומא" and "פסח שני" in blob and x["b"] == "אייר":
            move(x, log, "פסח שני is not פסח", v="פסח שני", p="")
        if cat == "ענינא דיומא" and "ויעקב הלך לדרכו" in t:
            move(x, log, "a phrase read as a parsha name", v="חודש חשון", p="")
        if cat == "ענינא דיומא" and x["b"] == "כסלו" and x["v"] == "ל\"ג בעומר":
            move(x, log, "wrong month", b="אייר")
        if cat == "ענינא דיומא" and x["b"] == "מועדי השנה" and v == "הכנות לחגים":
            m = month_of(t)
            if re.search("yoim kipur|yom kip", t, re.I):
                move(x, log, "holiday preparation by month", b="תשרי", v="יום כיפור", p="יום כיפור")
            elif m:
                move(x, log, "holiday preparation by month", b=m, v=x.get("p") or m)
    for x in items:
        x.pop("alb", None)
        if x.get("cat") == FARB and x.get("v") == "מועדי השנה":      # talks with no date: not a holiday folder
            m = month_of(x.get("t"))
            x["v"], x["vo"] = (m, MONTHS.index(m) + 1) if m else ("הרצאות והתוועדויות ללא תאריך", 50)
        if x.get("cat") == "ענינא דיומא":
            x["v"] = {"רעיונות": "חודש אלול" if x["b"] == "אלול" else x["v"], "ט-י כסלו": "ט'-י' כסלו"}.get(x["v"], x["v"])
        if x.get("b") == ANNUAL and 5600 < (x.get("vo") or 0) < 57990:      # one scale, so the years come out in order
            vo = x["vo"] if x["vo"] > 9999 else x["vo"] * 10
            x["vo"] = vo // 10 * 10 + (5 if x["v"].startswith("המשך") else 0)
        for f in ("b", "v"):                                         # where a file came from is not a folder name
            if x.get("cat") == "ניגונים" and x.get(f, "").endswith(" (Google Drive)"):
                x[f] = x[f][:-15]
        if x.get("b") == MUGA and "בלתי מוגה" in (x.get("sec") or "") + (x.get("ma") or ""):
            x["sec"] = x["ma"] = "מאמר שלא זוהה"
        if x.get("b") == 'המשך תרס"ו':                               # two spellings of one maamar
            for f in ("v", "sec", "ma"):
                x[f] = (x.get(f) or "").replace("כי תבאו", "כי תבואו")
            if x.get("mas"):
                x["mas"] = [m.replace("כי תבאו", "כי תבואו") for m in x["mas"]]
        if x.get("cat") == FARB and x.get("sec"):                      # one event, one spelling
            q = re.sub(r"(תש[א-ת]?)['׳](?=[א-ת](?![א-ת]))", r'\1"', x["sec"])
            q = re.sub(r"\s*[-–]\s*(?=תש[א-ת]*\"[א-ת])", " ", q)
            x["sec"] = re.sub(r"(?<![א-ת\"])(?:ח\"?י|י\"ח) אלול", 'ח"י אלול', q)
        if x.get("cat") == FARB and "ועד התלמידים" in x["v"]:
            x["v"], x["vo"] = "תשרי", 1
        if x.get("cat") == SUGYOS and x["v"].startswith("פרקי אבות "):
            x["v"] = "פרקי אבות"
        if x.get("cat") == "ענינא דיומא" and x.get("b") == "מועדי השנה":
            m = month_of(x.get("v"), x.get("t"))
            if m:
                x["b"] = m
            elif x.get("v") == "קדושים":
                x["b"], x["v"], x["p"] = "אייר", "ראש חודש אייר", ""
    return log


def _heb_num(n):
    s = {15: "טו", 16: "טז"}.get(n) or _TENS[n // 10] + _ONES[n % 10]
    return s if len(s) == 1 else f'{s[:-1]}"{s[-1]}'


def _basi(x, log):
    y = next((n for n in map(year_num, _labels(x)) if 5710 <= n <= 5752), 0) or (x.get("yn") or 0)
    lab = f"באתי לגני - {heb_year(y)}" if y else "באתי לגני"
    if y == 5738:
        lab += ' (ט"ו בשבט)'
    move(x, log, "unedited באתי לגני together", cat="ספרים", r=REBBE, b=MUGA, v=V_BASI, vo=1, sec=lab, ma=lab)
    if y:
        set_year(x, y)
        x["mo"] = y * 100 + 40


def _annual(x, log, blob):
    v, t, alb = x.get("v") or "", x.get("t") or "", x.get("alb") or ""
    if "Matza zu" in alb:
        move(x, log, 'מצה זו → תער"ב', r=RASHAB, b='המשך תער"ב', v="מצה זו", sec="מצה זו", ma="מצה זו")
        return
    if alb.startswith("Samach Vav") or re.search("veshov", blob, re.I):
        move(x, log, 'ושבתה → תרס"ו', r=RASHAB, b='המשך תרס"ו', v="כי תבואו וגו' ושבתה", sec="כי תבואו וגו' ושבתה",
             ma="כי תבואו וגו' ושבתה")
        return
    if "Mamarim Rebe Rashab-Idish" in alb:   # the other tapes of this set are באתי לגני תשי"א, by sound
        e = next(e for e in TOC if e[2].startswith('באתי לגני (תשי"א'))
        set_melukat(x, e, log)
        return
    if re.search(r"תשרי (?:תש)?ס\"ה", v):   # the winter of 5765 (תשס"ה), not the maamarim of 5665
        y = [heb_year(5765)]
        if t == "rosh":
            move(x, log, 'תשס"ה is not תרס"ה', r=REBBE, b="ליקוטי שיחות", v="שיחות לפי פרשה / מועד", sec="ראש השנה", p="ראש השנה", ma="")
        else:
            move(x, log, 'תשס"ה is not תרס"ה', cat=FARB, r="", b=FARB, v="תשרי", vo=1, sec="ו' תשרי תשס\"ה", ma="")
        x.update(y=[], yn=0, decs=[], sy=y[0], syn=5765, sdec='תש"ס')
        return
    m = re.match(r"(56[4-9]\d|57[01]\d)\b", alb)
    if m and heb_year(int(m.group(1))) not in v and "Shavuos" not in alb:
        n = int(m.group(1))
        move(x, log, "year from the file's own tag", v=f"ספר המאמרים {heb_year(n)}", vo=n)
        set_year(x, n)
        v = x["v"]
        x["ma"] = x["sec"] = v
    if "(5708)" in alb:
        n = 5708
        set_year(x, n)
        sec = {"Ki Mi": "כי מנסה", "Tishr": 'תשרי תש"ח', "Tzena": "צאינה וראינה", "Vayac": "ויחלום", "Vyach": "ויחלום"}.get(alb[:5], "")
        lab = sec if "תש" in sec else f'{sec} (תש"ח)'
        move(x, log, "year from the file's own tag", r=RAYATZ, v='ספר המאמרים תש"ח', vo=n, sec=sec, ma=lab)
        return
    # "עת"ר" is 5670; "העת"ר" is 5675 — neither is 5672 (תרע"ב).
    if re.search(r"אחת שאלתי", blob) and re.search(r"(?<!ה)עת\"ר", f"{blob} {v}"):
        move(x, log, 'אחת שאלתי עת"ר', r=RASHAB, v='ספר המאמרים עת"ר', vo=5670, sec="אחת שאלתי", ma='אחת שאלתי (עת"ר)')
        set_year(x, 5670)
        return
    if re.search(r"5665 \[00\d\] Shavuos|שבועות.*תרס", f"{gidless(x)} {t}") or re.match(r"5665|מאמרים תרסה|00[23] ו", t) or v == "מאמרים תרסה" \
            or (v == 'ספר המאמרים תרס"ה' and (x.get("p") == "שבועות" or _rashab_hemshech_5665(x))):
        if "Rosh Hashana" not in t and "ויחד לבבנו" not in t:
            ma = _rashab_hemshech_5665(x)
            move(x, log, 'המשך חג השבועות תרס"ה', r=RASHAB, v=V_5665, vo=5665, sec=re.sub(r" \(.*", "", ma) or "ההמשך — כללי",
                 ma=ma or 'המשך חג השבועות תרס"ה — כללי')
            set_year(x, 5665)
            return
    if v == 'ספר המאמרים תרנ"ט':
        ma = next((m for m in ('יו"ט של ר"ה', "יחיינו מיומים", "לולב וערבה") if m in f"{t} {x.get('ma')}"), "")
        move(x, log, 'המשך תרנ"ט', r=RASHAB, v=V_5659, vo=5659, sec=ma or "ההמשך — כללי",
             ma=f'{ma} (תרנ"ט)' if ma else 'המשך תרנ"ט — כללי')
        set_year(x, 5659)
        return
    if v == 'ספר המאמרים תרנ"ז':
        move(x, log, 'תרנ"ז', r=RASHAB, sec="וידעת - מאסקאווא", ma='וידעת - מאסקאווא (תרנ"ז)')
        set_year(x, 5657)
        return
    if v.startswith("ישראל אורייתא"):
        move(x, log, "topic out of annual maamarim", cat=SUGYOS, r="", b=SUGYOS_B, v="אורייתא", sec="ישראל אורייתא וקודשא בריך הוא")
        x.pop("ma", None)
        return
    m = re.match(r"^מאמרים (תר\S{2,3})(?:\s|$)", v)
    n = year_num(m.group(1)) if m else year_num(v)
    if m and n:
        lab = f"ספר המאמרים {heb_year(n)}"
        move(x, log, "year folders of the same year merged", v=lab, vo=n, sec=lab, ma=lab.replace("ספר המאמרים ", "מאמרי "))
        set_year(x, n)
    if v in ("מאמרים", "מאמרי הריי\"צ"):
        x["v"], x["vo"] = "מאמרים ללא ציון שנה", 5999
        x["sec"] = x["ma"] = "מאמרים ללא ציון שנה"
    if n == 5643 and re.search(r"Pg-11[0-5]", t):   # Sefer HaMaamarim 5643, pages 108-115
        x["ma"] = x["sec"] = "להבין ענין מצות אכילת מצה"
    if n:  # תרמ"ג–עטר"ת: Rebbe Rashab. תר"פ–תש"י: Rebbe Rayatz.
        who = RASHAB if n <= 5680 and n != 5680 else RAYATZ
        if x.get("r") != who:
            move(x, log, "year belongs to the other Rebbe", r=who)


def gidless(x):
    return f"{x.get('sec') or ''} {x.get('sub') or ''} {x.get('ma') or ''}"
