import os
import sys
import re
import json
import hashlib
import html
import shutil
import urllib.parse
from collections import Counter, OrderedDict, defaultdict

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = r"C:\Users\avremi-c\.gemini\antigravity\scratch\reb_yoel_archive"
sys.path.insert(0, os.path.join(BASE_DIR, "scripts"))
import curate
import hebrew_names
CACHE_DIR = os.path.join(BASE_DIR, "raw_cache")
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)

# ==============================================================================
# Hebrew Year Parsing (5550 - 5787) & Gematria
# ==============================================================================
UNITS = {"א": 1, "ב": 2, "ג": 3, "ד": 4, "ה": 5, "ו": 6, "ז": 7, "ח": 8, "ט": 9}
TENS = {"י": 10, "כ": 20, "ך": 20, "ל": 30, "מ": 40, "ם": 40, "נ": 50, "ן": 50, "ס": 60, "ע": 70, "פ": 80, "ף": 80, "צ": 90, "ץ": 90}
HUNDREDS = {"ק": 100, "ר": 200, "ש": 300, "ת": 400}

def gematria(letters):
    total = 0
    for ch in letters:
        if ch in HUNDREDS:
            total += HUNDREDS[ch]
        elif ch in TENS:
            total += TENS[ch]
        elif ch in UNITS:
            total += UNITS[ch]
        else:
            return None
    return total

def num_to_heb_letters(rem):
    out = []
    while rem >= 400:
        out.append("ת")
        rem -= 400
    for v, ch in [(300, "ש"), (200, "ר"), (100, "ק")]:
        if rem >= v:
            out.append(ch)
            rem -= v
    if rem == 15:
        out.extend(["ט", "ו"])
        rem = 0
    elif rem == 16:
        out.extend(["ט", "ז"])
        rem = 0
    else:
        for v, ch in [(90, "צ"), (80, "פ"), (70, "ע"), (60, "ס"), (50, "נ"), (40, "מ"), (30, "ל"), (20, "כ"), (10, "י")]:
            if rem >= v:
                out.append(ch)
                rem -= v
        for v, ch in [(9, "ט"), (8, "ח"), (7, "ז"), (6, "ו"), (5, "ה"), (4, "ד"), (3, "ג"), (2, "ב"), (1, "א")]:
            if rem >= v:
                out.append(ch)
                rem -= v
    if not out:
        return ""
    if len(out) == 1:
        return out[0] + "'"
    return "".join(out[:-1]) + '"' + out[-1]

def num_to_hebrew_year(n):
    if n < 5500 or n > 5800:
        return str(n)
    return num_to_heb_letters(n - 5000)

def canon_heb_num(raw):
    clean = re.sub(r'["\'״׳”’\s]', "", raw or "")
    val = gematria(clean)
    if val and 1 <= val <= 100:
        return num_to_heb_letters(val).rstrip("'")
    return raw.strip()

HEB_YEAR_MAP = {}
for y in range(5550, 5788):
    hy = num_to_hebrew_year(y)
    plain = hy.replace('"', "").replace("'", "")
    HEB_YEAR_MAP[plain] = (y, hy)
HEB_YEAR_MAP.update({
    "תנשא": (5751, 'תשנ"א'),
    "תשדמ": (5744, 'תשמ"ד'),
    "עטרת": (5679, 'תרע"ט'),
    "תערב": (5672, 'תרע"ב'),
    "תערג": (5673, 'תרע"ג'),
    "תערד": (5674, 'תרע"ד'),
    "תערה": (5675, 'תרע"ה'),
    "תערו": (5676, 'תרע"ו'),
    "תערז": (5677, 'תרע"ז'),
    "תעח": (5678, 'תרע"ח'),
    "תרסו": (5666, 'תרס"ו'),
    "תש": (5700, 'ת"ש'),
})

YEAR_TOKEN_RE = re.compile(
    r'(?<![א-ת])(?:ה[\'"׳]?)?(תק[א-ת"\'״׳]{1,3}|תר[א-ת"\'״׳]{1,3}|תש[א-ת"\'״׳]{0,3}|תנש["\'״׳]?א|עטר["\'״׳]?ת|עת["\'״׳]?ר|תער["\'״׳]?[בגדהוז]|ת"ש|ת׳׳ש|ת\'\'ש)(?![א-ת])'
)
NUM_YEAR_RE = re.compile(r'\b(57\d{2}|56\d{2})\b')

def year_to_decade(yn):
    if not yn:
        return None
    if yn < 5660: return 'תק"ס–תרנ"ט'
    if yn < 5680: return 'תר"ס–תרע"ט'
    if yn < 5711: return 'תר"פ–תש"י'
    if yn < 5731: return 'תשי"א–תש"ל'
    if yn < 5740: return 'תשל"א–תשל"ט'
    if yn < 5750: return 'תש"מ–תשמ"ט'
    if yn < 5760: return 'תש"נ–תשנ"ט'
    if yn < 5770: return 'תש"ס–תשס"ט'
    return 'תש"ע–תשפ"א'

YEAR_QUOTE_TRANS = str.maketrans({"״": '"', "”": '"', "׳": "'", "’": "'"})
KI_PREFIX_RE = re.compile(r'כי\s+$')
AYEN_BEIS_YEAR_RE = re.compile(r'(?:המשך|תער"ב|מאמרי)\s+ע"ב|ע"ב\s*[-–]')  # עת"ר is 5670 and העת"ר is 5675, see below
SAMECH_VOV_YEAR_RE = re.compile(r'(?:המשך|מאמרי)\s+ס"ו|ס"ו\s*[-–]|ס"ו\s+שיעור')

def extract_years(*texts):
    found = OrderedDict()
    blob = " ".join(t for t in texts if t)
    norm_blob = blob.replace("''", '"').translate(YEAR_QUOTE_TRANS)
    for m in YEAR_TOKEN_RE.finditer(norm_blob):
        raw_tok = m.group(1)
        clean = raw_tok.replace('"', "").replace("'", "")
        if clean == "תשא" and '"' not in raw_tok and "'" not in raw_tok and KI_PREFIX_RE.search(norm_blob, 0, m.start()):
            continue
        if clean == "תקפו" and '"' not in raw_tok and "'" not in raw_tok:
            continue
        if clean in HEB_YEAR_MAP:
            yn, hy = HEB_YEAR_MAP[clean]
            found[hy] = yn
    for m in NUM_YEAR_RE.finditer(norm_blob):
        yn = int(m.group(1))
        if 5600 <= yn <= 5787:
            found[num_to_hebrew_year(yn)] = yn
    if AYEN_BEIS_YEAR_RE.search(norm_blob):
        found['תרע"ב'] = 5672
    if re.search(r'(?<![א-ת])עת"ר(?![א-ת])', norm_blob):
        found['עת"ר'] = 5670
    if re.search(r'(?<![א-ת])העת"ר(?![א-ת])', norm_blob):
        found['תרע"ה'] = 5675
    if SAMECH_VOV_YEAR_RE.search(norm_blob):
        found['תרס"ו'] = 5666
    years_list = list(found.keys())
    decs = list(OrderedDict.fromkeys(year_to_decade(yn) for yn in found.values() if year_to_decade(yn)))
    primary_yn = max(found.values()) if found else 0
    return years_list, primary_yn, decs

# ==============================================================================
# Parsha -> Chumash & Holidays -> Month
# ==============================================================================
PARSHIYOS = [
    ("בראשית", "ספר בראשית", ["בראשית", "bereishis", "bereshit", "berieshis"]),
    ("נח", "ספר בראשית", ["פרשת נח", "נוח", "noach", "parshas noach"]),
    ("לך לך", "ספר בראשית", ["לך לך", "lech lecha", "lechlecha", "lech l"]),
    ("וירא", "ספר בראשית", ["וירא", "vayeira", "vayera"]),
    ("חיי שרה", "ספר בראשית", ["חיי שרה", "chayei sara", "chayeisara"]),
    ("תולדות", "ספר בראשית", ["תולדות", "toldos", "toldot", "toldas"]),
    ("ויצא", "ספר בראשית", ["ויצא", "vayeitzei", "vayetzei", "vayetz"]),
    ("וישלח", "ספר בראשית", ["וישלח", "vayishlach"]),
    ("וישב", "ספר בראשית", ["וישב", "vayeshev", "vayeishev"]),
    ("מקץ", "ספר בראשית", ["מקץ", "mikeitz", "miketz"]),
    ("ויגש", "ספר בראשית", ["ויגש", "vayigash", "vaygash"]),
    ("ויחי", "ספר בראשית", ["ויחי", "vayechi"]),
    ("שמות", "ספר שמות", ["ואלה שמות", "פרשת שמות", "shemos", "shmos", "shimos"]),
    ("וארא", "ספר שמות", ["וארא", "vaeira", "vaera", "va'era"]),
    ("בא", "ספר שמות", ["פרשת בא", "parshas bo", "bo --", "bo 57", "bo7", r"\bbo\b"]),
    ("בשלח", "ספר שמות", ["בשלח", "beshalach"]),
    ("יתרו", "ספר שמות", ["יתרו", "yisro", "yitro"]),
    ("משפטים", "ספר שמות", ["משפטים", "mishpatim", "mishpotim"]),
    ("תרומה", "ספר שמות", ["תרומה", "terumah", "teruma", "trumah", "trumoh"]),
    ("תצוה", "ספר שמות", ["תצוה", "תצווה", "tetzaveh", "tetsaveh"]),
    ("כי תשא", "ספר שמות", ["כי תשא", "ki sisa", "ki tisa", "kisisa", r"\btisa\b"]),
    ("ויקהל", "ספר שמות", ["ויקהל", "vayakhel"]),
    ("פקודי", "ספר שמות", ["פקודי", "pekudei", "pikudei"]),
    ("ויקרא", "ספר ויקרא", ["פרשת ויקרא", "vayikra"]),
    ("צו", "ספר ויקרא", ["פרשת צו", "parshas tzav", "tzav --", "tzav 57", r"\btzav\b"]),
    ("שמיני", "ספר ויקרא", ["שמיני", "shemini", "shmini"]),
    ("תזריע", "ספר ויקרא", ["תזריע", "tazria", "tazriah"]),
    ("מצורע", "ספר ויקרא", ["מצורע", "מצרע", "metzora"]),
    ("אחרי מות", "ספר ויקרא", ["אחרי מות", "פרשת אחרי", "acharei"]),
    ("קדושים", "ספר ויקרא", ["קדושים", "קדשים", "kedoshim"]),
    ("אמור", "ספר ויקרא", ["אמור", "emor"]),
    ("בהר", "ספר ויקרא", ["בהר", "behar"]),
    ("בחוקותי", "ספר ויקרא", ["בחוקותי", "בחקתי", "בחוקתי", "bechukosai", "bechukotai", "bichukosay"]),
    ("במדבר", "ספר במדבר", ["פרשת במדבר", "bamidbar"]),
    ("נשא", "ספר במדבר", ["פרשת נשא", "naso", "noso", r"\bnasso\b"]),
    ("בהעלותך", "ספר במדבר", ["בהעלותך", "בהעלתך", "behaalosecha", "beha'alosecha", "behalotcha"]),
    ("שלח", "ספר במדבר", ["שלח לך", "פרשת שלח", "shelach", "shlach"]),
    ("קרח", "ספר במדבר", ["קרח", "קורח", "korach"]),
    ("חוקת", "ספר במדבר", ["חוקת", "חקת", "chukas", "chukat"]),
    ("בלק", "ספר במדבר", ["בלק", "balak"]),
    ("פנחס", "ספר במדבר", ["פנחס", "פינחס", "pinchas"]),
    ("מטות", "ספר במדבר", ["מטות", "matos", "matot", "mattos"]),
    ("מסעי", "ספר במדבר", ["מסעי", "masei"]),
    ("דברים", "ספר דברים", ["פרשת דברים", "devarim", "devorim", "divarim"]),
    ("ואתחנן", "ספר דברים", ["ואתחנן", "vaeschanan", "va'eschanan", "vaetchanan", "voeschanon"]),
    ("עקב", "ספר דברים", ["עקב", "eikev", "ekev"]),
    ("ראה", "ספר דברים", ["פרשת ראה", "reeh", "reei", "re'eh"]),
    ("שופטים", "ספר דברים", ["שופטים", "shoftim"]),
    ("כי תצא", "ספר דברים", ["כי תצא", "ki seitzei", "ki seitze", "kiseitzei", "kiteitzei"]),
    ("כי תבוא", "ספר דברים", ["כי תבוא", "כי תבא", "ki savo", "kisavo", r"\btavo\b"]),
    ("נצבים", "ספר דברים", ["נצבים", "ניצבים", "nitzavim", "nitavim"]),
    ("וילך", "ספר דברים", ["וילך", "vayeilech", "vaylach"]),
    ("האזינו", "ספר דברים", ["האזינו", "haazinu", "ha'azinu", "ha'ahzinu"]),
    ("וזאת הברכה", "ספר דברים", ["וזאת הברכה", "זאת הברכה", "vezos haberacha", "ve'zos ha'beracha", "vzos"]),
]
PARSHA_TO_CHUMASH = {p[0]: p[1] for p in PARSHIYOS}

HOLIDAYS = [
    ("ראש השנה", "תשרי", ["ראש השנה", 'ר"ה', "תקעו", "rosh hashana", "rosh hashonah", "rosh hasonah"]),
    ("יום כיפור", "תשרי", ["יום כיפור", 'יו"כ', 'יוה"כ', "yom kippur", "yom kipur"]),
    ("סוכות ושמיני עצרת", "תשרי", ["סוכות", "בסוכות", "לולב", "שמיני עצרת", "שמחת תורה", "sukkos", "sukkot", "sukkas", "sokkus", "simchas torah", "st57"]),
    ("חודש חשון", "חשון", ["mar cheshvan", "כ' מרחשון", "כ' חשון", "ר\"ח חשון"]),
    ('י"ט כסלו', "כסלו", ['י"ט כסלו', "יט כסלו", "פדה בשלום", "19 kislev", "19 kislav", "yud tes kislev", "podoh bsholom", "pada b"]),
    ("חנוכה", "כסלו", ["חנוכה", "נר חנוכה", "chanukah", "chanuka", "hanukkah", "chanika", "24 kislev"]),
    ('כ"ד טבת', "טבת", ['כ"ד טבת', "כד טבת", "24 teves"]),
    ('יו"ד שבט', "שבט", ["י' שבט", 'יו"ד שבט', "י שבט", "באתי לגני", "yud shvat", "10 shvat", "10 shevat", "basi lgani", "basi legan"]),
    ('ט"ו בשבט', "שבט", ['ט"ו בשבט', "טו בשבט", "15 shevat", "15 shvat"]),
    ('ז\' אדר', "אדר", ["7 adar", "ז' אדר", "ז אדר"]),
    ("פרשת החודש", "אדר", ["פרשת החודש"]),
    ("פורים", "אדר", ["פורים", "בלילה ההוא", "פרשת זכור", "פ' זכור", "purim", "balayla hahu", "balaylah"]),
    ("פסח", "ניסן", ["פסח", "מצה", "היא שעמדה", "כי ישאלך", "פסח שני", "שבת הגדול", "pesach", "passover", "shabbos hagodol", "shabbos hagadol", "achroin shel pesach", "acharon shel pesach"]),
    ('י"א ניסן', "ניסן", ['י"א ניסן', "יא ניסן", "11 nissan", "yud alef nissan", "yud alef nisan", "yud nissan", "yud nisan"]),
    ("ב' אייר", "אייר", ["ב' אייר", "ב אייר"]),
    ('ל"ג בעומר', "אייר", ['ל"ג בעומר', "לג בעומר", "רשב\"י", "rashbi", "lag baomer", "lag b_omer", "lag buomer", "lah buomer"]),
    ("ב' סיון", "סיון", ["ב' סיון", "ב סיון", "ב' סיוון", "ב סיוון"]),
    ('כ"ח סיון', "סיון", ['כ"ח סיון', "כח סיון", 'כ"ח סיוון', "כח סיוון", "chof ches sivan"]),
    ("שבועות", "סיון", ["שבועות", "מתן תורה", "בחודש השלישי", "shavuos", "shavuot", "bachodesh hashlishi"]),
    ('י"ב-י"ג תמוז', "תמוז", ['י"ב תמוז', "יב תמוז", 'י"ג תמוז', "יג תמוז", "12 tammuz", "12 de tamuz", "13 tammuz", "12th & 13th"]),
    ("ג' תמוז", "תמוז", ["ג' תמוז", "ג תמוז", "3 tammuz", "gimmel tammuz", "gimel tammuz", "guimel tamuz"]),
    ("בין המצרים ותשעה באב", "אב", ["בין המצרים", "ימי המצרים", "תשעה באב", "ט' באב", "17 tammuz", "tisha bav", "bein hametzarim", "menachem av"]),
    ('ט"ו באב', "אב", ['ט"ו באב', "טו באב", "15 av"]),
    ("כ' אב", "אב", ["כ' אב", "כ אב", "כ' מנחם אב", "chof av", "jof ov", "20 av"]),
    ('ח"י אלול', "אלול", ['ח"י אלול', "חי אלול", "18 elul", "chai elul"]),
    ("חודש אלול", "אלול", ["חודש אלול", "י\"א אלול", r"\belul\b"]),
    ("ו' תשרי", "תשרי", ["ו' תשרי", "ו תשרי"]),
    ("ו' אב (יארצייט ר' יואל)", "אב", ["ו' מנחם אב", "ו׳ מנחם אב", "יארצייט של ר' יואל", "סעודת שלושים"]),
]
HOLIDAY_TO_MONTH = {h[0]: h[1] for h in HOLIDAYS}
HEB_MONTHS = ["תשרי", "חשון", "כסלו", "טבת", "שבט", "אדר", "ניסן", "אייר", "סיון", "תמוז", "אב", "אלול"]

PARSHIYOS_COMPILED = [
    (name, tuple((re.compile(k), True) if k.startswith("\\b") else (k, False) for k in keys))
    for name, _, keys in PARSHIYOS
]
HOLIDAYS_FLAT = [
    (name, tuple((re.compile(k), True) if k.startswith("\\b") else (k, False) for k in keys))
    for name, _, keys in HOLIDAYS
]
SHMINI_ATZERES_RE = re.compile(r'שמיני\s+עצרת|ביום\s+השמיני|בשמ"ע|שמח"ת|שמחת\s+תורה|shmini\s+atzer|shemini\s+atzer|simchas\s+torah', re.I)

def detect_parsha_or_holiday(*texts):
    blob = " ".join(t for t in texts if t).lower().replace("''", '"').translate(YEAR_QUOTE_TRANS)
    if SHMINI_ATZERES_RE.search(blob):
        return "סוכות ושמיני עצרת"
    for name, keys in PARSHIYOS_COMPILED:
        for k, is_re in keys:
            if (k.search(blob) is not None) if is_re else (k in blob):
                return name
    for name, keys in HOLIDAYS_FLAT:
        for k, is_re in keys:
            if (k.search(blob) is not None) if is_re else (k in blob):
                return name
    return ""

# ==============================================================================
# Clean 6-Level Hierarchy Taxonomy
# ==============================================================================
HIDE_PDF_AND_TEXT_BOOKS = True

CAT_ORDER = [
    "ספרים",
    "פרשיות השבוע",
    "ענינא דיומא",
    "חזרות על התוועדויות הרבי",
    "התוועדויות חסידים וזיכרונות",
    "סוגיות בחסידות",
    "ניגונים",
    "ספרים וכתבים (PDF)",
]

CAT_INFO = {
    "ספרים": {
        "icon": "📚",
        "title": "ספרים (ספרי רבותינו נשיאינו)",
        "desc": "דפדוף לפי אדמו\"ר ← ספר ← חלק / פרק ← שיחה / מאמר ← סדרת שיעורים",
        "nextLabel": "אדמו\"ר",
    },
    "פרשיות השבוע": {
        "icon": "📖",
        "title": "פרשיות השבוע (חומש)",
        "desc": "שיעורים, וורטים, שיחות ומאמרים מסודרים לפי חומש ופרשת השבוע",
        "nextLabel": "חומש",
    },
    "ענינא דיומא": {
        "icon": "🗓️",
        "title": "מועדי השנה וענינא דיומא",
        "desc": "תשרי, י\"ט כסלו, חנוכה, יו\"ד שבט, פורים, פסח, שבועות ותמוז-אב לפי חודשים",
        "nextLabel": "חודש",
    },
    "חזרות על התוועדויות הרבי": {
        "icon": "🔄",
        "title": "חזרות על התוועדויות הרבי",
        "desc": "הקלטות חזרה אותנטיות מהתוועדויות הרבי לפי שנים",
        "nextLabel": "שנה",
    },
    "התוועדויות חסידים וזיכרונות": {
        "icon": "🍷",
        "title": "התוועדויות חסידים וזיכרונות",
        "desc": "התוועדויות ר' יואל, זיכרונות, כינוסים וסיפורי חסידים",
        "nextLabel": "אוסף",
    },
    "סוגיות בחסידות": {
        "icon": "💡",
        "title": "סוגיות ומושגים בחסידות",
        "desc": "שיעורי עומק ביסודות החסידות, י\"ג עיקרים, אחדות ה', גאולה ומשיח ובמשנת רבינו",
        "nextLabel": "מדור / סדרה",
    },
    "ניגונים": {
        "icon": "🎵",
        "title": "ניגוני חב\"ד מר' יואל",
        "desc": "ניגוני דביקות ושמחה שניגן ולימד ר' יואל כהן בהתוועדויות",
        "nextLabel": "קבוצת ניגונים",
    },
    "ספרים וכתבים (PDF)": {
        "icon": "📄",
        "title": "ספרים, כתבים וחוברות לימוד (PDF)",
        "desc": "ספר הערכים חב\"ד, שער היחוד והאמונה, מחשבת החסידות, דפי מקורות ורישומי חזרות",
        "nextLabel": "סדרה / סוג ספר",
    },
}

REBBE_ZAKEN = 'כ"ק אדמו"ר הזקן'
REBBE_ZZ = 'כ"ק אדמו"ר הצמח צדק'
REBBE_RASHAB = 'כ"ק אדמו"ר הרש"ב'
REBBE_RAYYATZ = 'כ"ק אדמו"ר מוהריי"צ'
REBBE_LUBAVITCH = 'כ"ק אדמו"ר'

REBBE_ORDER = [
    REBBE_ZAKEN,
    REBBE_ZZ,
    REBBE_RASHAB,
    REBBE_RAYYATZ,
    REBBE_LUBAVITCH,
]

REBBE_INFO = {
    REBBE_ZAKEN: {
        "title": REBBE_ZAKEN,
    },
    REBBE_ZZ: {
        "title": REBBE_ZZ,
    },
    REBBE_RASHAB: {
        "title": REBBE_RASHAB,
    },
    REBBE_RAYYATZ: {
        "title": REBBE_RAYYATZ,
    },
    REBBE_LUBAVITCH: {
        "title": REBBE_LUBAVITCH,
    },
}

BOOKS_BY_REBBE = {
    REBBE_ZAKEN: [
        'תניא — לקוטי אמרים',
        'תניא — שער היחוד והאמונה',
        'תניא — אגרת התשובה',
        'תניא — אגרת הקודש וקונטרס אחרון',
        'תורה אור',
        'לקוטי תורה',
    ],
    REBBE_ZZ: [
        'דרך מצותיך',
    ],
    REBBE_RASHAB: [
        'המשך תרס"ו',
        'המשך תער"ב',
        'ספרי המאמרים וקונטרסים',
    ],
    REBBE_RAYYATZ: [
        'ספרי המאמרים וקונטרסים',
    ],
    REBBE_LUBAVITCH: [
        'ליקוטי שיחות',
        'ספר המאמרים מלוקט',
        'מאמרים (בלתי מוגה ותורת מנחם)',
        'קונטרסים',
        'הדרנים',
        'ספר השיחות',
        'רשימות',
    ],
}

BOOK_INFO = {
    'תניא — לקוטי אמרים': ("פרק בתניא", "סדרה / שיעור", "ספר של בינונים — חלק ראשון של ספר התניא (שער עד פרק נ\"ג) באידיש ובעברית"),
    'תניא — שער היחוד והאמונה': ("פרק", "סדרה", "ביאורי אמונה, אחדות ה' וצמצום — לפי פרקים"),
    'תניא — אגרת התשובה': ("פרק", "סדרה", "מהות התשובה עילאה ותתאה — לפי פרקים"),
    'תניא — אגרת הקודש וקונטרס אחרון': ("סימן / פרק", "סדרה", "איגרות הקודש וביאורי קונטרס אחרון"),
    'תורה אור': ("חומש / שער", "פרשה ומאמר ד\"ה", "מאמרי בראשית, שמות, חנוכה ופורים"),
    'לקוטי תורה': ("חומש / שער", "פרשה ומאמר ד\"ה", "מאמרי ויקרא, במדבר, דברים, מועדים ושיר השירים"),
    'דרך מצותיך': ("מצוה", "סדרת שיעורים", "טעמי המצוות על דרך החסידות מאת כ\"ק אדמו\"ר הצמח צדק"),
    'המשך תרס"ו': ("מאמר / סעיף", "פרטי המאמר", 'המשך המאמרים המפורסם "יו"ט של ר"ה תרס"ו" (תרס"ו–תרס"ח)'),
    'המשך תער"ב': ("סימן / מאמר", "פרטי המאמר", 'המשך המאמרים "בשעה שהקדימו" (תרע"ב–תרע"ו)'),
    'ספרי המאמרים וקונטרסים': ("ספר המאמרים (שנה)", "מאמר ד\"ה", "ספרי המאמרים לפי שנים וקונטרסים"),
    'ליקוטי שיחות': ("חלק / כרך", "שיחה / פרשה", "שיעורי ר' יואל בליקוטי שיחות לפי חלקים ושיחות"),
    'ספר המאמרים מלוקט': ("חלק", "מאמר ד\"ה", "ספר המאמרים מלוקט לפי חלקים ומאמרים"),
    'מאמרים (בלתי מוגה ותורת מנחם)': ("מדור", "מאמר ד\"ה", "מאמרים בלתי מוגה, תשי\"ג ותורת מנחם"),
    'קונטרסים': ("קונטרס", "סעיף / חטיבה", "ענינה של תורת החסידות, בית רבינו שבבבל ועוד"),
    'הדרנים': ("סוג / שנה", "שיעור / קבוצה", "הדרנים על הרמב\"ם, הש\"ס ומשניות"),
    'ספר השיחות': ("כרך", "שיחה", "שיחות הרבי לפי הכרך המודפס"),
    'רשימות': ("ספר", "חוברת", "קונטרסי הרשימות של הרבי"),
}

# ==============================================================================
# Text & Part Order Helpers
# ==============================================================================
HEB_PARSHAS_ORD = {p[0]: i for i, p in enumerate(PARSHIYOS)}
HEB_MONTHS_ORD = {m: i for i, m in enumerate(HEB_MONTHS)}
CHUMASH_ORD = {"ספר בראשית": 1, "ספר שמות": 2, "ספר ויקרא": 3, "ספר במדבר": 4, "ספר דברים": 5, "ימים טובים — מועדים": 6, "חנוכה ופורים": 6, "שיר השירים": 7}

def normalize_ls_chelek(raw):
    c = canon_heb_num(raw)
    return f"חלק {c}" if c else raw

def extract_ls_chelek_from_text(text):
    """Extract normalized Likkutei Sichos chelek ('חלק ט', 'חלק י\"ט', etc.) from text, normalizing Unicode curly quotes."""
    if not text:
        return ""
    norm = text.replace("״", '"').replace("”", '"').replace("׳", "'").replace("’", "'")
    m = re.search(
        r'(?:לקו"ש|לקוטי\s+שיחות|ליקוטי\s+שיחות)\s*,?\s*(?:חלק|כרך|ח(?!\s+שיח))\s*["\']?\s*([א-ת]{1,2}(?:["\'][א-ת])?|[א-ת]|\d{1,2})["\']?(?=\s|,|;|$|[-–.])',
        norm,
    )
    if not m and any(k in norm for k in ['לקו"ש', "לקוטי שיחות", "ליקוטי שיחות"]):
        m = re.search(r'(?:^|\s)חלק\s+([א-ת]{1,2}(?:["\'][א-ת])?|[א-ת]|\d{1,2})["\']?(?=\s|,|;|$|[-–.])', norm)
    if not m:
        return ""
    val = m.group(1)
    if val.isdigit():
        return normalize_ls_chelek(num_to_heb_letters(int(val)))
    return normalize_ls_chelek(val)

def clean_tanya_perek(raw_seg):
    s = (raw_seg or "").strip()
    if any(k in s for k in ["שער", "הקדמה", "חינוך קטן", "דף השער"]):
        if "פרק א" in s:
            return "פרק א"
        if "חינוך קטן" in s:
            return "חינוך קטן"
        return "דף השער והקדמה"
    m = re.search(r'פרק(?:ים)?\s+([א-ת"\'״׳]{1,4})(?:\s*[-–]\s*([א-ת"\'״׳]{1,4}))?', s)
    if m:
        p1 = canon_heb_num(m.group(1))
        if m.group(2):
            p2 = canon_heb_num(m.group(2))
            return f"פרקים {p1}–{p2}"
        return f"פרק {p1}"
    return s

def extract_part_order(title, fn=""):
    """Extract numeric sort key so lessons inside a Series always sort 1, 2, 3..."""
    t = (title or "").strip()
    f = (fn or "").strip()
    # 0. Explicit JEM / Drive multi-part tape codes like '01-A', '001-B', '5666 01b', '(01)', '- 001-A'
    m = re.search(r'(?:_part_|#|Part\s*|חלק\s*|שיעור\s*)(\d+)\s*([ab])?', t, re.I)
    if not m:
        m = re.search(r'_part_(\d+)\s*([ab])?(?:_|\.|$)', f, re.I)
    if not m:
        m = re.search(r'\b0*(\d{1,3})\s*[-_]?\s*([ab])(?:\b|[\s\]\[_-])', t, re.I)
    if not m:
        m = re.match(r'^0*(\d{1,3})\s+(?:.+\s+)?([ab])$', t, re.I)
    if not m:
        m = re.match(r'^0*(\d+)(?:\s*[-–]|$|\s*\|)', t)
    if not m:
        m = re.match(r'^0*(\d+)-', f)
    if not m:
        m = re.search(r'\((\d+)\)\s*$', t)
    if not m:
        m = re.search(r'(?:^|\s)0*(\d{1,3})\s*([a-c])?(?:\.[a-z0-9]+)*$', t, re.I)
    if m:
        n = int(m.group(1))
        # Avoid interpreting 4-digit Hebrew years (e.g. 5666, 5744) as small lesson numbers unless followed by part
        if 5500 <= n <= 5800:
            after = re.search(r'\b5[67]\d{2}\s+0*(\d+)\s*([a-c])?', t, re.I)
            if after:
                n = int(after.group(1))
                side = {'a': 0, 'b': 1, 'c': 2}.get((after.group(2) or '').lower(), 0)
                return n * 10 + side
        else:
            side = 0
            if m.lastindex and m.lastindex >= 2 and m.group(2):
                side = {'a': 0, 'b': 1, 'c': 2}.get(m.group(2).lower(), 0)
            return n * 10 + side
    # 2. Check Hebrew letter parts (חלק א..י) — take the last part marker so book chelek (e.g. חלק ט) doesn't mask חלק א/ב
    m_heb_all = list(re.finditer(r'(?:חלק|שיעור)\s+([א-י])[\'׳]?(?=\s|$|,|-)', t))
    if m_heb_all and m_heb_all[-1].group(1) in UNITS:
        return UNITS[m_heb_all[-1].group(1)] * 10
    # 3. Check side A / B
    if re.search(r'(?:^|\s|_)a(?:\s|$|\.)', t, re.I):
        return 10
    if re.search(r'(?:^|\s|_)b(?:\s|$|\.)', t, re.I):
        return 11
    if "final" in t.lower():
        return 9999
    return 0

def strip_part_for_series_stem(title):
    s = (title or "").strip()
    s = re.sub(r'\s*[-–|]*\s*(?:חלק|שיעור|פרק)\s+[א-ת\d"\'׳״]+(?:\s+שנת\s+תש[א-ת"\'׳״]+)?\s*$', '', s)
    s = re.sub(r'\s*[-–|]*\s*(?:Part|Pt\.?)\s*\d+\s*$', '', s, flags=re.I)
    s = re.sub(r'\s*#\s*(?:\d+|Final)\b.*$', '', s, flags=re.I)
    s = re.sub(r'^\d+\s*\|\s*', '', s)
    return s.strip(" -–|")

def vc_series_stem(title):
    """Normalize video_chasidut titles to unite multi-part (חלק א..ו) series while keeping פרק numbers intact."""
    s = (title or "").strip()
    s = re.sub(r'^\s*מאמר\s+(?:מלוקט\s+)?ד["״\'׳]?ה\s+', '', s)
    s = re.sub(r'\s*[-–|,]*\s*(?:הרב\s+(?:יואל\s+)?כהן|שליט["״]?א|ז["״]?ל|שמיעה)\s*$', '', s)
    s = re.sub(r'\s*[-–|]*\s*חלק\s+[א-י\d"׳״]+(?:\s+(?:שנת\s+)?תש[א-ת"׳״]+|\s+לקראת\s+.*|\s+שמיעה|\s+הרב\s+(?:יואל\s+)?כהן)*\s*$', '', s)
    s = re.sub(r'\s+שנת\s+תש[א-ת"׳״]{2,5}\s*$', '', s)
    s = re.sub(r'\s*[-–|]*\s*חלק\s+[א-י\d"׳״]+(?:\s+הרב\s+(?:יואל\s+)?כהן|\s+שמיעה)*\s*$', '', s)
    s = re.sub(r'\s*[-–|]*\s*(?:Part|Pt\.?)\s*\d+\s*$', '', s, flags=re.I)
    s = re.sub(r'\s*#\s*(?:\d+|Final)\b.*$', '', s, flags=re.I)
    s = re.sub(r'^\d+\s*\|\s*', '', s)
    return re.sub(r'\s+', ' ', s.strip(" -–|,"))

# ==============================================================================
# Translators / Normalizers for Google Drive English Folders -> Hebrew
# ==============================================================================
MELUKAT_HEB = {
    "vatah-tetzaveh": "ואתה תצוה", "podoh-bsholom": "פדה בשלום", "hayisheves-bganim": "היושבת בגנים",
    "es-havaya-heamarta": "את ה' האמרת", "vhaya-eikev": "והי' עקב", "hachodesh-hazeh": "החודש הזה לכם",
    "basukos-teishvu": "בסוכות תשבו", "havaya-li-bozri": "ה' לי בעוזרי", "balayla-hahu": "בלילה ההוא",
    "lhavin-inyan-neros-chanukah": "להבין ענין נרות חנוכה", "tziyon-bamishpat-tipadeh": "ציון במשפט תפדה",
    "bhaaloscha-es-haneros": "בהעלותך את הנרות", "vatah-yigdal-na": "ועתה יגדל נא",
    "vchazakta-vhayisa-lish": "וחזקת והיית לאיש", "zeh-hayom-asah-hashem": "זה היום עשה ה'",
    "lhovin-inyan-tchiyas-hameisim": "להבין ענין תחיית המתים", "vnacha-alav": "ונחה עליו",
    "vatah-yisroel": "ועתה ישראל", "ani-ldodi": "אני לדודי", "lcha-amar-libi": "לך אמר לבי",
    "zeh-hayom-techilas-maasecha": "זה היום תחילת מעשיך", "kumi-ori": "קומי אורי",
    "yom-tov-shel-rosh-hashanah": "יום טוב של ראש השנה", "hasam-nafsheinu-bachaim": "השם נפשנו בחיים",
    "lhovin-inyan-pesach-sheni": "להבין ענין פסח שני", "basi-lgani": "באתי לגני", "matza-zu": "מצה זו",
    "vayigash-eilav-yehudah": "ויגש אליו יהודה", "hashomayim-kisi": "השמים כסאי",
    "shuva-yisroel": "שובה ישראל", "habayim-yashresh-yaakov": "הבאים ישרש",
    "ulakachtem-lachem": "ולקחתם לכם", "kol-yisroel": "כל ישראל",
    "vavraham-zakein": "ואברהם זקן", "vatah-brachamecha-harabim": "ועתה ברחמיך הרבים",
    "vyitein-lcha": "ויתן לך", "amar-rav-oishia": "אמר רב אושעיא", "rani-vsimchi": "רני ושמחי",
    "shir-hamaalos-ldovid": "שיר המעלות הנה מה טוב", "vhinei-perach-matei-aharon": "והנה פרח מטה אהרן",
    "yehi-hashem-elokeinu-imanu": "יהי ה' אלקינו עמנו",
}

GD_MAAMAR_TRANSLIT = [
    ("adon olam", "אדון עולם"),
    ("al kein karu", "על כן קראו לימים וכו'"),
    ("al shloshah", "על שלשה דברים"),
    ("ani ledodi", "אני לדודי"),
    ("b'sukkos", "בסוכות תשבו"),
    ("balaylah", "בלילה ההוא"),
    ("baruch sheasah", "ברוך שעשה נסים"),
    ("basi legan", "באתי לגני"),
    ("bayom hasheini", "ביום השני הקריב"),
    ("bereishis bara", "בראשית ברא"),
    ("besha’ah shalah", "בשעה שעלה משה"),
    ("bachodesh hashlishi", "בחודש השלישי"),
    ("bicha botchu", "בך בטחו"),
    ("eleh toldos", "אלה תולדות נח"),
    ("es havaya", "את ה' האמרת"),
    ("gal einai", "גל עיני"),
    ("gadol yihiye", "גדול יהי' כבוד הבית"),
    ("hachodesh hazeh", "החודש הזה לכם"),
    ("hasom nafsheinu", "השם נפשנו בחיים"),
    ("hashomayim kisei", "השמים כסאי"),
    ("havayah li", "הוי' לי בעוזרי"),
    ("hayosheves", "היושבת בגנים"),
    ("katz sam", "קץ שם לחושך"),
    ("ki ishalcha", "כי ישאלך בנך"),
    ("kidoshim tehyu", "קדושים תהיו"),
    ("kimei tzeischah", "כימי צאתך"),
    ("kol yisroel", "כל ישראל"),
    ("lecha dodi", "לכה דודי"),
    ("lehavin..chanukah", "להבין ענין נרות חנוכה"),
    ("lehavin..techiyas", "להבין ענין תחיית המתים"),
    ("lehavin..torah", "להבין ענין התורה"),
    ("margela", "מרגלא בפומי' דרבא"),
    ("matza zu", "מצה זו"),
    ("mayim rabbim", "מים רבים"),
    ("mizmar lisosda", "מזמור לתודה"),
    ("pada b", "פדה בשלום"),
    ("padah b", "פדה בשלום"),
    ("pasach eliyahu", "פתח אליהו"),
    ("shuva yisroel", "שובה ישראל"),
    ("shuvah yisroel", "שובה ישראל"),
    ("tanu... ner", "ת\"ר מצות נר חנוכה"),
    ("tefilah l", "תפלה למשה"),
    ("tiyon bimishpat", "ציון במשפט תפדה"),
    ("tzion bemishpat", "ציון במשפט תפדה"),
    ("tziyon bimishpot", "ציון במשפט תפדה"),
    ("ulkachtem", "ולקחתם לכם"),
    ("v'atah te'tzaveh", "ואתה תצוה"),
    ("v’atah te’tzaveh", "ואתה תצוה"),
    ("v'atah yigdal", "ועתה יגדל נא"),
    ("v’atah yigdal", "ועתה יגדל נא"),
    ("v'chazaktah", "וחזקת והיית לאיש"),
    ("v’chazaktah", "וחזקת והיית לאיש"),
    ("v'isha achas", "ואשה אחת"),
    ("vaeirah el avraham", "וארא אל אברהם"),
    ("vaera 5735", "וארא אל אברהם"),
    ("vaera", "וארא אל אברהם"),
    ("vayedaber elokim", "וידבר אלקים"),
    ("vayoimer...avrohom", "ויאמר ה' אל אברם"),
    ("vayatzay yakov", "ויצא יעקב"),
    ("ve'dovid avdi", "ודוד עבדי"),
    ("v’david avdi", "ודוד עבדי"),
    ("veavdi david", "ודוד עבדי"),
    ("ve'eleh hamishpotim", "ואלה המשפטים"),
    ("v’eileh hamishpatim", "ואלה המשפטים"),
    ("vehaya eikev", "והי' עקב"),
    ("vehinei parach", "והנה פרח מטה אהרן"),
    ("venachah alav", "ונחה עליו"),
    ("vi'atah birachemchah", "ועתה ברחמיך הרבים"),
    ("v’atah berachamechah", "ועתה ברחמיך הרבים"),
    ("yehi..elkeinu", "יהי ה' אלקינו עמנו"),
    ("yehi havaye", "יהי ה' אלקינו עמנו"),
    ("yivchar lanu", "יבחר לנו"),
    ("yom tov shel rosh hashana", "יום טוב של ראש השנה"),
    ("zeh hayom", "זה היום עשה ה'"),
    ("zos chukas", "זאת חוקת התורה"),
    ("b’yom ashtei asar", "ביום עשתי עשר יום"),
    ("atah horeisa", "אתה הראית לדעת"),
    ("atah echad", "אתה אחד"),
    ("beha’alaschah", "בהעלותך את הנרות"),
    ("beha’alosechah", "בהעלותך את הנרות"),
    ("behaalosecha", "בהעלותך את הנרות"),
    ("eileh pikudei", "אלה פקודי"),
    ("eileh toldos", "אלה תולדות נח"),
    ("gal einay", "גל עיני"),
    ("habaim yashreish", "הבאים ישרש יעקב"),
    ("hasam nafshainu", "השם נפשנו בחיים"),
    ("hashamayim kisi", "השמים כסאי"),
    ("hashkifah", "השקיפה"),
    ("kedoshim tihiyu", "קדושים תהיו"),
    ("keitz sam lachoshech", "קץ שם לחושך"),
    ("ki sisah", "כי תשא"),
    ("ki yishalchah", "כי ישאלך בנך"),
    ("kumi ori", "קומי אורי"),
    ("lecha amar libi", "לך אמר לבי"),
    ("lehavin ..techiyas", "להבין ענין תחיית המתים"),
    ("lehavin inyan neiros", "להבין ענין נרות חנוכה"),
    ("lehavin inyan pesach", "להבין ענין פסח שני"),
    ("lo hoyu yomim", "לא היו ימים טובים"),
    ("machar chodesh", "ויאמר לו יהונתן מחר חודש"),
    ("vayomer machar chodesh", "ויאמר לו יהונתן מחר חודש"),
    ("rani vesimchi", "רני ושמחי בת ציון"),
    ("torah tzivah", "תורה צוה לנו משה"),
    ("tzion bemishpot", "ציון במשפט תפדה"),
    ("tzion bemishpat", "ציון במשפט תפדה"),
    ("vaya’anchah", "ויענך וירעיבך"),
    ("vaya'anchah", "ויענך וירעיבך"),
    ("vayigash eilav", "ויגש אליו יהודה"),
    ("vayihiyu chayai sarah", "ויהיו חיי שרה"),
    ("vayihiyu chayei sarah", "ויהיו חיי שרה"),
    ("vayikrah moishe", "ויקרא משה"),
    ("vehayah bayom hahu", "והיה ביום ההוא יתקע"),
    ("venikdashti", "ונקדשתי"),
    ("ve’atah yisroel", "ועתה ישראל"),
    ("v’atah yisroel", "ועתה ישראל"),
    ("v'atah yisroel", "ועתה ישראל"),
    ("v’avraham zakein", "ואברהם זקן"),
    ("vechozakta", "וחזקת והיית לאיש"),
    ("vechozokto", "וחזקת והיית לאיש"),
    ("v’isha achas", "ואשה אחת"),
    ("v’yiten lechah", "ויתן לך"),
    ("amar reb oishiya", "אמר רב אושעיא"),
    ("gan naul", "גן נעול"),
    ("shir hamalos ledovid", "שיר המעלות הנה מה טוב"),
    ("asarah sheyoshvin", "עשרה שיושבין"),
    ("asher barah", "אשר ברא"),
    ("hadren yartzeit", "הדרן (יארצייט)"),
]

def translate_maamar_name(raw, years=None):
    low = (raw or "").lower()
    heb = ""
    for k, v in GD_MAAMAR_TRANSLIT:
        if k in low:
            heb = v
            break
    yrs = years or extract_years(raw)[0]
    yr_str = f" - {yrs[0]}" if yrs else ""
    if heb:
        return f"{heb}{yr_str}"
    cleaned = re.sub(r'\(\s*57\d{2}\s*-?\s*\)|\b57\d{2}\b', '', raw or '').strip(" -_")
    return f"{cleaned}{yr_str}" if yr_str and yr_str not in cleaned else (cleaned or raw)

MELUKAT_MAAMAR_ALIASES = [
    ("גדול יהיה כבוד הבית", "גדול יהי' כבוד הבית"),
    ("גדול יהיה", "גדול יהי' כבוד הבית"),
    ("גדול יהי' כבוד הבית", "גדול יהי' כבוד הבית"),
    ("גדול יהי", "גדול יהי' כבוד הבית"),
    ("החודש הזה לכם", "החודש הזה לכם"),
    ("החודש הזה", "החודש הזה לכם"),
    ("זאת חוקת התורה", "זאת חוקת התורה"),
    ("זאת חוקת", "זאת חוקת התורה"),
    ("והיה עקב תשמעון", "והי' עקב"),
    ("והיה עקב", "והי' עקב"),
    ("והי' עקב", "והי' עקב"),
    ("יו\"ט של ר\"ה", "יום טוב של ראש השנה"),
    ("יום טוב של ר\"ה", "יום טוב של ראש השנה"),
    ("יום טוב של ראש השנה", "יום טוב של ראש השנה"),
    ("זה היום תחלת מעשיך", "זה היום תחלת מעשיך"),
    ("זה היום תחילת מעשיך", "זה היום תחלת מעשיך"),
    ("זה היום עשה", "זה היום עשה ה'"),
    ("זה היום", "זה היום עשה ה'"),
    ("בשעה שעלה משה למרום", "בשעה שעלה משה"),
    ("בשעה שעלה משה", "בשעה שעלה משה"),
    ("ודויד עבדי", "ודוד עבדי"),
    ("ודוד עבדי", "ודוד עבדי"),
    ("ויאמר לו יהונתן מחר חודש", "ויאמר לו יהונתן"),
    ("ויאמר גו' מחר חודש", "ויאמר לו יהונתן"),
    ("ביום עשתי עשר יום", "ביום עשתי עשר יום"),
    ("ביום עשתי עשר", "ביום עשתי עשר יום"),
    ("ונקדשתי בתוך בני ישראל", "ונקדשתי"),
    ("ויהיו חיי שרה", "ויהיו חיי שרה"),
    ("מרגלא בפומיה דרבא", "מרגלא בפומי' דרבא"),
    ("מרגלא בפומיה", "מרגלא בפומי' דרבא"),
    ("מרגלא בפומי", "מרגלא בפומי' דרבא"),
    ("רוני ושמחי", "רני ושמחי בת ציון"),
    ("רני ושמחי בת ציון", "רני ושמחי בת ציון"),
    ("רני ושמחי", "רני ושמחי בת ציון"),
    ("להבין עניין נרות חנוכה", "להבין ענין נרות חנוכה"),
    ("להבין ענין תחיית המתים", "להבין ענין תחיית המתים"),
    ("להבין עניין תחיית המתים", "להבין ענין תחיית המתים"),
    ("בבאים ישרש", "הבאים ישרש יעקב"),
    ("הבאים ישרש", "הבאים ישרש יעקב"),
    ("לך אמר לבי", "לך אמר לבי"),
    ("כי ישאלך בנך", "כי ישאלך בנך"),
    ("שובה ישראל", "שובה ישראל"),
    ("אתה בחרתנו", "אתה בחרתנו"),
    ("את ה' האמרת", "את ה' האמרת"),
    ("יהי ה' אלקינו עמנו", "יהי ה' אלקינו עמנו"),
    ("ועתה יגדל נא", "ועתה יגדל נא"),
    ("ואתה יגדל", "ועתה יגדל נא"),
    ("ואתה ברחמיך הרבים", "ועתה ברחמיך הרבים"),
    ("ועתה ברחמיך הרבים", "ועתה ברחמיך הרבים"),
    ("וארא אל אברהם", "וארא אל אברהם"),
    ("הוי לי בעוזר", "ה' לי בעוזרי"),
    ("הוי' לי בעוזר", "ה' לי בעוזרי"),
    ("ארבע ראשי שנים הם", "ארבעה ראשי שנים הם"),
    ("ונחה עליו רוח הו", "ונחה עליו"),
    ("על כן קראו לימים", "על כן קראו לימים וכו'"),
    ("פדה בשלום נפשי הפדיה", "פדה בשלום"),
]

_UNQUOTED_HEB_YR_MAP = {
    "תשי": 'תש"י', "תשיא": 'תשי"א', "תשיב": 'תשי"ב', "תשיג": 'תשי"ג', "תשיד": 'תשי"ד',
    "תשטו": 'תשט"ו', "תשטז": 'תשט"ז', "תשיז": 'תשי"ז', "תשיח": 'תשי"ח', "תשיט": 'תשי"ט',
    "תשכ": 'תש"כ', "תשכא": 'תשכ"א', "תשכב": 'תשכ"ב', "תשכג": 'תשכ"ג', "תשכד": 'תשכ"ד',
    "תשכה": 'תשכ"ה', "תשכו": 'תשכ"ו', "תשכז": 'תשכ"ז', "תשכח": 'תשכ"ח', "תשכט": 'תשכ"ט',
    "תשל": 'תש"ל', "תשלא": 'תשל"א', "תשלב": 'תשל"ב', "תשלג": 'תשל"ג', "תשלד": 'תשל"ד',
    "תשלה": 'תשל"ה', "תשלו": 'תשל"ו', "תשלז": 'תשל"ז', "תשלח": 'תשל"ח', "תשלט": 'תשל"ט',
    "תשמ": 'תש"מ', "תשמא": 'תשמ"א', "תשמב": 'תשמ"ב', "תשמג": 'תשמ"ג', "תשמד": 'תשמ"ד',
    "תשמה": 'תשמ"ה', "תשמו": 'תשמ"ו', "תשמז": 'תשמ"ז', "תשמח": 'תשמ"ח', "תשמט": 'תשמ"ט',
    "תשנ": 'תש"ן', "תשנא": 'תשנ"א', "תשנב": 'תשנ"ב',
}

def canon_melukat_maamar(raw, it):
    """Canonicalize Melukat Maamar name + Hebrew year so all archives merge cleanly."""
    s = re.sub(r'\s{2,}', ' ', (raw or "").strip())
    s = re.sub(r'^(?:\d{1,3}[-\s]+(?:[AB]\s+|(?:\d+\s*[-\s]+)?[AB]\s+)|\[\d+\][^\s]*\s*[-—–]?\s*)', '', s, flags=re.I)
    s = re.sub(r'^(?:ספר המאמרים מלוקט|ספר המאמרים|מאמר מלוקט|מאמר הרבי|מאמר לשבועות|מאמר ליט כסלו|מאמר ד"?ה|מאמר)\s*', '', s).strip()
    s = re.sub(r'^(?:ל?(?:פורים|י"?ט\s*כסלו|יט\s*כסלו|י"?ב\s*תמוז|ליב\s*תמוז|לטו\s*בשבט|ט"?ו\s*בשבט|חנוכה|שבועות|ר"?ה)|תש[א-ת]["\'\u05f4]?[א-ת]?)\s+(?:ד["\'\u05f4]?ה|דה)\s+', '', s).strip()
    s = re.sub(r'^(?:ד["\'\u05f4\u05f3]{1,2}ה|דה)\s+', '', s).strip()
    s = re.sub(r'\s+(?:חלק\s+[א-ו][\'\u05f3]?|הרב\s+(?:יואל\s+)?כהן).*$', '', s).strip()
    s = re.sub(r'\s*--\s*(?:Class\s*\d+|All Classes.*|Part\s*\d+)$', '', s, flags=re.I).strip()
    s = re.sub(r'\s*\((?:לגירסא|לעיונא|הא\'|פרט|שיעור|לשמיעה בלבד|כ\s+אב|יא\s+ניסן)[^)]*\)\s*', ' ', s).strip()
    s = re.sub(r'\s+(?:כ\s+אב|יא\s+ניסן)\b', '', s).strip()
    s = s.replace("''", '"').replace("”", '"').replace("“", '"')
    # Fix common Hebrew year typos before extracting/formatting
    s = s.replace('תשד"מ', 'תשמ"ד').replace('תשדמ', 'תשמ"ד')
    s = s.replace('תנש"א', 'תשנ"א').replace('תנשא', 'תשנ"א')
    s = s.replace('תשח"י', 'תשי"ח').replace('תשחי', 'תשי"ח')
    s = re.sub(r'\s*\(([^)]+)\)\s*$', lambda m: f' - {m.group(1)}' if any(ch in m.group(1) for ch in ('תש', 'תר')) else f' ({m.group(1)})', s)
    yrs = extract_years(s)[0] or it.get("y") or extract_years(it.get("t", ""))[0]
    yn = extract_years(s)[1] or it.get("yn") or extract_years(it.get("t", ""))[1]
    norm_yrs = []
    for y in (yrs or []):
        y2 = y.replace('תשד"מ', 'תשמ"ד').replace('תנש"א', 'תשנ"א').replace('תשח"י', 'תשי"ח')
        y_num = extract_years(y2)[1]
        if y_num and 5710 <= y_num <= 5764:
            norm_yrs.append(y2)
    if not norm_yrs:
        for tok in re.findall(r'\b(תש[א-ת]{1,2})\b', f"{s} {it.get('t', '')}"):
            if tok in _UNQUOTED_HEB_YR_MAP:
                norm_yrs = [_UNQUOTED_HEB_YR_MAP[tok]]
                break
    # Remove English translit if present and map to Hebrew
    low = s.lower()
    base = ""
    if any('a' <= ch <= 'z' for ch in low):
        for k, v in GD_MAAMAR_TRANSLIT:
            if k in low:
                base = v
                break
    if not base:
        base = re.sub(r'\s*[-–]\s*(?:ת[שר][א-ת]["\'\u05f4]?[א-ת]?(?:\s*/\s*\d{4})?|\d{4})\s*$', '', s).strip()
        base = re.sub(r'\s+\bת[שר][א-ת]["\'\u05f4][א-ת]{0,2}\b\s*$', '', base).strip()
        base = re.sub(r'\s+\b\d{4}(?:\s*-\s*\d{4})?\b\s*$', '', base).strip()
        toks = base.split()
        if len(toks) > 1 and toks[-1] in _UNQUOTED_HEB_YR_MAP:
            base = " ".join(toks[:-1])
    base = re.sub(r'\s{2,}', ' ', base).strip(" -–.,")
    for k, canon_b in MELUKAT_MAAMAR_ALIASES:
        if k in base:
            base = canon_b
            break
    if not base or base in ("כללי", "מאמרים"):
        base = it.get("p") or "מאמרים מלוקטים — כללי"
    yr_str = ""
    if norm_yrs:
        yr_str = f" - {norm_yrs[-1]}"
    return f"{base}{yr_str}" if (yr_str and norm_yrs[-1] not in base) else base

def calc_maamar_month_offset(ma_name, parsha=""):
    s = f"{ma_name} {parsha}"
    if any(k in s for k in ["אתה הראית", "תשרי", "ראש השנה", "יו\"ט", "שובה", "כי תשא", "סוכות", "ולקחתם", "בסוכות", "בראשית", "נח"]): return 10
    if any(k in s for k in ["פדה בשלום", "לך לך", "וירא", "חיי שרה", "תולדות", "ויצא", "וישלח", "חשון", "מרגלא"]): return 20
    if any(k in s for k in ["כסלו", "חנוכה", "נר חנוכה", "ונחה עליו", "וישב", "מקץ", "ויגש", "ויחי"]): return 30
    if any(k in s for k in ["באתי לגני", "שבט", "וארא", "בא", "בשלח", "יתרו", "משפטים", "תרומה", "תצוה", "אלה המשפטים"]): return 40
    if any(k in s for k in ["זכור", "פורים", "בלילה ההוא", "על כן קראו", "החודש", "פסח", "מצה", "ניסן", "תזריע", "מצורע", "אחרי", "קדושים"]): return 50
    if any(k in s for k in ["אייר", "פסח שני", "אמור", "בהר", "בחוקותי", "סיון", "שבועות", "בחודש השלישי", "במדבר", "נשא", "בהעלותך", "שלח", "קרח"]): return 60
    if any(k in s for k in ["תמוז", "חוקת", "בלק", "פנחס", "מטות", "מסעי", "כימי צאתך"]): return 70
    if any(k in s for k in ["אב", "אלול", "אני לדודי", "דברים", "ואתחנן", "עקב", "ראה", "שופטים", "כי תצא", "כי תבא", "נצבים", "וילך", "האזינו", "וזאת הברכה", "ציון במשפט", "זה היום"]): return 80
    return 50

GD_TZ_MITZVA_MAP = {
    "eved ivri": "דין עבד עברי",
    "mitzvas tzitzis": "ציצית",
    "achdus hashem": "אחדות ה'",
    "ahvas yisroel": "אהבת ישראל",
    "hamanas elukus": "האמנת אלקות",
    "miny melech": "מינוי מלך",
    "miyla": "מילה",
    "tiglachas mitzra": "תגלחת המצורע",
    "yiud upidyon oma ivriya": "יעוד ופדיון אמה העבריה",
    "zichiras amalak": "זכירת ומחיית עמלק",
}

GD_RASHAB_66_MAP = {
    "001": 'יו"ט של ר"ה — תחלת ההמשך',
    "010": "ואברהם זקן - ויתן לך",
    "019-024": "המשך החודש הזה (י\"ט–כ\"ד)",
    "027": "כי תבואו וגו' ושבתה",
    "028": "במדבר סיני",
    "034": "אז ישיר ישראל",
    "035": "כי מראש אמנה",
    "051": "כל השונה הלכות - אם בחקותי",
    "053": 'בשעה שהקדימו (תרס"ז)',
}

# ==============================================================================
# Build Unified Dataset
# ==============================================================================
def build():
    unified = []

    # --------------------------------------------------------------------------
    # 1. HEICHALAPP (Chassidus App - 3,661 tracks)
    # --------------------------------------------------------------------------
    ha = json.load(open(os.path.join(CACHE_DIR, "heichalapp.json"), encoding="utf-8"))
    seen_ha_file_dur = set()
    for it in ha:
        fn = it.get("fileName") or ""
        fp = it.get("filePath") or ""
        if not fn or not fp:
            continue
        ha_sig = (fn.strip().lower(), int(it.get("duration") or 0))
        if ha_sig in seen_ha_file_dur:
            continue
        seen_ha_file_dur.add(ha_sig)
        paths = it.get("paths", [])
        sefer_paths = [p for p in paths if p and p[0] == "ספרים"]
        chosen = sorted(sefer_paths, key=lambda p: -len(p))[0] if sefer_paths else (sorted(paths, key=lambda p: -len(p))[0] if paths else [])
        all_paths_str = " | ".join(" > ".join(p) for p in paths)
        title = it["title"]
        subtitle = it.get("subtitle") or ""
        sub_parts = [x for x in chosen if x != "ר' יואל כהן"]
        if subtitle:
            sub_parts.append(subtitle)
        sub = " › ".join(sub_parts)
        parsha = detect_parsha_or_holiday(title, sub, all_paths_str)
        years, yn, decs = extract_years(title, sub)

        # Extract tape key + teaching year from fileName for Series Grouping
        m_kahn = re.search(r'(?:reb_)?yoel_kahn_(.+)$', fn, re.I)
        tape_code = ""
        teach_yr_heb = ""
        teach_yr_num = 0
        if m_kahn:
            rest = re.sub(r'(?:_part_\d+[a-z]?|_[a-z]|-\d+)$', '', m_kahn.group(1), flags=re.I)
            m_ty = re.match(r'(57\d{2})_(.+)$', rest)
            if m_ty:
                teach_yr_num = int(m_ty.group(1))
                teach_yr_heb = num_to_hebrew_year(teach_yr_num)
                tape_code = m_ty.group(2)
            else:
                tape_code = rest
        else:
            tape_code = re.sub(r'^\d+-|_part_\d+$', '', fn)

        cat = "ספרים"
        ha_ord_offset = 0
        r = ""
        b = ""
        v = "כללי"
        sec = title
        ts = "" # Tanya cycle series label
        ser = ""
        gid_key = ""

        # Classify strictly from chosen/all_paths into clean (cat, r, b, v, sec, ts, ser)
        p = chosen
        if p and p[0] == "ספרים" and len(p) >= 3:
            raw_r = p[1]
            raw_b = p[2]
            if raw_r == 'אדמו"ר הזקן':
                r = REBBE_ZAKEN
                if raw_b == "תניא":
                    sub_tanya = p[3] if len(p) > 3 else ""
                    if "שער היחוד" in sub_tanya:
                        b = 'תניא — שער היחוד והאמונה'
                    elif "אגרת התשובה" in sub_tanya:
                        b = 'תניא — אגרת התשובה'
                    elif "אגרת הקודש" in sub_tanya:
                        b = 'תניא — אגרת הקודש וקונטרס אחרון'
                    else:
                        b = 'תניא — לקוטי אמרים'
                    raw_series = next((seg for seg in p if "Series" in seg or "סדרה" in seg), "")
                    m_sn = re.search(r'(\d+)', raw_series)
                    if m_sn:
                        ts = f"סדרה {m_sn.group(1)}" + (" (שיעורים בטלפון)" if "בטלפון" in raw_series else (" — סיכום" if "סיכום" in raw_series else ""))
                    else:
                        ts = raw_series or "סדרה כללית"
                    raw_perek = next((seg for seg in p[4:] if any(k in seg for k in ["פרק", "שער", "הקדמה", "חינוך"])), "")
                    v = clean_tanya_perek(raw_perek or title) or "כללי"
                    sec = ts
                    ser = f"{ts} (היכל מנחם)"
                    gid_key = f"ha_tn_{b}_{ts}_{v}"
                else:
                    # תורה אור - לקוטי תורה
                    chumash = next((seg for seg in p if seg.startswith("ספר ") or seg.startswith("ימים טובים")), "")
                    par_seg = p[p.index(chumash) + 1] if (chumash and p.index(chumash) + 1 < len(p)) else ""
                    maamar = p[p.index(chumash) + 2] if (chumash and p.index(chumash) + 2 < len(p)) else title
                    is_to = chumash in ("ספר בראשית", "ספר שמות") or any(k in all_paths_str for k in ["חנוכה", "פורים", "מגילת אסתר"])
                    b = 'תורה אור' if is_to else 'לקוטי תורה'
                    if chumash == "ימים טובים - שיר השירים":
                        v = "חנוכה ופורים" if is_to else ("שיר השירים" if "שיר השירים" in par_seg else "ימים טובים — מועדים")
                    else:
                        v = chumash or "כללי"
                    sec = f"{par_seg} › {maamar}" if (par_seg and maamar and maamar != par_seg) else (maamar or par_seg or title)
                    gid_key = f"ha_tolt_{' > '.join(p)}_{tape_code}"

            elif raw_r == 'אדמו"ר צמח צדק':
                r = REBBE_ZZ
                b = 'דרך מצותיך'
                v = p[3] if len(p) > 3 else "כללי"
                raw_ser = next((seg for seg in p if "Series" in seg or "סדרה" in seg), "")
                sec = v
                m_sn = re.search(r'(\d+)', raw_ser)
                ser = f"סדרה #{m_sn.group(1)} (היכל מנחם)" if m_sn else ("היכל מנחם")
                gid_key = f"ha_zz_{v}_{raw_ser or tape_code}"

            elif raw_r == 'אדמו"ר הרש"ב':
                r = REBBE_RASHAB
                if 'תרס"ו' in raw_b:
                    b = 'המשך תרס"ו'
                    v = p[3] if len(p) > 3 else title
                    sec = p[4] if len(p) > 4 else v
                elif 'תער"ב' in raw_b:
                    b = 'המשך תער"ב'
                    v = p[3] if len(p) > 3 else title
                    sec = p[4] if len(p) > 4 else v
                else:
                    b = 'ספרי המאמרים וקונטרסים'
                    v = raw_b
                    sec = p[3] if len(p) > 3 else title
                gid_key = f"ha_rsb_{b}_{v}_{sec}_{tape_code}"
                h72_c1 = {"rsb084": 1, "rsb085": 2, "rsb086": 3, "rsb087": 4, "rsb088": 5, "rsb089": 6}
                h72_c2 = {"rsb090": 1, "rsb091": 2, "rsb044": 3}
                if 'תער"ב' in raw_b and tape_code in h72_c1:
                    gid_key = 'ha_rsb_המשך תער"ב_cycle_49_88_rsb084_089'
                    ha_ord_offset = h72_c1[tape_code] * 10000
                elif 'תער"ב' in raw_b and tape_code in h72_c2:
                    gid_key = 'ha_rsb_המשך תער"ב_cycle_384_399_rsb090_044'
                    ha_ord_offset = h72_c2[tape_code] * 10000

            elif raw_r == 'אדמו"ר הריי"צ':
                r = REBBE_RAYYATZ
                b = 'ספרי המאמרים וקונטרסים'
                v = raw_b
                sec = p[3] if len(p) > 3 else title
                gid_key = f"ha_ryy_{v}_{sec}_{tape_code}"

            elif raw_r == 'אדמו"ר זי"ע':
                r = REBBE_LUBAVITCH
                if raw_b == 'לקוטי שיחות':
                    b = 'ליקוטי שיחות'
                    hlk = [x for x in paths if "לקוטי שיחות" in x and "חלקים" in x]
                    if hlk:
                        hp = hlk[0]
                        idx = hp.index("חלקים")
                        raw_vol = hp[idx + 1] if len(hp) > idx + 1 else "כללי"
                        v = normalize_ls_chelek(raw_vol[4:]) if raw_vol.startswith("חלק ") else raw_vol
                        sec = hp[idx + 2] if len(hp) > idx + 2 else (parsha or title)
                    else:
                        v = "שיחות לפי פרשה / מועד"
                        sec = parsha or title
                        for x in paths:
                            for seg in x:
                                m = re.match(r'חלק\s+([^\s-]+)(?:\s*-\s*(.+))?', seg)
                                if m:
                                    v = normalize_ls_chelek(m.group(1))
                                    sec = m.group(2).strip() if m.group(2) else (parsha or title)
                    gid_key = f"ha_ls_{v}_{sec}_{tape_code}"
                elif raw_b == 'ספר המאמרים מלוקט':
                    b = 'ספר המאמרים מלוקט'
                    mlk = [x for x in paths if "ספר המאמרים מלוקט" in x and "חלקים" in x]
                    if mlk:
                        hp = mlk[0]
                        idx = hp.index("חלקים")
                        v = hp[idx + 1] if len(hp) > idx + 1 else "כללי"
                        sec = hp[idx + 2] if len(hp) > idx + 2 else title
                    else:
                        v = "מאמרים מלוקטים — כללי"
                        sec = p[-1] if p else title
                    raw_ser = next((seg for seg in p if "Series" in seg or "Seires" in seg), "")
                    m_sn = re.search(r'(\d+)', raw_ser)
                    if m_sn:
                        ser = f"סדרה #{m_sn.group(1)} (היכל מנחם)"
                    gid_key = f"ha_mlk_{v}_{sec}_{raw_ser or tape_code}"
                elif raw_b in ('חזרות מהתוועדות רבינו', 'לקט חזרות מהתוועדות רבינו'):
                    cat = "חזרות על התוועדויות הרבי"
                    r = ""
                    b = 'חזרות על התוועדויות הרבי'
                    month = next((seg for seg in p if seg in HEB_MONTHS), "")
                    v = years[0] if years else (month or "שנים שונות")
                    sec = f"{month} — {parsha or title}" if (month and years) else (parsha or title)
                    gid_key = f"ha_chz_{v}_{month}_{parsha}_{tape_code}"
                elif raw_b == 'קונטרסים':
                    b = 'קונטרסים'
                    v = p[3] if len(p) > 3 else "קונטרסים"
                    raw_ser = next((seg for seg in p if "Series" in seg or "Seires" in seg), "")
                    sec = re.sub(r'\s*[-–#]*\s*\d*\s*$', '', title).strip().rstrip(" -–").strip()
                    m_sn = re.search(r'(\d+)', raw_ser)
                    ser = f"סדרה #{m_sn.group(1)} (היכל מנחם)" if m_sn else "היכל מנחם"
                    gid_key = f"ha_knt_{v}_{raw_ser or tape_code}"
                elif raw_b == 'הדרנים':
                    b = 'הדרנים'
                    v = p[3] if len(p) > 3 else "הדרנים"
                    raw_ser = next((seg for seg in p if "Series" in seg), "")
                    if "5735" in title or 'תשל"ה' in raw_ser:
                        sec = 'הדרן על הרמב"ם — תשל"ה'
                    else:
                        sec = re.sub(r'\s*[-–#]*\s*\d+\s*$', '', title).strip().rstrip(" -–").strip()
                    m_sn = re.search(r'(\d+)', raw_ser)
                    if m_sn:
                        ser = f"סדרה #{m_sn.group(1)} (היכל מנחם)"
                    gid_key = f"ha_hdr_{v}_{raw_ser or tape_code}"
                elif 'תורת מנחם' in raw_b:
                    b = 'מאמרים (בלתי מוגה ותורת מנחם)'
                    v = 'תורת מנחם — מאמרים'
                    sec = p[3] if len(p) > 3 else title
                    gid_key = f"ha_tm_{sec}_{tape_code}"
                else:
                    # ספר השיחות תשמ"ט / רשימות
                    b = "רשימות" if "רשימות" in raw_b else "ספר השיחות"
                    v = raw_b
                    sec = p[3] if (len(p) > 3 and "ר' יואל" not in p[3]) else (parsha or title)
                    gid_key = f"ha_ss_{v}_{sec}_{tape_code}"
        else:
            # Non-ספרים categories in Heichal App
            top = p[0] if p else ""
            if top == "פרשיות":
                cat = "פרשיות השבוע"
                b = p[1] if len(p) > 1 and p[1].startswith("ספר ") else (PARSHA_TO_CHUMASH.get(parsha, "פרשיות כללי"))
                v = parsha or (p[2] if len(p) > 2 else "כללי")
                sec = strip_part_for_series_stem(title)
                gid_key = f"ha_par_{v}_{tape_code}"
            elif top == "ענינא דיומא":
                cat = "ענינא דיומא"
                b = next((seg for seg in p if seg in HEB_MONTHS), "") or HOLIDAY_TO_MONTH.get(parsha, "מועדי השנה")
                v = parsha or (p[2] if len(p) > 2 else "מועדים")
                sec = strip_part_for_series_stem(title)
                gid_key = f"ha_yd_{b}_{v}_{tape_code}"
            elif top == "התוועדות חסידים":
                cat = "התוועדויות חסידים וזיכרונות"
                b = 'התוועדויות חסידים וזיכרונות'
                v = next((seg for seg in p if seg in HEB_MONTHS), "") or HOLIDAY_TO_MONTH.get(parsha, "מועדי השנה")
                sec = parsha or (p[2] if len(p) > 2 else strip_part_for_series_stem(title))
                gid_key = f"ha_far_{v}_{sec}_{tape_code}"
            elif top == "נושאים":
                cat = "סוגיות בחסידות"
                b = 'מושגים וסוגיות בחסידות'
                v = p[1] if len(p) > 1 else "כללי"
                sec = strip_part_for_series_stem(title)
                gid_key = f"ha_top_{v}_{tape_code}"
            elif top == "ניגונים":
                cat = "ניגונים"
                b = p[2] if len(p) > 2 else "ניגוני חב\"ד"
                v = "ניגוני התוועדות"
                sec = title
                gid_key = f"ha_nig_{it['id']}"
            else:
                cat = "סוגיות בחסידות"
                b = 'מושגים וסוגיות בחסידות'
                v = "שונות"
                sec = title
                gid_key = f"ha_oth_{it['id']}"

        if not ser:
            ser = f"סדרה ({teach_yr_heb} — היכל מנחם)" if teach_yr_heb else "היכל מנחם"

        fname_enc = urllib.parse.quote(fn, safe="")
        mp3 = f"https://media.heichalapp.com/{fp}{fname_enc}.mp3"
        unified.append({
            "id": f"ha_{it['id']}",
            "t": title,
            "cat": cat,
            "r": r,
            "b": b,
            "v": v,
            "sec": sec,
            "ser": ser,
            "ts": ts,
            "gid": gid_key,
            "ord": ha_ord_offset + extract_part_order(title, fn),
            "sub": sub,
            "l": ["yi"],
            "f": ["audio"],
            "y": years,
            "yn": yn,
            "decs": decs,
            "sy": teach_yr_heb,
            "syn": teach_yr_num,
            "p": parsha,
            "d": int(it.get("duration") or 0),
            "src": "heichal",
            "au": mp3,
            "pg": f"https://chassidus-content.com/yi/player/{it['id']}",
        })

    # --------------------------------------------------------------------------
    # 2. PODCASTS (Anchor RSS Feeds)
    # --------------------------------------------------------------------------
    pods = json.load(open(os.path.join(CACHE_DIR, "podcasts.json"), encoding="utf-8"))
    tanya_pods = list(reversed([ep for ep in pods if ep["source"] == "podcast_tanya"]))
    other_pods = [ep for ep in pods if ep["source"] != "podcast_tanya"]
    for idx_pt, ep in enumerate(tanya_pods + other_pods, start=1):
        src = ep["source"]
        title = ep["title"]
        desc = ep.get("desc", "")
        years, yn, decs = extract_years(title, desc)
        parsha = detect_parsha_or_holiday(title, desc)
        cat, r, b, v, sec, ser, ts, gid_key, ord_n = "", "", "", "כללי", title, "", "", "", extract_part_order(title)
        langs = ["yi"]

        if src == "podcast_chazara":
            cat, b = "חזרות על התוועדויות הרבי", "חזרות על התוועדויות הרבי"
            v = years[0] if years else "שנים שונות"
            sec = parsha or title
            ser = "פודקאסט חזרות הרבי"
            gid_key = f"pod_chz_{ep['idx']}"
            sub = "חזרה של ר' יואל מהתוועדות הרבי"
        elif src == "podcast_tanya":
            cat, r, b = "ספרים", REBBE_ZAKEN, 'תניא — לקוטי אמרים'
            langs = ["he"]
            perek = clean_tanya_perek(title)
            v = perek if ("פרק" in perek or "שער" in perek or "הקדמה" in perek) else "כללי"
            ts = "פודקאסט תניא בעברית (56 שיעורים)"
            sec = ts
            ser = ts
            gid_key = f"pod_tanya_{v}"
            m_num = re.match(r'^0*(\d+)', title.strip())
            ord_n = int(m_num.group(1)) * 10 if m_num else idx_pt * 10
            sub = "שיעורי תניא בעברית"
        elif src == "podcast_fabrenguen":
            langs = ["he"]
            if "פתח אליהו" in title:
                cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט'
                v = "מאמרים מלוקטים — כללי"
                sec = 'ד"ה פתח אליהו (תשט"ו)'
                ser = ep.get("feedName") or 'סדר דא"ח 770 — הרב יואל כהן'
                gid_key = "pod_sd_patach_eliyahu_5715"
                sub = "סדר דא\"ח 770 — מאמר ד\"ה פתח אליהו ה'תשט\"ו"
            else:
                cat, b = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות"
                v = HOLIDAY_TO_MONTH.get(parsha, "") or (years[0] if years else "התוועדויות")
                stem = strip_part_for_series_stem(title)
                sec = parsha or stem
                ser = "פודקאסט התוועדויות בעברית"
                gid_key = f"pod_fab_{stem}"
                sub = "התוועדות בעברית"
        else:
            # study chassidus podcast (audio is in Yiddish; only titles/notes are in English)
            langs = ["yi"]
            stem = strip_part_for_series_stem(title)
            low_all = (title + " " + desc).lower()
            if "tanya" in low_all or "תניא" in low_all:
                cat, r, b = "ספרים", REBBE_ZAKEN, 'תניא — לקוטי אמרים'
                v = clean_tanya_perek(title) or "שיעורים כלליים"
                ts = "Study Chassidus"
            elif "what is chassidus" in low_all or "inyana shel toras hachassidus" in low_all:
                cat, r, b = "ספרים", REBBE_LUBAVITCH, "קונטרסים"
                v = "קונטרס ענינה של תורת החסידות"
                stem = "קונטרס ענינה של תורת החסידות"
            elif "haumnom" in low_all:
                cat, r, b = "ספרים", REBBE_RASHAB, 'ספרי המאמרים וקונטרסים'
                v = 'ספר המאמרים תרמ"ג'
            elif any(k in low_all for k in ["basi legani", "zeh hayom", "veavdi", "vechozakta", "vechozokto", "vaera 5735"]):
                cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט'
                v = "לפי מועדי השנה" if ("basi legani" in low_all or "zeh hayom" in low_all) else "מאמרים מלוקטים — כללי"
            elif "chanukah" in low_all:
                cat, b, v = "ענינא דיומא", "כסלו", "חנוכה"
            else:
                cat, b = "סוגיות בחסידות", "מושגים וסוגיות בחסידות"
                v = stem
            sec = stem
            ser = "Study Chassidus Podcast"
            gid_key = f"pod_stu_{stem}"
            sub = "Study Chassidus (שיעורים משוחזרים)"

        ep_uid = f"pod_{src}_{hashlib.md5((ep.get('mp3') or title).encode('utf-8')).hexdigest()[:8]}" if "סדר דא\"ח" in (ep.get("feedName") or "") else f"pod_{src}_{ep['idx']}"
        unified.append({
            "id": ep_uid,
            "t": title,
            "cat": cat, "r": r, "b": b, "v": v, "sec": sec, "ser": ser, "ts": ts,
            "gid": gid_key, "ord": ord_n,
            "sub": sub,
            "l": langs, "f": ["audio"], "y": years, "yn": yn, "decs": decs, "p": parsha,
            "d": int(ep.get("duration") or 0), "src": src,
            "au": ep["mp3"], "pg": ep.get("link") or "",
        })

    # --------------------------------------------------------------------------
    # 3. VIDEO.CHASIDUT.NET (364 videos, deduped against exact same-event re-uploads)
    # --------------------------------------------------------------------------
    vc = json.load(open(os.path.join(CACHE_DIR, "video_chasidut.json"), encoding="utf-8"))
    # Prefer posts with explicit language tags when two posts share the exact same title and year
    def _vc_has_explicit_lang(item):
        b_ = f"{item.get('title','')} {item.get('desc','')} {item.get('tags','')}"
        return any(k in b_ for k in ("לשון הקודש", 'לה"ק', "עברית", "אידיש", "יידיש"))
    vc_sorted = sorted(vc, key=lambda x: (0 if _vc_has_explicit_lang(x) else 1))
    seen_vc_sig = set()
    seen_vc_base = set()
    for v_item in vc_sorted:
        title = v_item["title"]
        desc = v_item.get("desc", "")
        tags = v_item.get("tags", "")
        nt_vc = re.sub(r'\s+', ' ', title.strip())
        yrs_vc, _, _ = extract_years(title, desc)
        blob = f"{title} {desc} {tags}"
        langs = []
        if "לשון הקודש" in blob or 'לה"ק' in blob or "עברית" in blob:
            langs.append("he")
        if "אידיש" in blob or "יידיש" in blob:
            langs.append("yi")
        # Preserve multiple posts with identical title when they explicitly differ by known language or teaching year;
        # drop an unlabeled duplicate if a labeled copy of the same title+year was already kept.
        yr_vc_key = yrs_vc[0] if (nt_vc == "פרשת החודש באור החסידות הרב יואל כהן" and yrs_vc) else ""
        vc_base = (nt_vc, yr_vc_key)
        vc_sig = (nt_vc, "_".join(langs), yr_vc_key)
        if vc_sig in seen_vc_sig or (not langs and vc_base in seen_vc_base):
            continue
        seen_vc_sig.add(vc_sig)
        seen_vc_base.add(vc_base)
        vc_tags_clean = re.sub(r'<[^>]+>', ' ', tags)
        vc_desc_head = desc.split("הרב יואל", 1)[0]
        vc_sy_tail = (desc.split("הרב יואל", 1)[1] if "הרב יואל" in desc else "") + " " + title + " " + vc_tags_clean
        m_vc_sy = re.search(r'שנת\s+(?:אידיש\s+)?(ת[רש][א-ת"\'״׳]{1,4})', vc_sy_tail)
        if not m_vc_sy and "הרב יואל" in desc:
            m_vc_sy = re.search(r'^\s*(?:ז["״]?ל\s+|שליט["״]?א\s+)?(?:הרב\s+(?:יואל\s+)?)?כהן\s+(?:(?:אידיש|לשון\s+הקודש|לה"ק|עברית|שמיעה|שיעור)\s+)*(תש[א-ת"\'״׳]{1,4})', vc_sy_tail)
        vc_sy_list, vc_syn, _ = extract_years(m_vc_sy.group(1) if m_vc_sy else "")
        vc_sy = vc_sy_list[0] if vc_sy_list else ""
        # Separate maamar year (before "הרב יואל") from shiur delivery year ("שנת ...")
        title_no_shnas = re.sub(r'שנת\s+(?:אידיש\s+)?ת[רש][א-ת"\'״׳]{1,4}', '', title)
        years, yn, decs = extract_years(title_no_shnas, vc_desc_head, vc_tags_clean)
        parsha = detect_parsha_or_holiday(title, desc, vc_tags_clean)
        stem = strip_part_for_series_stem(title)
        cat, r, b, vol, sec, ts = "", "", "", "כללי", stem, ""

        if "לקוטי שיחות" in blob or "ליקוטי שיחות" in blob or 'לקו"ש' in blob or "לקו”ש" in blob or "הדרן" in blob:
            cat, r = "ספרים", REBBE_LUBAVITCH
            if "הדרן" in blob:
                b = 'הדרנים'
                vol = "הדרנים על הרמב\"ם" if "רמב" in blob else "הדרנים"
            else:
                b = 'ליקוטי שיחות'
                vol = extract_ls_chelek_from_text(blob) or PARSHA_TO_CHUMASH.get(parsha, "שיחות שונות")
        elif "דרך מצוותיך" in blob or "דרך מצותיך" in blob:
            cat, r, b = "ספרים", REBBE_ZZ, "דרך מצותיך"
            vol = "מצות אחדות ה'" if "אחדות" in blob else stem
            sec = vol
        elif "קונטרס" in blob or "קונטרוס" in blob:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "קונטרסים"
            vol = "קונטרס ענינה של תורת החסידות" if "ענינה" in blob else stem
            sec = vol
        elif "תניא" in blob or "ספר של בינונים" in blob or "שער היחוד" in blob or "אגרת התשובה" in blob or "אגרת הקודש" in blob:
            cat, r = "ספרים", REBBE_ZAKEN
            if "שער היחוד" in blob: b = 'תניא — שער היחוד והאמונה'
            elif "אגרת התשובה" in blob: b = 'תניא — אגרת התשובה'
            elif "אגרת הקודש" in blob: b = 'תניא — אגרת הקודש וקונטרס אחרון'
            else: b = 'תניא — לקוטי אמרים'
            perek = clean_tanya_perek(blob)
            vol = perek if ("פרק" in perek or "שער" in perek or "חינוך" in perek) else "כללי"
            ts = "וידאו חסידות.נט"
            sec = ts
        elif "תורה אור" in blob:
            cat, r, b = "ספרים", REBBE_ZAKEN, 'תורה אור'
            vol = PARSHA_TO_CHUMASH.get(parsha, "חנוכה ופורים" if parsha in ("חנוכה", "פורים") else "כללי")
            clean_sec = re.sub(r'^(?:תורה אור\s+)?(?:פרשת\s+)?', '', stem).strip()
            sec = f"{parsha} › {clean_sec}" if (parsha and parsha not in clean_sec) else (clean_sec or stem)
        elif "לקוטי תורה" in blob or "ליקוטי תורה" in blob:
            cat, r, b = "ספרים", REBBE_ZAKEN, 'לקוטי תורה'
            vol = PARSHA_TO_CHUMASH.get(parsha, "ימים טובים — מועדים")
            clean_sec = re.sub(r'^(?:לקוטי תורה|ליקוטי תורה)\s*(?:ד"?ה\s+)?', '', stem).strip()
            sec = f"{parsha} › {clean_sec}" if (parsha and parsha not in clean_sec) else (clean_sec or stem)
        elif 'תרס"ו' in blob or 'ס"ו' in blob:
            cat, r, b = "ספרים", REBBE_RASHAB, 'המשך תרס"ו'
            vol = stem
        elif 'תער"ב' in blob or 'ע"ב' in blob:
            cat, r, b = "ספרים", REBBE_RASHAB, 'המשך תער"ב'
            vol = stem
        elif 'רש"ב' in blob or "תרנז" in blob or "מוסקבה" in blob:
            cat, r, b = "ספרים", REBBE_RASHAB, 'ספרי המאמרים וקונטרסים'
            if "וידעת" in blob or "תרנז" in blob:
                years, yn = ['תרנ"ז'], 5657
                vol = 'ספר המאמרים תרנ"ז'
                sec = 'וידעת - מאסקאווא (תרנ"ז)'
            else:
                yr = years[0] if years else ""
                vol = f"ספר המאמרים {yr}" if yr else "מאמרים"
        elif 'ריי"צ' in blob:
            cat, r, b = "ספרים", REBBE_RAYYATZ, 'ספרי המאמרים וקונטרסים'
            yr = years[0] if years else ""
            vol = f"ספר המאמרים {yr}" if yr else "מאמרים"
        elif "נקודה מלקוטי לוי יצחק" in title or "לקוטי לוי יצחק" in title:
            cat, b, vol = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "לקוטי לוי יצחק"
        elif title.startswith("נקודה ל"):
            if parsha and parsha in PARSHA_TO_CHUMASH:
                cat, b, vol = "פרשיות השבוע", PARSHA_TO_CHUMASH[parsha], parsha
            elif parsha and parsha in HOLIDAY_TO_MONTH:
                cat, b, vol = "ענינא דיומא", HOLIDAY_TO_MONTH[parsha], parsha
            else:
                cat, b, vol = "פרשיות השבוע", "פרשיות כללי", parsha or "כללי"
        elif "מאמר" in title or "ד\"ה" in title or "דה " in title:
            if yn and yn < 5680:
                cat, r, b = "ספרים", REBBE_RASHAB, 'ספרי המאמרים וקונטרסים'
                vol = f"ספר המאמרים {years[0]}" if years else "מאמרים"
                if "וידעת" in blob:
                    sec = 'וידעת - מאסקאווא (תרנ"ז)'
            elif (yn and yn < 5710) or ("באתי לגני" in blob and yn == 5710):
                cat, r, b = "ספרים", REBBE_RAYYATZ, 'ספרי המאמרים וקונטרסים'
                vol = f"ספר המאמרים {years[0]}" if years else "מאמרים"
            else:
                cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט'
                if parsha and parsha in HOLIDAY_TO_MONTH:
                    vol = "לפי מועדי השנה"
                elif parsha and parsha in PARSHA_TO_CHUMASH:
                    vol = PARSHA_TO_CHUMASH[parsha]
                else:
                    vol = "מאמרים מלוקטים — כללי"
        elif "התוועדות" in blob:
            cat, b = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות"
            vol = HOLIDAY_TO_MONTH.get(parsha, "") or (years[0] if years else "התוועדויות")
        elif parsha and parsha in PARSHA_TO_CHUMASH:
            cat, b = "פרשיות השבוע", PARSHA_TO_CHUMASH[parsha]
            vol = parsha
        elif parsha and parsha in HOLIDAY_TO_MONTH:
            cat, b = "ענינא דיומא", HOLIDAY_TO_MONTH[parsha]
            vol = parsha
        else:
            cat, b = "סוגיות בחסידות", "מושגים וסוגיות בחסידות"
            vol = stem

        # Keep video_chasidut items from different years/languages in separate groups, while uniting multi-part (חלק א..ו) series
        vc_stem = vc_series_stem(title)
        vc_yr_key = vc_sy or (years[0] if years else "")
        yr_tag_vc = f"_{years[0]}" if (nt_vc == "פרשת החודש באור החסידות הרב יואל כהן" and years) else ""
        unified.append({
            "id": f"vc_{v_item['id']}",
            "t": f"{title} ({years[0]})" if yr_tag_vc else title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": "סדרת וידאו (חסידות.נט)", "ts": ts,
            "gid": f"vc_{vc_stem}_{vc_yr_key}_{'_'.join(langs)}{yr_tag_vc}", "ord": extract_part_order(title),
            "sub": (desc[:120] if desc else tags) or "וידאו חסידות.נט",
            "l": langs, "f": ["video"], "y": years, "yn": yn, "decs": decs, "sy": vc_sy, "syn": vc_syn, "p": parsha,
            "d": 0, "src": "video_chasidut", "vi": v_item.get("mp4") or "", "pg": v_item["url"],
        })

    # --------------------------------------------------------------------------
    # 4. MERKAZ ANASH + MONSEY
    # --------------------------------------------------------------------------
    merkaz = json.load(open(os.path.join(CACHE_DIR, "merkaz_anash.json"), encoding="utf-8"))
    monsey = json.load(open(os.path.join(CACHE_DIR, "monsey.json"), encoding="utf-8"))
    monsey_by_file = {}
    monsey_other = []
    for m in monsey:
        if m.get("isShortVort") and m.get("mp3"):
            monsey_by_file[m["mp3"].split("/")[-1].lower()] = m
        else:
            monsey_other.append(m)

    used_monsey_files = set()
    for idx, ma in enumerate(merkaz):
        mp3 = ma.get("mp3", "")
        fn = mp3.split("/")[-1].lower() if mp3 else ""
        paired = monsey_by_file.get(fn)
        if paired:
            used_monsey_files.add(fn)
        title = f"{paired['title']} — {ma['title']}" if (paired and paired.get("title")) else ma["title"]
        mekor = (paired.get("mekor") if paired else "") or ""
        sub_parts = ["Chassidus Perspective"] + ([mekor] if mekor else ([ma["hint"]] if ma.get("hint") else []))
        fmts = ([f for f, u in [("audio", mp3), ("video", ma.get("mp4")), ("pdf", ma.get("pdf"))] if u]) or ["video"]
        langs = []
        years, yn, decs = extract_years(title, ma.get("slug", ""), ma.get("hint", ""))
        parsha = detect_parsha_or_holiday(title, ma.get("slug", ""), ma.get("hint", ""))

        norm_mekor = mekor.replace("״", '"').replace("”", '"').replace("׳", "'").replace("’", "'")
        if norm_mekor and ('לקו"ש' in norm_mekor or "לקוטי שיחות" in norm_mekor or "ליקוטי שיחות" in norm_mekor):
            cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ליקוטי שיחות'
            vol = extract_ls_chelek_from_text(norm_mekor) or "שיחות לפי פרשה / מועד"
            sec = parsha or title
        elif parsha and parsha in PARSHA_TO_CHUMASH:
            cat, r, b, vol, sec = "פרשיות השבוע", "", PARSHA_TO_CHUMASH[parsha], parsha, title
        else:
            cat, r, b, vol, sec = "ענינא דיומא", "", HOLIDAY_TO_MONTH.get(parsha, "מועדי השנה"), parsha or "מועדים", title

        unified.append({
            "id": f"ma_{idx}", "t": title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": "Chassidus Perspective (מרכז אנ\"ש)", "ts": "", "gid": f"ma_{idx}", "ord": 10,
            "sub": " • ".join(sub_parts), "l": langs, "pl": ["en"] if ma.get("pdf") else [], "f": fmts,
            "y": years, "yn": yn, "decs": decs, "p": parsha, "d": 0, "src": "merkaz_anash",
            "au": mp3, "vi": ma.get("mp4", ""), "pd": ma.get("pdf", ""), "pg": ma["url"],
        })

    yt_meta_path = os.path.join(CACHE_DIR, "yt_metadata_cache.json")
    yt_meta_cache = {}
    if os.path.exists(yt_meta_path):
        try:
            yt_meta_cache = json.load(open(yt_meta_path, encoding="utf-8"))
        except Exception:
            yt_meta_cache = {}

    def clean_yt_desc(vid):
        raw_d = (yt_meta_cache.get(vid) or {}).get("desc", "")
        return re.sub(r'https?://\S+', ' ', raw_d)

    for idx, m in enumerate(list(monsey_by_file.values()) + monsey_other):
        mp3 = m.get("mp3", "").replace("http://www.merkazanash.com", "https://merkazanash.com").replace("http://merkazanash.com", "https://merkazanash.com")
        mp4 = m.get("mp4", "").replace("http://www.merkazanash.com", "https://merkazanash.com").replace("http://merkazanash.com", "https://merkazanash.com")
        pdf = m.get("pdf", "").replace("http://www.merkazanash.com", "https://merkazanash.com").replace("http://merkazanash.com", "https://merkazanash.com")
        fn = mp3.split("/")[-1].lower() if mp3 else ""
        if m.get("isShortVort") and fn in used_monsey_files:
            continue
        title = m["title"]
        mekor = m.get("mekor") or ""
        yt_desc = clean_yt_desc(m.get("youtube") or "")
        fmts = [k for k, cond in [("audio", mp3), ("video", mp4 or m.get("youtube")), ("pdf", pdf)] if cond] or ["audio"]
        langs = []
        years, yn, decs = extract_years(title, m.get("slug", ""))
        if not years:
            years, yn, decs = extract_years(yt_desc)
        parsha = detect_parsha_or_holiday(title, m.get("slug", ""), mekor, yt_desc)
        cat, r, b, vol, sec = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", "שונות", title
        norm_title = title.replace("״", '"').replace("”", '"').replace("׳", "'").replace("’", "'")
        norm_mekor = mekor.replace("״", '"').replace("”", '"').replace("׳", "'").replace("’", "'")
        if norm_mekor and ('לקו"ש' in norm_mekor or "לקוטי שיחות" in norm_mekor or "ליקוטי שיחות" in norm_mekor):
            cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ליקוטי שיחות'
            vol = extract_ls_chelek_from_text(norm_mekor) or "שיחות לפי פרשה / מועד"
            sec = parsha or title
        elif "אגרת התשובה" in norm_title or "שער היחוד" in norm_title:
            cat, r = "ספרים", REBBE_ZAKEN
            b = 'תניא — אגרת התשובה' if "אגרת התשובה" in norm_title else 'תניא — שער היחוד והאמונה'
            vol, sec = "כללי", title
        elif "likutei torah" in m.get("slug", "").replace("_", " ").lower() or "אני לדודי" in norm_title:
            cat, r, b, vol, sec = "ספרים", REBBE_ZAKEN, 'לקוטי תורה', 'שיר השירים / אלול', 'אני לדודי'
        elif "התוועדות" in norm_title:
            cat, b = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות"
            vol = HOLIDAY_TO_MONTH.get(parsha, "") or (years[0] if years else "התוועדויות")
            sec = parsha or title
        elif parsha and parsha in PARSHA_TO_CHUMASH:
            cat, b, vol, sec = "פרשיות השבוע", PARSHA_TO_CHUMASH[parsha], parsha, title
        elif parsha and parsha in HOLIDAY_TO_MONTH:
            cat, b, vol, sec = "ענינא דיומא", HOLIDAY_TO_MONTH[parsha], parsha, title
        elif "תשובה" in norm_title:
            vol = "מצות התשובה"

        unified.append({
            "id": f"mon_{idx}", "t": title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": "היכל מנחם מאנסי", "ts": "", "gid": f"mon_{idx}", "ord": 10,
            "sub": mekor or "היכל מנחם מאנסי", "l": langs, "pl": ["en"] if pdf else [], "f": fmts,
            "y": years, "yn": yn, "decs": decs, "loc": "מונסי", "p": parsha, "d": 0, "src": "monsey",
            "au": mp3, "vi": mp4 or (f"yt:{m['youtube']}" if m.get("youtube") else ""), "pd": pdf, "pg": m["url"],
        })

    # --------------------------------------------------------------------------
    # 5. PROJECT MELUKAT
    # --------------------------------------------------------------------------
    mel = json.load(open(os.path.join(CACHE_DIR, "melukat.json"), encoding="utf-8"))
    for idx, pm in enumerate(mel):
        slug = pm.get("slug", "")
        base_slug = re.sub(r"-57\d{2}$", "", slug)
        heb_name = MELUKAT_HEB.get(base_slug, "")
        pretty_slug = slug.replace("-", " ").title()
        is_pdf = pm.get("isPdf", False)
        drive_id = pm.get("driveId", "")
        drive_preview = f"https://drive.google.com/file/d/{drive_id}/preview" if drive_id else ""
        years, yn, decs = extract_years(slug)
        parsha = detect_parsha_or_holiday(slug, heb_name)
        yr_he = f" - {years[0]}" if years else ""
        display_name = heb_name if heb_name else pretty_slug
        title = f"מאמר ד\"ה {display_name}{yr_he} — " + ("דפי לימוד וביאור (PDF)" if is_pdf else "דף המאמר (PDF) וקישור לשיעור")
        if is_pdf:
            cat, r, b, vol, sec = "ספרים וכתבים (PDF)", "", "דפי מאמרים מלוקט (Project Melukat PDF)", "דפי לימוד וביאור", f"{display_name}{yr_he}"
        else:
            cat, r, b, vol, sec = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט', "מאמרים מלוקטים — כללי", f"{display_name}{yr_he}"
        unified.append({
            "id": f"pm_{idx}", "t": title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": "Project Melukat", "ts": "", "gid": f"pm_{idx}", "ord": 10,
            "sub": f"ספר המאמרים מלוקט (Project Melukat — דף המאמר וקישור לשיעור) • {pretty_slug}",
            "l": ["he"] if is_pdf else ["he", "yi"], "f": ["pdf"] if drive_preview else [],
            "y": years, "yn": yn, "decs": decs, "p": parsha, "d": 0, "src": "melukat",
            "pd": drive_preview, "dr": "",
            "vi": "", "au": "", "pg": pm["url"],
        })

    # --------------------------------------------------------------------------
    # 6. YOUTUBE & SINUN770
    # --------------------------------------------------------------------------
    YT_MELUKAT_MAAMARIM = [
        ("pada beshalom", 'פדה בשלום (תשכ"ו)', 'מלוקט (מהדורת קה"ת) — חלק ו\''),
        ("venacha alav", 'ונחה עליו (תשכ"ה)', 'מלוקט (מהדורת קה"ת) — חלק ב\''),
        ("bachodesh hashlishi", 'בחודש השלישי (תשכ"ט)', 'מלוקט (מהדורת קה"ת) — חלק ד\''),
        ("balaila hahu", 'בלילה ההוא (תשכ"ה)', 'מלוקט (מהדורת קה"ת) — חלק ד\''),
        ("gadol ihie", 'גדול יהיה כבוד הבית (תשכ"ב)', 'מלוקט (מהדורת קה"ת) — חלק ד\''),
        ("baruch sheasa", 'ברוך שעשה נסים (תשט"ו)', 'מלוקט (מהדורת קה"ת) — חלק ה\''),
        ("patach eliahu", 'פתח אליהו (תשט"ו)', 'מלוקט (מהדורת קה"ת) — חלק ה\''),
        ("lehavin inyan nerot", 'להבין ענין נרות חנוכה (תשכ"ו)', 'מלוקט (מהדורת קה"ת) — חלק ו\''),
        ("margela bepumei", 'מרגלא בפומיה (תש"מ)', "מאמרים מלוקטים — כללי"),
        ("vele pikudei", 'ואלה פקודי', "מאמרים מלוקטים — כללי"),
        ("beyom ashtei asar", 'ביום עשתי עשר (תשל"א)', 'מלוקט (מהדורת קה"ת) — חלק ג\''),
        ("vedavid avdi", 'ודויד עבדי (תשל"ב)', 'מלוקט (מהדורת קה"ת) — חלק ו\''),
        ("bati legani", 'באתי לגני (תשל"ב)', 'מלוקט (מהדורת קה"ת) — חלק ו\''),
        ("rani vessimcha", 'רוני ושמחי (תשכ"ז)', 'מלוקט (מהדורת קה"ת) — חלק ד\''),
    ]
    yts = json.load(open(os.path.join(CACHE_DIR, "youtube.json"), encoding="utf-8"))
    for yt in yts:
        title = yt["title"]
        series = yt.get("series", "")
        yt_desc = clean_yt_desc(yt["videoId"])
        blob = f"{title} {series} {yt_desc}"
        low_blob = blob.lower()
        title_years, title_yn, title_decs = extract_years(title)
        if title_years:
            years, yn, decs = title_years, title_yn, title_decs
        else:
            years, yn, decs = extract_years(series, yt_desc)
        parsha = detect_parsha_or_holiday(title, yt_desc)
        yt_sy = ""
        yt_syn = 0
        sy_pool = title_years if title_years else years
        if sy_pool and any(k in blob for k in ("נאומי ר' יואל", "כינוס", "מלוה מלכה", "מלווה מלכה", "התוועדות", "התועדות", "ב770")):
            cand_syn = max((extract_years(tok)[1] for tok in sy_pool), default=0)
            if cand_syn >= 5730:
                yt_sy, yt_syn = num_to_hebrew_year(cand_syn), cand_syn
        if "חזרות על התוועדויות" in series and title_years and title_yn >= 5730:
            yt_sy, yt_syn = num_to_hebrew_year(title_yn), title_yn
        stem = strip_part_for_series_stem(title)
        gid_key = f"yt_{stem}"
        mlk_hit = next((m for m in YT_MELUKAT_MAAMARIM if m[0] in low_blob), None)
        if "תניא" in blob or "tanya" in low_blob:
            cat, r, b = "ספרים", REBBE_ZAKEN, 'תניא — לקוטי אמרים'
            vol = clean_tanya_perek(blob) or "כללי"
            sec, ts = "יוטיוב", "סדרת יוטיוב"
        elif "לקוטי תורה" in blob or "ליקוטי תורה" in blob:
            cat, r, b, vol, sec, ts = "ספרים", REBBE_ZAKEN, 'לקוטי תורה', 'שיר השירים / אלול', 'אני לדודי', ""
        elif "ayen bet" in low_blob:
            cat, r, b, vol, sec, ts = "ספרים", REBBE_RASHAB, 'המשך תער"ב', 'כללי', stem, ""
        elif mlk_hit:
            _, ma_sec, ma_vol = mlk_hit
            cat, r, b, vol, sec, ts = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט', ma_vol, ma_sec, ""
            gid_key = f"yt_mlk_{ma_sec}"
        elif "חזרות על התוועדויות" in series:
            cat, r, b, vol, sec, ts = "חזרות על התוועדויות הרבי", "", "חזרות על התוועדויות הרבי", years[0] if years else "שנים שונות", parsha or stem, ""
            gid_key = f"yt_chz_{vol}_{parsha or stem}"
        elif "התוועדות" in blob or "התועדות" in blob or "farbrengen" in low_blob:
            cat, r, b, vol, sec, ts = "התוועדויות חסידים וזיכרונות", "", "התוועדויות חסידים וזיכרונות", years[0] if years else "כללי", stem, ""
        elif parsha and parsha in PARSHA_TO_CHUMASH:
            cat, r, b, vol, sec, ts = "פרשיות השבוע", "", PARSHA_TO_CHUMASH[parsha], parsha, stem, ""
        elif parsha and parsha in HOLIDAY_TO_MONTH:
            cat, r, b, vol, sec, ts = "ענינא דיומא", "", HOLIDAY_TO_MONTH[parsha], parsha, stem, ""
        else:
            cat, r, b, vol, sec, ts = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", series or "וידאו", stem, ""
        yt_rec = {
            "id": f"yt_{yt['videoId']}", "t": title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": series or "יוטיוב / סינון 770", "ts": ts,
            "gid": gid_key, "ord": extract_part_order(title),
            "sub": series, "l": [yt["lang"]] if yt.get("lang") else [], "f": ["video"],
            "y": years, "yn": yn, "decs": decs, "p": parsha, "d": 0, "src": "youtube",
            "vi": f"yt:{yt['videoId']}", "pg": yt.get("sinunUrl") or yt["url"],
        }
        if yt_sy:
            yt_rec["sy"] = yt_sy
            yt_rec["syn"] = yt_syn
        for loc_lbl, loc_rx in [
            ("ירושלים (בנייני האומה)", re.compile(r'בנייני\s+האומה', re.I)),
            ("770", re.compile(r'(?:^|[\s(/\-\[ב])770(?:$|[\s)/\]\-])')),
            ("כינוס השלוחים", re.compile(r'כינוס\s+השלוחים|מלוו?ה?\s*מלכה\s+לשלוחים|להשלוחים', re.I)),
            ("התוועדות חסידים", re.compile(r'התוו?עדות|התוועדויות|farbre?ing|פארבריינגען', re.I)),
        ]:
            if loc_rx.search(blob):
                yt_rec["loc"] = loc_lbl
                break
        unified.append(yt_rec)

    # --------------------------------------------------------------------------
    # 7. OTZER HACHASSIDUS (public items — up to 638+ via presenter & taxonomy scan)
    # --------------------------------------------------------------------------
    ot = json.load(open(os.path.join(CACHE_DIR, "otzer.json"), encoding="utf-8"))
    for o in ot:
        title = o["title"]
        langs = []
        lang_vals = " ".join(
            list(v.values())[0] if isinstance(v, dict) else str(v)
            for v in (o.get("oz_lang") or {}).values()
        )
        if "לשון הקודש" in lang_vals or 'לה"ק' in lang_vals or "עברית" in lang_vals:
            langs.append("he")
        if "אידיש" in lang_vals:
            langs.append("yi")
        lit_vals = " ".join(list(v.values())[0] if isinstance(v, dict) else str(v) for v in (o.get("oz_litwork") or {}).values())
        top_vals = " ".join(list(v.values())[0] if isinstance(v, dict) else str(v) for v in (o.get("oz_topic") or {}).values())
        subj_vals = " ".join(list(v.values())[0] if isinstance(v, dict) else str(v) for v in (o.get("oz_subject") or {}).values())
        years, yn, decs = extract_years(title, lit_vals)
        parsha = detect_parsha_or_holiday(title) or detect_parsha_or_holiday(top_vals, lit_vals)
        stem = strip_part_for_series_stem(title)
        blob = f"{title} {lit_vals}"

        cat, r, b, vol, sec = "", "", "", "כללי", stem
        if "א חסידיש" in title:
            cat, r, b, vol = "פרשיות השבוע", "", PARSHA_TO_CHUMASH.get(parsha, "פרשיות כללי"), parsha or "כללי"
        elif "לקוטי שיחות" in blob and ("אגרת התשובה" in blob or "תניא" in blob):
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "ליקוטי שיחות"
            vol = extract_ls_chelek_from_text(blob) or "שיחות שונות"
        elif "תניא" in subj_vals or "תניא" in blob or "אגרת התשובה" in blob or "שער היחוד" in blob or "אגרת הקודש" in blob:
            cat, r = "ספרים", REBBE_ZAKEN
            if "שער היחוד" in blob: b = 'תניא — שער היחוד והאמונה'
            elif "אגרת התשובה" in blob: b = 'תניא — אגרת התשובה'
            elif "אגרת הקודש" in blob or "קונטרס אחרון" in blob: b = 'תניא — אגרת הקודש וקונטרס אחרון'
            else: b = 'תניא — לקוטי אמרים'
            if b == 'תניא — לקוטי אמרים' and "חינוך קטן" in blob:
                vol = "דף השער והקדמה"
            else:
                vol = clean_tanya_perek(f"{lit_vals} {title}") or "כללי"
                if b == 'תניא — אגרת הקודש וקונטרס אחרון' and vol.startswith("סימן "):
                    vol = "פרק " + vol[len("סימן "):]
            sec = "אוצר החסידות"
        elif "תורה אור" in subj_vals or "לקוטי תורה" in subj_vals or "תורה אור" in blob or "לקוטי תורה" in blob or "ליקוטי תורה" in blob:
            cat, r = "ספרים", REBBE_ZAKEN
            if "תורה אור" in blob and "לקוטי תורה" not in blob:
                b = "תורה אור"
                vol = PARSHA_TO_CHUMASH.get(parsha, "כללי") if parsha else ("חנוכה ופורים" if any(k in title for k in ["חנוכה", "פורים", "אסתר"]) else "כללי")
            else:
                b = "לקוטי תורה"
                if "שיר השירים" in blob or "אני לדודי" in title or "שחורה אני" in title or "להבין הטעם" in title:
                    vol = "שיר השירים"
                elif parsha in PARSHA_TO_CHUMASH and PARSHA_TO_CHUMASH[parsha] in ("ספר ויקרא", "ספר במדבר", "ספר דברים"):
                    vol = PARSHA_TO_CHUMASH[parsha]
                elif "אלול" in top_vals:
                    vol = "שיר השירים"
                elif parsha in HOLIDAY_TO_MONTH:
                    vol = "ימים טובים — מועדים"
                elif parsha in PARSHA_TO_CHUMASH:
                    b = "תורה אור"
                    vol = PARSHA_TO_CHUMASH[parsha]
                else:
                    vol = "כללי"
        elif "דרך מצותיך" in subj_vals or "דרך מצותיך" in blob or "דרך מצוותיך" in blob:
            cat, r, b = "ספרים", REBBE_ZZ, "דרך מצותיך"
            raw_dm = re.sub(r'דרך מצוו?תיך', '', lit_vals).strip()
            OZ_DM_MAP = [
                ("אחדות", "אחדות ה'"), ("מילה", "מילה"), ("ציצית", "ציצית"), ("עמלק", "זכירת ומחיית עמלק"),
                ("אמה העברי", "יעוד ופדיון אמה העבריה"), ("מצורע", "תגלחת המצורע"), ("האמנת", "האמנת אלקות"),
                ("שאור", "השבתת חמץ ואכילת מצה"), ("מצה", "השבתת חמץ ואכילת מצה"), ("עבד עברי", "דין עבד עברי"),
                ("מינוי מלך", "מינוי מלך"), ("אהבת ישראל", "אהבת ישראל"), ("תפלה", "שרש מצות התפלה"),
            ]
            vol = next((canon for k, canon in OZ_DM_MAP if k in blob), raw_dm or "מצוות ונושאים")
        elif 'תרס"ו' in blob or "תרס''ו" in blob or "תרסו" in blob:
            cat, r, b = "ספרים", REBBE_RASHAB, 'המשך תרס"ו'
            vol = stem
        elif 'תער"ב' in blob or "תער''ב" in blob or "תערב" in blob:
            cat, r, b = "ספרים", REBBE_RASHAB, 'המשך תער"ב'
            OZ_72_MAP = [
                ("אתם נצבים", "אתם נצבים"), ("ביום השמיני", "ביום השמיני עצרת"),
                ("ואלה שמות", 'ואלה שמות העת"ר - וידבר אלקים העת"ר'), ("וידבר אלקים", 'ואלה שמות העת"ר - וידבר אלקים העת"ר'),
                ("ויגש", 'ויגש - העת"ר'), ("ועתה ישראל", "ועתה ישראל"), ("יהודה אתה", 'יהודה אתה - העת"ר'),
                ("כי תבא", "כי תבא"), ("כי תצא", "כי תצא"), ("מצה זו", "מצה זו"), ("שופטים", "שופטים"),
            ]
            vol = next((canon for k, canon in OZ_72_MAP if k in blob), 'כללי')
            sec = vol
        elif "רש\"ב" in blob or any(y and 5640 <= y <= 5680 for y in [yn]):
            cat, r, b = "ספרים", REBBE_RASHAB, 'ספרי המאמרים וקונטרסים'
            yr = 'עת"ר' if (years and years[0] == 'תר"ע') else (years[0] if years else "")
            vol = f"ספר המאמרים {yr}" if yr else "מאמרים"
        elif 'ריי"צ' in blob or 'מהריי"צ' in blob or any(y and 5681 <= y <= 5709 for y in [yn]) or ("באתי לגני" in blob and yn == 5710):
            cat, r, b = "ספרים", REBBE_RAYYATZ, 'ספרי המאמרים וקונטרסים'
            vol = f"ספר המאמרים {years[0]}" if years else "מאמרים"
            if "באתי לגני" in blob and yn == 5710:
                sec = 'באתי לגני (תש"י)'
        elif "קונטרס" in subj_vals or "קונטרס" in blob:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "קונטרסים"
            vol = "קונטרס ענינה של תורת החסידות" if "ענינה" in blob else (lit_vals or "קונטרסים")
            sec = vol
        elif "הדרן" in blob:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "הדרנים"
            if "רמב" in blob:
                vol = 'הדרנים על הרמב"ם'
            elif "ש\"ס" in blob or "מסכת" in blob or "ברכות" in blob:
                vol = 'הדרנים על הש"ס'
            else:
                vol = "הדרנים"
        elif str(o["id"]) in {"8384", "8385"}:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "ספר השיחות"
            vol = 'ספר השיחות תשמ"ט'
            sec = "שבת הגדול, ערב י״א ניסן" if str(o["id"]) == "8384" else "ש״פ נצו״י, כ״ג אלול"
        elif "שיחות" in subj_vals or "לקוטי שיחות" in blob or "ליקוטי שיחות" in blob:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, "ליקוטי שיחות"
            vol = extract_ls_chelek_from_text(blob) or (lit_vals if "חלק" in lit_vals else "") or (PARSHA_TO_CHUMASH.get(parsha, "שיחות שונות") if parsha else "שיחות שונות")
        elif "פרשה ומועדים" in subj_vals and "מלוקט" not in blob:
            if parsha in HOLIDAY_TO_MONTH:
                cat, r, b, vol = "ענינא דיומא", "", HOLIDAY_TO_MONTH[parsha], parsha
            elif parsha in PARSHA_TO_CHUMASH:
                cat, r, b, vol = "פרשיות השבוע", "", PARSHA_TO_CHUMASH[parsha], parsha
            else:
                cat, r, b, vol = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", top_vals or "כללי"
        elif "נושאים בחסידות" in subj_vals:
            cat, r, b, vol = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", top_vals or "כללי"
        elif "מאמרים" in subj_vals or "מלוקט" in blob or "ספר המאמרים" in blob:
            cat, r, b = "ספרים", REBBE_LUBAVITCH, 'ספר המאמרים מלוקט'
            m_hk = re.search(r'(חלק\s+[א-ו][\'\u05f3]?)', lit_vals)
            if m_hk:
                hk = m_hk.group(1) if m_hk.group(1).endswith(("'", "\u05f3")) else m_hk.group(1) + "'"
                vol = f'מלוקט (מהדורת קה"ת) — {hk}'
            elif parsha in HOLIDAY_TO_MONTH:
                vol = "לפי מועדי השנה"
            elif parsha in PARSHA_TO_CHUMASH:
                vol = PARSHA_TO_CHUMASH[parsha]
            else:
                vol = "מאמרים מלוקטים — כללי"
        elif parsha in HOLIDAY_TO_MONTH:
            cat, r, b, vol = "ענינא דיומא", "", HOLIDAY_TO_MONTH[parsha], parsha
        elif parsha in PARSHA_TO_CHUMASH:
            cat, r, b, vol = "פרשיות השבוע", "", PARSHA_TO_CHUMASH[parsha], parsha
        else:
            cat, r, b, vol = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", top_vals or years[0] if (top_vals or years) else "כללי"

        dur = 0
        if o.get("length"):
            pts = [int(x) for x in o["length"].split(":") if x.isdigit()]
            if len(pts) == 2: dur = pts[0]*60 + pts[1]
            elif len(pts) == 3: dur = pts[0]*3600 + pts[1]*60 + pts[2]
        pdf = o.get("attachment") or ""
        unified.append({
            "id": f"oz_{o['id']}", "t": title,
            "cat": cat, "r": r, "b": b, "v": vol, "sec": sec,
            "ser": "אוצר החסידות", "ts": "", "gid": f"oz_{cat}_{b}_{stem}", "ord": extract_part_order(title),
            "sub": lit_vals or o.get("courtesy") or "אוצר החסידות",
            "l": langs, "f": ["audio", "pdf"] if pdf else ["audio"],
            "y": years, "yn": yn, "decs": decs, "loc": ("בארא פארק" if "בארא פארק" in (o.get("courtesy") or "") else ""), "p": parsha, "d": dur, "src": "otzer",
            "au": o.get("src", ""), "pd": pdf,
            "pg": "https://otzerhachassidus.com/%D7%9E%D7%92%D7%99%D7%93%D7%A9%D7%99%D7%A2%D7%95%D7%A8/%D7%94%D7%A8%D7%91-%D7%99%D7%95%D7%90%D7%9C-%D7%9B%D7%94%D7%9F/",
        })

    # --------------------------------------------------------------------------
    # 8. HEBREWBOOKS PRINTED SEFORIM & ANASH TORAH ARCHIVES (PDF)
    # --------------------------------------------------------------------------
    printed_seforim = [
        ("hb_54885", "שער היחוד והאמונה משיעורי הרב יואל כהן", "ספרי עיון וחסידות", "שער היחוד והאמונה", "סיכומי שיעורי ר' יואל כהן על שער היחוד והאמונה בתניא", [], 0, "https://hebrewbooks.org/54885", "hebrewbooks"),
        ("hb_30546", "ספר הערכים — חב\"ד חלק א' (תשל\"א)", "ספר הערכים — חב\"ד", "חלק א' (תשל\"א)", "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן", ['תשל"א'], 5731, "https://hebrewbooks.org/30546", "hebrewbooks"),
        ("hb_30545", "ספר הערכים — חב\"ד חלק ב' (תשל\"ג)", "ספר הערכים — חב\"ד", "חלק ב' (תשל\"ג)", "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן", ['תשל"ג'], 5733, "https://hebrewbooks.org/30545", "hebrewbooks"),
        ("hb_30575", "ספר הערכים — חב\"ד חלק ג' (תשל\"ה)", "ספר הערכים — חב\"ד", "חלק ג' (תשל\"ה)", "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן", ['תשל"ה'], 5735, "https://hebrewbooks.org/30575", "hebrewbooks"),
        ("hb_58852", "ספר הערכים — חב\"ד חלק ח'", "ספר הערכים — חב\"ד", "חלק ח'", "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן", [], 0, "https://hebrewbooks.org/58852", "hebrewbooks"),
        ("hb_60795", "ספר הערכים — חב\"ד חלק ט'", "ספר הערכים — חב\"ד", "חלק ט'", "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן", [], 0, "https://hebrewbooks.org/60795", "hebrewbooks"),
        ("hb_31639", "מחשבת החסידות — חלק א'", "ספרי עיון וחסידות", "מחשבת החסידות א'", "ביאורים יסודיים בתורת החסידות מאת הרב יואל כהן", [], 0, "https://hebrewbooks.org/31639", "hebrewbooks"),
        ("anash_yoman_1", "יומן החוזר — חלק א' (יומני ר' יואל כהן)", "יומנים ורשימות ב-PDF", "יומן החוזר א'", "רשימות ויומני הגה\"ח ר' יואל כהן מחצרו של הרבי — חלק א'", [], 0, "https://files.anash.org/uploads/2021/01/%D7%99%D7%95%D7%9E%D7%9F-%D7%94%D7%97%D7%95%D7%96%D7%A8-%D7%90.pdf", "gdrive"),
        ("anash_yoman_2", "יומן החוזר — חלק ב' (יומני ר' יואל כהן)", "יומנים ורשימות ב-PDF", "יומן החוזר ב'", "רשימות ויומני הגה\"ח ר' יואל כהן מחצרו של הרבי — חלק ב'", [], 0, "https://files.anash.org/uploads/2021/03/%D7%99%D7%95%D7%9E%D7%9F-%D7%94%D7%97%D7%95%D7%96%D7%A8-%D7%97%D7%9C%D7%A7-%D7%91.pdf", "gdrive"),
        ("anash_yoman_3", "יומן החוזר — חלק ג' (יומני ר' יואל כהן)", "יומנים ורשימות ב-PDF", "יומן החוזר ג'", "רשימות ויומני הגה\"ח ר' יואל כהן מחצרו של הרבי — חלק ג'", [], 0, "https://files.anash.org/uploads/2022/08/%D7%99%D7%95%D7%9E%D7%9F-%D7%94%D7%97%D7%95%D7%96%D7%A8-%D7%97%D7%9C%D7%A7-%D7%92.pdf", "gdrive"),
    ]
    printed_ord_map = {"א": 10, "ב": 20, "ג": 30, "ד": 40, "ה": 50, "ו": 60, "ז": 70, "ח": 80, "ט": 90}
    for hid, title, vol, sec, sub, yrs, yn, url, src_name in printed_seforim:
        decs = [year_to_decade(yn)] if yn else []
        vol_let_m = re.search(r"חלק\s+([א-ת])", sec)
        p_ord = printed_ord_map.get(vol_let_m.group(1), 10) if vol_let_m else 10
        unified.append({
            "id": hid, "t": title,
            "cat": "ספרים וכתבים (PDF)", "r": "", "b": "ספרי ר' יואל (HebrewBooks)" if src_name == "hebrewbooks" else "יומנים ורשימות (PDF)",
            "v": vol, "sec": sec, "ser": vol, "ts": "", "gid": f"hb_{vol}", "ord": p_ord,
            "sub": sub, "l": ["he"], "f": ["pdf"], "y": yrs, "yn": yn, "decs": decs, "p": "", "d": 0,
            "src": src_name, "pd": url, "pg": url,
        })

    # --------------------------------------------------------------------------
    # 9. USER GOOGLE DRIVE (4,495+ deduplicated files mapped cleanly!)
    # --------------------------------------------------------------------------
    gd_path = os.path.join(CACHE_DIR, "user_gdrive.json")
    if os.path.exists(gd_path):
        gd_files = json.load(open(gd_path, encoding="utf-8"))
        folder_names_map = {}
        for f in gd_files:
            raw_title = f.get("title", "")
            low = raw_title.lower().strip()
            href_low = (f.get("href") or "").lower()
            if any(j in low for j in ["thumbs.db", "folder.jpg", "albumart", "desktop.ini", "copy folder log", ".lnk", ".tmp", ".db", ".ini", ".jpg"]):
                continue
            is_google_doc = "docs.google.com/document/d/" in href_low
            ext = low.rsplit(".", 1)[-1] if "." in low else ""
            if not is_google_doc and ext not in ("mp3", "wma", "m4a", "wmv", "pdf", "doc", "docx", "txt") and not low.endswith(")"):
                continue
            key = ("/".join(f["path"]), re.sub(r'(?:\.(?:wma|wav|mp3|m4a))+$', '', low))
            folder_names_map.setdefault(key, []).append((ext, low, f))

        dedup_gd = []
        for key, variants in folder_names_map.items():
            if len(variants) == 1:
                dedup_gd.append(variants[0][2])
            else:
                variants.sort(key=lambda v: (0 if v[0] == "mp3" and v[1].count(".mp3") == 1 else (1 if v[0] == "mp3" else 2), len(v[1])))
                dedup_gd.append(variants[0][2])

        for f in dedup_gd:
            raw_title = f["title"]
            clean_name = re.sub(r'(?:\.(?:wma|wav|mp3|m4a))+$', '', raw_title, flags=re.I)
            path = f.get("path", [])
            top = path[0] if path else ""
            sub_str = " › ".join(path[1:]) if len(path) > 1 else top
            blob = " ".join(path) + " " + clean_name
            low_blob = blob.lower()
            is_google_doc = "docs.google.com/document/d/" in (f.get("href") or "").lower()
            ext = raw_title.lower().rsplit(".", 1)[-1] if "." in raw_title else ""
            is_doc = is_google_doc or ext in ("pdf", "doc", "docx", "txt")
            is_vid = (not is_google_doc) and ext in ("wmv", "mp4")
            if ext == "wma":
                sub_str = f"{sub_str} (קובץ WMA להורדה)"
            name_years, name_yn, name_decs = extract_years(clean_name)
            if name_years:
                years, yn, decs = name_years, name_yn, name_decs
            else:
                years, yn, decs = extract_years(blob)
            parsha = detect_parsha_or_holiday(blob)

            norm_blob_lang = low_blob.replace("''", '"').translate(YEAR_QUOTE_TRANS)
            langs = []
            if any(k in norm_blob_lang for k in ["hebrew", "עברית", "ivrit", 'לה"ק', "להק", "לשון הקודש", 'לשה"ק']) or (is_doc and any("\u0590" <= c <= "\u05FF" for c in raw_title)):
                langs.append("he")
            if any(k in norm_blob_lang for k in ["yiddish", "yidish", "אידיש", "יידיש"]):
                langs.append("yi")

            cat, r, b, vol, sec, ts = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", "שונות", clean_name, ""
            ser = f"Google Drive: {path[-1]}" if path else "Google Drive"
            gid_key = f"gd_dir_{'/'.join(path)}"
            ord_n = extract_part_order(clean_name)

            doc_title_override = ""
            if f["id"] == "1087zR_Xj05ir_tvvwk0xJGSxDZBPJQW8ZX94v87Elfw":
                doc_title_override = 'וידעת מאסקאווא (תרנ"ז) — הערות'
            elif f["id"] == "0B7BtXyKG9O_rZWpJUEgxeWotenc" or "maenechacham" in clean_name.lower():
                doc_title_override = 'קונטרס מענה חכם — 01.08'
                langs = ["he"]
            if is_doc:
                cat = "ספרים וכתבים (PDF)"
                if "chazora" in low_blob:
                    b, vol, sec = "רישומי חזרות (Google Drive)", "רישומי חזרות (Chazora Notes)", doc_title_override or clean_name
                else:
                    b, vol, sec = "כתבים ומסמכים (Google Drive)", "כתבים ומסמכים (010-Text)", doc_title_override or clean_name
                gid_key = f"gd_doc_{f['id']}"
            elif top == "001-alter rebbe":
                cat, r = "ספרים", REBBE_ZAKEN
                p1 = (path[1] if len(path) > 1 else "").lower()
                if "likutei torah" in p1:
                    b = 'לקוטי תורה'
                    raw_m = (path[2] if len(path) > 2 else "").lower()
                    if "ani lidodi" in raw_m: vol, sec = "שיר השירים", "אני לדודי"
                    elif "atam nitzavi" in raw_m: vol, sec = "ספר דברים", "אתם נצבים"
                    elif "ushavtem" in raw_m: vol, sec = "ימים טובים — מועדים", "ושאבתם מים בששון"
                    elif "sos osis" in raw_m: vol, sec = "ימים טובים — מועדים", "שוש אשיש"
                    elif "shchora" in raw_m: vol, sec = "שיר השירים", "שחורה אני"
                    else: vol, sec = "ימים טובים — מועדים", path[2] if len(path) > 2 else clean_name
                else:
                    if "shaar hayichud" in p1: b = 'תניא — שער היחוד והאמונה'
                    elif "igeres hatishuva" in p1: b = 'תניא — אגרת התשובה'
                    elif "igeres hakodesh" in p1: b = 'תניא — אגרת הקודש וקונטרס אחרון'
                    else: b = 'תניא — לקוטי אמרים'
                    series_dir = path[2] if len(path) > 2 else "כללי"
                    ts = f"Drive {series_dir}"
                    if "[009]" in series_dir:
                        vol = "כל הפרקים (תניא בעברית 1–35)"
                        langs = ["he"]
                    elif "[001]PHONE" in series_dir:
                        vol = "שיעורים לפי פרשיות"
                    else:
                        m_ch = re.match(r'^0*(\d{1,2})(?:[ab\s-]|$)', clean_name, re.I)
                        if m_ch and 1 <= int(m_ch.group(1)) <= 53:
                            perek_heb = num_to_heb_letters(int(m_ch.group(1))).rstrip("'")
                            vol = f"פרק {perek_heb}"
                        elif "hakdama" in clean_name.lower() or "chnuch" in clean_name.lower():
                            vol = "דף השער והקדמה"
                        else:
                            vol = "פרקים שונים"
                    sec = ts
                    ser = f"{ts} › {path[3]}" if len(path) > 3 else ts
                    gid_key = f"gd_tn_{'/'.join(path)}_{vol}"
            elif top == "002-Tzemach tzedek":
                cat, r, b = "ספרים", REBBE_ZZ, 'דרך מצותיך'
                raw_mz = (path[1] if len(path) > 1 else "").lower()
                vol = GD_TZ_MITZVA_MAP.get(raw_mz, path[1] if len(path) > 1 else "כללי")
                sec = vol
                ser = f"Google Drive: {path[-1]}" if len(path) > 2 else "Google Drive"
            elif top == "003-Rebbe rashab":
                cat, r = "ספרים", REBBE_RASHAB
                p1 = path[1] if len(path) > 1 else ""
                if p1 == "5666":
                    b = 'המשך תרס"ו'
                    p2 = path[2] if len(path) > 2 else ""
                    vol = next((heb for prefix, heb in GD_RASHAB_66_MAP.items() if p2.startswith(prefix)), p2 or "כללי")
                    sec = path[3] if len(path) > 3 else vol
                    ser = f"Google Drive: {path[-1]}"
                    if p2.startswith("019-024") and len(path) >= 4 and path[3].startswith("019-024 Hachodesh [2]"):
                        ma_sub = path[4] if len(path) > 4 else ""
                        m_sub = re.match(r'^0*(\d+)', ma_sub)
                        if ord_n == 0:
                            m_end = re.search(r'(\d+)\s*$', clean_name)
                            if m_end: ord_n = int(m_end.group(1)) * 10
                        ord_n = (int(m_sub.group(1)) if m_sub else 0) * 10000 + ord_n
                        gid_key = "gd_dir_003-Rebbe rashab/5666/019-024 Hemshech Hachodesh/019-024 Hachodesh [2]"
                        ser = f"Google Drive: {path[3]}"
                    elif p2.startswith("053-56 Bshoah") and len(path) >= 4 and path[3] in ("001", "002"):
                        ma_sub = path[4] if len(path) > 4 else ""
                        m_sub = re.match(r'^0*(\d+)', ma_sub)
                        if ord_n == 0:
                            m_lead = re.match(r'^0*(\d+)\s*([ab])?', clean_name, re.I)
                            if m_lead:
                                ord_n = int(m_lead.group(1)) * 10 + {'a': 0, 'b': 1}.get((m_lead.group(2) or '').lower(), 0)
                        ord_n = (int(m_sub.group(1)) if m_sub else 0) * 10000 + ord_n
                        gid_key = f"gd_dir_003-Rebbe rashab/5666/{p2}/{path[3]}"
                        ser = f"Google Drive: {p2} [{path[3]}]"
                elif p1 == "5672":
                    b = 'המשך תער"ב'
                    p2 = path[2] if len(path) > 2 else ""
                    if "49-88" in p2: vol, sec = 'סימנים מ"ט–פ"ח', f'מאמרי סוף תער"ב ({p2})'
                    elif "384-399" in p2: vol, sec = 'סימנים שפ"ד–שצ"ט', "384-399 (Drive)"
                    elif "109" in p2: vol, sec = "מצה זו", "מאמר ק\"ט — מצה זו"
                    else: vol, sec = p2 or "כללי", p2 or clean_name
                    ser = f"Google Drive: {path[-1]}"
                else:
                    b = 'ספרי המאמרים וקונטרסים'
                    ymap = {"5657": 'ספר המאמרים תרנ"ז', "5659": 'ספר המאמרים תרנ"ט', "5665": 'ספר המאמרים תרס"ה', "5669": 'ספר המאמרים תרס"ט', "5679": 'ספר המאמרים עטר"ת'}
                    vol = ymap.get(p1, years[0] if years else (p1 or "מאמרים"))
                    sec = path[2] if len(path) > 2 else vol
                    ser = f"Google Drive: {path[-1]}"
                    if p1 == "5665" and len(path) >= 3 and "5665 [003] Shavuos" in path[2]:
                        ma_sub = path[3] if len(path) > 3 else ""
                        m_sub = re.match(r'^0*(\d+)', ma_sub)
                        if ord_n == 0:
                            m_lead = re.match(r'^0*(\d+)\s+[א-ת]', clean_name)
                            if m_lead: ord_n = int(m_lead.group(1)) * 10
                        ord_n = (int(m_sub.group(1)) if m_sub else 0) * 10000 + ord_n
                        gid_key = f"gd_dir_003-Rebbe rashab/5665/{path[2]}"
                        ser = f"Google Drive: {path[2]}"
            elif top == "004-Friediker Rebbe":
                cat, r, b = "ספרים", REBBE_RAYYATZ, 'ספרי המאמרים וקונטרסים'
                p1 = path[1] if len(path) > 1 else ""
                if "5686" in p1:
                    vol, sec = 'ספר המאמרים תרפ"ו', "שובה ישראל"
                elif "5703" in p1:
                    vol, sec = 'ספר המאמרים תש"ג', "מאמרי תש\"ג"
                elif "5708" in p1:
                    vol = 'ספר המאמרים תש"ח'
                    p2 = (path[2] if len(path) > 2 else "").lower()
                    if "ki minase" in p2: sec = "כי מנסה"
                    elif "tzena" in p2: sec = "צאינה וראינה - אנכי הוי' אלקיך"
                    elif "vayach" in p2: sec = "ויחלום"
                    elif "tishray" in p2: sec = 'תשרי תש"ח'
                    else: sec = path[2] if len(path) > 2 else vol
                else:
                    vol, sec = "כללי", clean_name
                ser = f"Google Drive: {path[-1]}"
            elif top == "005-Rebbe":
                cat, r = "ספרים", REBBE_LUBAVITCH
                p1 = (path[1] if len(path) > 1 else "").lower()
                if p1 in ("melukot", "kuntrasim"):
                    b = 'ספר המאמרים מלוקט'
                    p2 = path[2] if len(path) > 2 else ""
                    m_vol = re.search(r'(\d)', p2)
                    vol_heb = num_to_heb_letters(int(m_vol.group(1))) if m_vol else ""
                    vol = f"מלוקט (מהדורת קה\"ת) — חלק {vol_heb}" if vol_heb else "ספר המאמרים מלוקט (Drive)"
                    if len(path) > 3:
                        sec = translate_maamar_name(path[3], years)
                        ser = f"Google Drive: {path[-1]}"
                    else:
                        # Files directly inside (Milukat 4-Ligirsa) etc.: keep whole Ligirsa folder as one series, while indexing sec per maamar
                        lig_stem = re.sub(r'^\d+(?:-\d+)?[-\s]*(?:[AB]\b[-\s]*|(?:\d+\s*-\s*)?[AB]\b[-\s]*|\d+[-\s]+)', '', clean_name, flags=re.I)
                        sec = translate_maamar_name(lig_stem, years)
                        ser = f"Google Drive: {p2}"
                        gid_key = f"gd_lig_{p2}"
                        m_lig_ord = re.match(r'^0*(\d+)(?:-(\d+))?\s*[-_]?\s*([ab])?(?:\b|\s|[-_])', clean_name, re.I)
                        if m_lig_ord:
                            ord_n = int(m_lig_ord.group(1)) * 1000 + int(m_lig_ord.group(2) or 0) * 10 + {'a': 0, 'b': 1}.get((m_lig_ord.group(3) or '').lower(), 0)
                elif p1 == "bilty muga":
                    b = 'מאמרים (בלתי מוגה ותורת מנחם)'
                    vol = "מאמרים בלתי מוגה"
                    sec = translate_maamar_name(path[2] if len(path) > 2 else clean_name, years)
                    ser = f"Google Drive: {path[-1]}"
                elif p1 == "hadranim":
                    b = 'הדרנים'
                    p2 = path[2] if len(path) > 2 else ""
                    if "rambam" in p2.lower():
                        vol = 'הדרנים על הרמב"ם'
                        if "5735" in p2:
                            sec = 'הדרן על הרמב"ם (תשל"ה)'
                            ser = 'הדרן על הרמב"ם (תשל"ה) — Google Drive'
                            gid_key = "gd_hdr_rambam_5735"
                            m_hn = re.match(r'^0*(\d+)', p2)
                            if m_hn: ord_n = int(m_hn.group(1)) * 10
                        else:
                            sec = p2 or clean_name
                            ser = f"Google Drive: {p2}"
                    elif "brochos" in p2.lower():
                        vol, sec, ser = 'הדרנים על הש"ס', p2, f"Google Drive: {p2}"
                    elif "5746" in p2:
                        vol, sec, ser = 'הדרנים — תשמ"ו', p2, f"Google Drive: {p2}"
                    else:
                        vol, sec, ser = "הדרנים", (p2 or clean_name), f"Google Drive: {p2}"
                elif p1 == "rshimois":
                    b = 'רשימות'
                    vol = "רשימות"
                    raw_rsh = path[2] if len(path) > 2 else clean_name
                    m_kr = re.search(r'kuntris[-\s]*(\d+)', raw_rsh, re.I)
                    if m_kr:
                        kr_n = int(m_kr.group(1))
                        sec = f"קונטרס רשימות — חוברת {num_to_heb_letters(kr_n)}"
                        ord_n = kr_n * 10
                    else:
                        sec = raw_rsh
                    ser = f"Google Drive: {sec}"
                else:
                    # sichois
                    p2 = path[2] if len(path) > 2 else ""
                    if "inayana shel" in p2.lower():
                        b, vol, sec = 'קונטרסים', 'קונטרס ענינה של תורת החסידות', 'קונטרס ענינה של תורת החסידות'
                        ser = f"Google Drive: {path[-1]}"
                    elif "kuntres" in p2.lower():
                        b = 'קונטרסים'
                        vol = "קונטרס בית רבינו שבבבל" if "beis rabynu" in p2.lower() else 'קונטרס תורה שבעל פה'
                        sec = vol
                        ser = f"Google Drive: {p2}"
                    else:
                        b = 'ליקוטי שיחות'
                        m_ls = re.search(r'(?:lkus|vol\.?|לקוש\s*ח?)[-\s]*(\d+|[א-ת]{1,2})', blob, re.I)
                        if m_ls:
                            val = m_ls.group(1)
                            vol = normalize_ls_chelek(num_to_heb_letters(int(val)) if val.isdigit() else val)
                        else:
                            vol = "שיחות לפי פרשה / מועד"
                        sec = parsha if parsha else p2 or clean_name
                        ser = f"Google Drive: {path[-1]}"
            elif top == "006-chzoroh":
                cat, b = "חזרות על התוועדויות הרבי", "חזרות על התוועדויות הרבי"
                p1 = path[1] if len(path) > 1 else ""
                if p1.lower() == "other":
                    yr_str = "שנים שונות"
                else:
                    yr_str = num_to_hebrew_year(int(p1)) if p1.isdigit() else (years[0] if years else p1 or "שנים שונות")
                vol = yr_str
                # Group A/B sides of the same Chazara tape (e.g. '1.wav' & '1 b.wav')
                tape_stem = re.sub(r'(?:[\s_-]+[ab]|_side_[ab]|\s*\([ab]\))$', '', clean_name, flags=re.I).strip()
                sec = f"{vol} — {parsha or tape_stem}"
                ser = f"Google Drive חזרות {vol}"
                gid_key = f"gd_chz_{'/'.join(path)}_{tape_stem.lower()}"
            elif top == "008-speeches":
                p1 = (path[1] if len(path) > 1 else "").lower()
                low_fn = clean_name.lower()
                if "bimishnas" in p1:
                    cat, b, vol, sec = "סוגיות בחסידות", "במשנת רבינו", "שיעורי במשנת רבינו", "סדרת במשנת רבינו (115 שיעורים)"
                    ser = "סדרת במשנת רבינו (Google Drive)"
                    m_bm = re.match(r'^0*(\d+)', clean_name)
                    if m_bm: ord_n = int(m_bm.group(1)) * 10
                elif "musogim" in p1:
                    cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "מושגים בחסידות", clean_name
                    ser = "מושגים בחסידות (Google Drive)"
                elif "parshos" in p1 or (parsha and parsha in PARSHA_TO_CHUMASH):
                    par_name = parsha or "כללי"
                    cat, b, vol = "פרשיות השבוע", PARSHA_TO_CHUMASH.get(parsha, "פרשיות כללי"), par_name
                    sec = f"שיעורים על פרשת {par_name}" if parsha else clean_name
                    ser = "פרשת השבוע (Google Drive)"
                    gid_key = f"gd_par_{par_name}_{path[1] if len(path) > 1 else ''}"
                elif "igeres" in low_fn:
                    cat, r, b, vol, sec = "ספרים", REBBE_ZAKEN, 'תניא — אגרת התשובה', "כללי", "אגרת התשובה"
                elif "siyum" in p1 or "rambam" in low_fn:
                    cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "סיום הרמב\"ם", "סיום הרמב\"ם (טורונטו)"
                elif "taammei" in p1 or "taamaei" in low_fn:
                    cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "טעמי המצוות", "טעמי המצוות"
                elif "kinus" in p1 or "kinus hashluchim" in low_fn or "shlichus" in low_fn:
                    cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "כינוס השלוחים וענייני שליחות", clean_name
                elif "logical of existence" in low_fn:
                    cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", "אמונת ה' וקיום המצוות", clean_name
                elif parsha and parsha in HOLIDAY_TO_MONTH:
                    cat = "ענינא דיומא"
                    b = HOLIDAY_TO_MONTH[parsha]
                    vol = parsha
                    sec = clean_name
                elif "after simchas torah" in p1 or "v_yaakov" in low_fn:
                    cat, b, vol, sec = "ענינא דיומא", "תשרי", "סוכות ושמיני עצרת", "ויעקב הלך לדרכו"
                elif any(k in p1 for k in ["adar", "chanukah", "pesach", "lag", "cheshvan", "menachem", "achroin", "simchas", "shevat", "shavuos", "tammuz", "rosh", "sivan", "nisan", "av"]):
                    cat = "ענינא דיומא"
                    if "adar" in p1: b, vol = "אדר", "ז' אדר" if "7 adar" in low_fn else "חודש אדר"
                    elif "cheshvan" in p1: b, vol = "חשון", "חודש חשון"
                    elif "chanukah" in p1: b, vol = "כסלו", "חנוכה"
                    elif "shevat" in p1: b, vol = "שבט", "חודש שבט"
                    elif any(k in p1 for k in ["pesach", "achroin", "nisan"]): b, vol = "ניסן", "אחרון של פסח" if "achr" in p1 else ("פסח" if "pesach" in p1 else 'י"א ניסן')
                    elif "sivan" in p1 or "shavuos" in p1: b, vol = "סיון", "שבועות וחודש סיון"
                    elif "tammuz" in p1: b, vol = "תמוז", "ימי תמוז"
                    else: b, vol = "אב", "כ' מנחם אב" if "20" in low_fn or "chaf" in p1 else "חודש אב"
                    sec = clean_name
                elif "10 kislev" in low_fn:
                    cat, b, vol, sec = "ענינא דיומא", "כסלו", "י' כסלו", "י' כסלו"
                elif low_fn == "elul":
                    cat, b, vol, sec = "ענינא דיומא", "אלול", "חודש אלול", "חודש אלול"
                elif "shabbos mevorchim nissan" in low_fn:
                    cat, b, vol, sec = "ענינא דיומא", "ניסן", "שבת מברכים ניסן", clean_name
                elif "shabbos mevorchim sivan" in low_fn or "12 sivan" in low_fn:
                    cat, b, vol, sec = "ענינא דיומא", "סיון", "שבועות וחודש סיון", clean_name
                elif "hachozrim" in p1:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", "זכרונות חוזרים", "זכרונות חוזרים"
                elif "pigishah" in p1:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", "שיחות וזכרונות", clean_name
                elif "nitul" in low_fn:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", "סיפורי חסידים וזכרונות", clean_name
                elif "texes" in p1 or "yuston" in low_fn:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", 'יוסטון — תשנ"ה', "יוסטון (תשנ\"ה)"
                elif "vthh" in p1 or "tishray" in p1:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", 'תשרי תשס"ט (ועד התלמידים)', "כינוס תשרי תשס\"ט"
                elif "shonos" in p1 or "5765" in low_fn or "yom iuyn" in low_fn:
                    cat, b, vol, sec = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות", 'כינוסים וימי עיון (תשס"ה)', clean_name
                else:
                    cat, b = "התוועדויות חסידים וזיכרונות", "התוועדויות חסידים וזיכרונות"
                    vol = years[0] if years else "התוועדויות ושיחות"
                    sec = clean_name
            elif top == "009-Nosim BiYahdus":
                cat, b = "סוגיות בחסידות", "מושגים וסוגיות בחסידות"
                raw_tp = (path[1] if len(path) > 1 else "").lower()
                vol = {"13 ikrim": 'י"ג עיקרים', "achdus hashem": "אחדות ה'", "yisroel": "ישראל"}.get(raw_tp, path[1] if len(path) > 1 else "כללי")
                sec = vol
                ser = f"{vol} (Google Drive)"
                m_nb = re.search(r'(\d+)$', clean_name)
                if m_nb: ord_n = int(m_nb.group(1)) * 10
            elif top == "012-Nigunim":
                cat, b, vol, sec = "ניגונים", "ניגוני חב\"ד (Google Drive)", "ניגונים", clean_name
            else:
                cat, b, vol, sec = "סוגיות בחסידות", "מושגים וסוגיות בחסידות", top or "שונות", clean_name

            GD_MUSOGIM_HEB = {
                "1 yisoday hachasidus b": "יסודות החסידות — חלק ב'",
                "chidus hachasiduss a": "חידוש החסידות (ענינה של תורת החסידות) — חלק א'",
                "chidus hachasiduss b": "חידוש החסידות (ענינה של תורת החסידות) — חלק ב'",
                "choyvas haodam baolmoi a": "חובת האדם בעולמו — חלק א'",
                "choyvas haodam baolmoi  b": "חובת האדם בעולמו — חלק ב'",
                "chukim umishptim a": "חוקים ומשפטים — חלק א'",
                "chukim umishptim b": "חוקים ומשפטים — חלק ב'",
                "emunas hashem  b": "אמונת ה' — חלק ב'",
                "kal yehudey bietzem tal' hbast a 1": "כל יהודי בעצם תלמיד הבעש\"ט — חלק א'",
                "kal yehudey bietzem tal' hbast  b 1": "כל יהודי בעצם תלמיד הבעש\"ט — חלק ב'",
                "yichuda iloah a": "ייחודא עילאה — חלק א'",
                "yichuda iloah b": "ייחודא עילאה — חלק ב'",
            }
            ctx_label = path[-1] if path else ""
            musogim_heb = GD_MUSOGIM_HEB.get(clean_name.strip().lower(), "")
            if doc_title_override:
                disp_title = doc_title_override
            elif "chazora" in low_blob and ext == "txt" and years:
                disp_title = f"רישום חזרות — ה'{years[0]}"
            elif clean_name.lower() == "new text document.txt":
                yr_doc = num_to_hebrew_year(int(path[1])) if len(path) > 1 and path[1].isdigit() else (path[1] if len(path) > 1 else "")
                disp_title = f"רשימת וציוני חזרות — {yr_doc}" if yr_doc else "רשימת וציוני חזרות"
            elif musogim_heb:
                disp_title = musogim_heb
            elif len(re.sub(r'\s+', ' ', clean_name).strip()) <= 14 or re.match(r'^[\d\sA-Ba-b_-]+$', clean_name):
                disp_title = f"{ctx_label} — {clean_name}" if ctx_label else clean_name
            else:
                disp_title = clean_name

            if is_google_doc:
                preview_url = f"https://docs.google.com/document/d/{f['id']}/preview"
                dl_url = f"https://docs.google.com/document/d/{f['id']}/export?format=pdf"
                view_url = f.get("href") or f"https://docs.google.com/document/d/{f['id']}/edit"
            else:
                rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
                rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
                preview_url = f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}"
                dl_url = f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}"
                view_url = f.get("href") or f"https://drive.google.com/file/d/{f['id']}/view{rk_q}"

            unified.append({
                "id": f"gd_{f['id']}", "t": disp_title,
                "cat": cat, "r": r, "b": b, "v": vol, "sec": sec, "ser": ser, "ts": ts,
                "gid": gid_key, "ord": ord_n,
                "sub": f"Drive: {sub_str}", "l": langs,
                "f": ["pdf"] if is_doc else (["video"] if is_vid else ["audio"]),
                "y": years, "yn": yn, "decs": decs, "p": parsha, "d": 0, "src": "gdrive",
                "pd": preview_url if is_doc else "",
                "dr": preview_url if (not is_doc) else "",
                "dl": dl_url, "pg": view_url,
            })

    # --------------------------------------------------------------------------
    # 10. EXTRA PUBLIC GOOGLE DRIVE ARCHIVES (Biurim PDFs & Farbrengen Recordings)
    # --------------------------------------------------------------------------
    extra_gd_path = os.path.join(CACHE_DIR, "extra_gdrive.json")
    if os.path.exists(extra_gd_path):
        extra_gd = json.load(open(extra_gd_path, encoding="utf-8"))
        seen_ids_gd = {x["id"] for x in unified}
        month_prefix_map = [
            ("תשרי", "תשרי"), ("חשוון", "חשון"), ("חשון", "חשון"), ("כסלו", "כסלו"),
            ("טבת", "טבת"), ("שבט", "שבט"), ("אדר", "אדר"), ("ניסן", "ניסן"),
            ("אייר", "אייר"), ("סיון", "סיון"), ("תמוז", "תמוז"), ("אב", "אב"), ("אלול", "אלול"),
        ]
        heb_letter_ord = {
            "א": 1, "ב": 2, "ג": 3, "ד": 4, "ה": 5, "ו": 6, "ז": 7, "ח": 8, "ט": 9, "י": 10,
            "יא": 11, "יב": 12, "יג": 13, "יד": 14, "טו": 15, "טז": 16, "יז": 17, "יח": 18, "יט": 19,
            "כ": 20, "כא": 21, "כב": 22, "כג": 23, "כד": 24, "כה": 25,
        }
        farb_short_yr = {
            "לו": ('תשל"ו', 5736), "מו": ('תשמ"ו', 5746), "מה": ('תשמ"ה', 5745), "מט": ('תשמ"ט', 5749),
            "מג": ('תשמ"ג', 5743), "מד": ('תשמ"ד', 5744), "מז": ('תשמ"ז', 5747),
            "סג": ('תשס"ג', 5763), "סה": ('תשס"ה', 5765), "סו": ('תשס"ו', 5766),
            "סז": ('תשס"ז', 5767), "סח": ('תשס"ח', 5768), "עג": ('תשע"ג', 5773), "עא": ('תשע"א', 5771),
        }

        # A. 1wLhPGcsilz8aaCja5rg1L3ntlVGyC8GR ("ביאורי ר' יואל") -> 4 Tanya Biurim PDFs
        biurim_folder = extra_gd.get("1wLhPGcsilz8aaCja5rg1L3ntlVGyC8GR") or {}
        for f in biurim_folder.get("files", []):
            item_id = f"gd_{f['id']}"
            if item_id in seen_ids_gd:
                continue
            seen_ids_gd.add(item_id)
            raw_t = f["title"]
            clean_name = re.sub(r'\.pdf$', '', raw_t, flags=re.I).strip()
            gid_key = "gd_biurim_tanya_pninim" if "פנינים" in clean_name else f"gd_biurim_{clean_name}"
            ord_n = 10 if clean_name.endswith("א") else (20 if clean_name.endswith("ב") else 0)
            rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
            rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
            unified.append({
                "id": item_id,
                "t": clean_name,
                "cat": "ספרים וכתבים (PDF)",
                "r": "",
                "b": "ביאורי ר' יואל על התניא (PDF)",
                "v": "ביאורים ופנינים על התניא",
                "sec": "תניא — ליקוטי אמרים, שער היחוד ואגרת התשובה" if "פנינים" in clean_name else clean_name,
                "ser": "ביאורי ר' יואל על התניא (Google Drive PDF)",
                "ts": "",
                "gid": gid_key,
                "ord": ord_n,
                "sub": "תיקיית ביאורי ר' יואל (PDF)",
                "l": ["he"],
                "f": ["pdf"],
                "y": [], "yn": None, "decs": [], "p": "", "d": 0, "src": "gdrive",
                "pd": f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}",
                "dr": "",
                "dl": f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}",
                "pg": "https://drive.google.com/drive/folders/1wLhPGcsilz8aaCja5rg1L3ntlVGyC8GR",
            })

        # B. 1MRszs3i2Yn4IwHt0ipRErv-TZ0k8xXum ("התוועדויות ר' יואל") -> 443 Farbrengen Recordings
        farb_folder = extra_gd.get("1MRszs3i2Yn4IwHt0ipRErv-TZ0k8xXum") or {}
        for f in farb_folder.get("files", []):
            raw_t = f["title"]
            href = f.get("href", "")
            # Skip non-audio Docs such as "צור קשר"
            if "docs.google.com/document" in href or raw_t.strip() == "צור קשר":
                continue
            item_id = f"gd_{f['id']}"
            if item_id in seen_ids_gd:
                continue
            seen_ids_gd.add(item_id)

            path = f.get("path") or []
            clean_name = re.sub(r'\.(mp3|wav|wma|m4a|ogg)$', '', raw_t, flags=re.I).strip()
            p0 = path[0] if path else ""
            month_heb = next((heb for tok, heb in month_prefix_map if tok in p0), "התוועדויות")
            sub_dir = path[1] if len(path) > 1 else ""
            sub_clean = re.sub(r"''", '"', sub_dir).strip()

            blob_txt = f"{' / '.join(path)} {clean_name}"
            low_txt = blob_txt.lower()
            years, yn, decs = extract_years(sub_clean, clean_name)
            if not years:
                m_sh = re.search(r'(?:תש|\b)(לו|מו|מה|מט|מג|מד|מז|סג|סה|סו|סז|סח|עג|עא)\b', blob_txt.replace('"', '').replace("''", ""))
                if m_sh and m_sh.group(1) in farb_short_yr:
                    y_h, y_n = farb_short_yr[m_sh.group(1)]
                    years = [y_h]
                    yn = y_n

            norm_farb_lang = low_txt.replace("''", '"').translate(YEAR_QUOTE_TRANS)
            has_he_lang = any(k in norm_farb_lang for k in ['לה"ק', "להק", "לשון הקודש", 'לשה"ק', "עברית", "hebrew", "ivrit"])
            has_yi_lang = any(k in norm_farb_lang for k in ["אידיש", "יידיש", "yiddish", "yidish"])
            langs = []
            if has_he_lang:
                langs.append("he")
            if has_yi_lang:
                langs.append("yi")

            if sub_dir:
                sec = sub_clean
                ser = f"התוועדות {sub_clean}"
                gid_key = f"gd_farb_{month_heb}_{sub_dir}"
                if clean_name in heb_letter_ord:
                    ord_n = heb_letter_ord[clean_name] * 10
                    disp_title = f"{sub_clean} — חלק {clean_name}"
                else:
                    ord_n = extract_part_order(raw_t)
                    disp_title = clean_name if len(clean_name) > 10 else f"{sub_clean} — {clean_name}"
            else:
                # Loose files directly under a month folder (group A/B parts of the same event)
                stem_base = re.sub(r'\s*-\s*RY-Farbreingens.*$', '', clean_name, flags=re.I).strip()
                stem_base = re.sub(r'(?:[\s_-]*\d*\s*[AB]|[\s_-]+part\s*\d+)$', '', stem_base, flags=re.I).strip()
                sec = "י\"ט כסלו (בארא פארק)" if "kislav bp" in low_txt else ("י\"ט כסלו" if "kislav" in low_txt else ("ז' אדר" if "7 adar" in low_txt else stem_base))
                ser = f"התוועדות {sec} (Google Drive)"
                gid_key = f"gd_farb_{month_heb}_{sec}"
                ord_n = extract_part_order(raw_t)
                disp_title = clean_name

            parsha = detect_parsha_or_holiday(blob_txt)
            rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
            rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
            unified.append({
                "id": item_id,
                "t": disp_title,
                "cat": "התוועדויות חסידים וזיכרונות",
                "r": "",
                "b": "התוועדויות חסידים וזיכרונות",
                "v": month_heb,
                "vo": (HEB_MONTHS_ORD.get(month_heb, 99) + 1),
                "sec": sec,
                "ser": ser,
                "ts": "",
                "gid": gid_key,
                "ord": ord_n,
                "sub": f"מאגר התוועדויות ר' יואל (Drive) › {' / '.join(path)}",
                "l": langs,
                "f": ["audio"],
                "y": [], "yn": None, "decs": [],
                "sy": years[0] if years else "", "syn": yn or 0,
                "p": parsha, "d": 0, "src": "gdrive",
                "pd": "",
                "dr": f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}",
                "dl": f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}",
                "pg": "https://drive.google.com/drive/folders/1MRszs3i2Yn4IwHt0ipRErv-TZ0k8xXum",
            })

        # C. 1rbQHr03k6IYpQLyB8hSwznrSIx_6i-Dr ("ספר הערכים - חב''ד") -> Add only missing volumes in-place!
        erchin_folder = extra_gd.get("1rbQHr03k6IYpQLyB8hSwznrSIx_6i-Dr") or {}
        existing_erchin_vols = set()
        for it in unified:
            if it.get("v") == 'ספר הערכים — חב"ד':
                m_vol = re.search(r"חלק\s+([א-ת])", it.get("sec") or it.get("t") or "")
                if m_vol:
                    existing_erchin_vols.add(m_vol.group(1))
        for f in erchin_folder.get("files", []):
            item_id = f"gd_{f['id']}"
            raw_t = f.get("title", "").strip()
            m_vol = re.match(r"^\s*([א-ת])\.\s*(.+?)(?:\.pdf)?\s*$", raw_t, re.I)
            vol_let = m_vol.group(1) if m_vol else ""
            if (vol_let and vol_let in existing_erchin_vols) or item_id in seen_ids_gd:
                continue
            seen_ids_gd.add(item_id)
            if vol_let:
                existing_erchin_vols.add(vol_let)
            range_txt = (m_vol.group(2) if m_vol else re.sub(r"\.pdf$", "", raw_t, flags=re.I)).replace("''", '"').strip()
            range_txt = re.sub(r"\s+-\s+", " – ", range_txt)
            vol_label = f"חלק {vol_let}' ({range_txt})" if vol_let else range_txt
            disp_t = f'ספר הערכים — חב"ד {vol_label}'
            rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
            rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
            unified.append({
                "id": item_id,
                "t": disp_t,
                "cat": "ספרים וכתבים (PDF)",
                "r": "",
                "b": "ספרי ר' יואל (HebrewBooks)",
                "v": 'ספר הערכים — חב"ד',
                "sec": vol_label,
                "ser": 'ספר הערכים — חב"ד',
                "ts": "",
                "gid": 'hb_ספר הערכים — חב"ד',
                "ord": heb_letter_ord.get(vol_let, 50) * 10,
                "sub": "אנציקלופדיה למושגי החסידות בעריכת הרב יואל כהן (דרייב)",
                "l": ["he"],
                "f": ["pdf"],
                "y": [], "yn": None, "decs": [], "p": "", "d": 0, "src": "gdrive",
                "pd": f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}",
                "dr": "",
                "dl": f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}",
                "pg": "https://drive.google.com/drive/folders/1rbQHr03k6IYpQLyB8hSwznrSIx_6i-Dr",
            })

        # D. 1eIJ2a-E3RVdBWcrIGxv4DUD4zYiOokhp ("באתי לגני תשכ״ז") -> Complete 2-part Hebrew series
        basi5727_folder = extra_gd.get("1eIJ2a-E3RVdBWcrIGxv4DUD4zYiOokhp") or {}
        for idx_b, f in enumerate(basi5727_folder.get("files", []), start=1):
            item_id = f"gd_{f['id']}"
            if item_id in seen_ids_gd:
                continue
            seen_ids_gd.add(item_id)
            rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
            rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
            unified.append({
                "id": item_id,
                "t": f.get("disp") or re.sub(r"\.mp3$", "", f.get("title", ""), flags=re.I).strip(),
                "cat": "ספרים",
                "r": REBBE_LUBAVITCH,
                "b": "ספר המאמרים מלוקט",
                "v": "לפי מועדי השנה",
                "vo": 21,
                "sec": 'באתי לגני - תשכ"ז',
                "ma": 'באתי לגני - תשכ"ז',
                "mo": 572740,
                "ser": 'באתי לגני תשכ"ז — עברית (Google Drive)',
                "ts": "",
                "gid": "gd_basi_legani_5727_he",
                "ord": int(f.get("ord") or (idx_b * 10)),
                "sub": 'שיעור הרב יואל כהן בעברית על ד"ה באתי לגני תשכ"ז (פרק י"ז)',
                "l": ["he"],
                "f": ["audio"],
                "y": ['תשכ"ז'],
                "yn": 5727,
                "decs": ['תשי"א–תש"ל'],
                "p": 'יו"ד שבט',
                "d": int(f.get("d") or 0),
                "src": "gdrive",
                "pd": "",
                "dr": f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}",
                "dl": f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}",
                "pg": "https://drive.google.com/drive/folders/1eIJ2a-E3RVdBWcrIGxv4DUD4zYiOokhp",
            })

        # E. Submitted Likutei Sichos Vol. 5 & Vol. 6 Google Drive series
        ls_extra_specs = [
            (
                "1p8QT39pXMneAqqFKynQ23z8XqE8U8nAa",
                "חלק ה",
                "פרשת ויגש (ב)",
                "ויגש",
                "לקוטי שיחות חלק ה — ויגש ב (Google Drive)",
                "gd_ls_vol5_vayigash_2",
                'שיעורי ר\' יואל כהן בליקוטי שיחות חלק ה, פרשת ויגש שיחה ב\'',
                [],
            ),
            (
                "15UfXSYDOVQPd_wbRXcVTDHjA1T-dBrAu",
                "חלק ו",
                "פרשת שמות (ב)",
                "שמות",
                "לקוטי שיחות חלק ו — שמות ב (Google Drive)",
                "gd_ls_vol6_shemos_2",
                'שיעורי ר\' יואל כהן בליקוטי שיחות חלק ו, פרשת שמות שיחה ב\'',
                [],
            ),
        ]
        for folder_id, vol_label, sec_label, parsha_label, ser_label, gid_label, sub_label, lang_list in ls_extra_specs:
            ls_folder = extra_gd.get(folder_id) or {}
            for idx_ls, f in enumerate(ls_folder.get("files", []), start=1):
                item_id = f"gd_{f['id']}"
                if item_id in seen_ids_gd:
                    continue
                seen_ids_gd.add(item_id)
                rk_q = f"?resourcekey={f['rkey']}" if f.get("rkey") else ""
                rk_amp = f"&resourcekey={f['rkey']}" if f.get("rkey") else ""
                unified.append({
                    "id": item_id,
                    "t": f.get("disp") or re.sub(r"\.mp3$", "", f.get("title", ""), flags=re.I).strip(),
                    "cat": "ספרים",
                    "r": REBBE_LUBAVITCH,
                    "b": "ליקוטי שיחות",
                    "v": vol_label,
                    "sec": sec_label,
                    "ser": ser_label,
                    "ts": "",
                    "gid": gid_label,
                    "ord": int(f.get("ord") or (idx_ls * 10)),
                    "sub": sub_label,
                    "l": list(lang_list),
                    "f": ["audio"],
                    "y": [],
                    "yn": None,
                    "decs": [],
                    "p": parsha_label,
                    "d": int(f.get("d") or 0),
                    "src": "gdrive",
                    "pd": "",
                    "dr": f"https://drive.google.com/file/d/{f['id']}/preview{rk_q}",
                    "dl": f"https://drive.google.com/uc?export=download&id={f['id']}{rk_amp}",
                    "pg": f"https://drive.google.com/drive/folders/{folder_id}",
                })

    # --------------------------------------------------------------------------
    # 10. CLOUDFLARE R2 CONFIRMED-UPLOADED ARCHIVE AUDIO (scripts/r2_uploaded_items.json)
    # --------------------------------------------------------------------------
    r2_items_path = os.path.join(BASE_DIR, "scripts", "r2_uploaded_items.json")
    if os.path.exists(r2_items_path):
        try:
            r2_raw = json.load(open(r2_items_path, encoding="utf-8"))
            for x in r2_raw:
                yr_txt = x.get("yr_hint_text") or x.get("t", "")
                p_txt = x.get("p_hint_text") or x.get("t", "")
                years, yn, decs = extract_years(x.get("t", ""), yr_txt)
                parsha = detect_parsha_or_holiday(x.get("t", ""), p_txt)
                unified.append({
                    "id": x["id"],
                    "t": x["t"],
                    "cat": x["cat"],
                    "r": x.get("r", ""),
                    "b": x["b"],
                    "v": x.get("v", "כללי"),
                    "sec": x.get("sec", x["t"]),
                    "ser": x.get("ser", "ארכיון קול מנחם"),
                    "ts": "",
                    "gid": x["gid"],
                    "ord": extract_part_order(x["t"]),
                    "sub": x.get("sub", "ארכיון קול מנחם"),
                    "alb": x.get("alb", ""),
                    "l": list(x.get("l") or []),
                    "f": ["audio"],
                    "y": years,
                    "yn": yn,
                    "decs": decs,
                    "p": parsha,
                    "d": int(x.get("d") or 0),
                    "src": "r2_archive",
                    "au": x["au"],
                    "pg": "",
                })
            print(f"[R2] Loaded {len(r2_raw)} confirmed-uploaded R2 audio items")
        except Exception as e:
            print("WARN loading r2_uploaded_items.json:", e)

    # --------------------------------------------------------------------------
    # Split collided Otzer/Heichal series & disambiguate Part 1 / Part 2 titles
    # --------------------------------------------------------------------------
    by_gid_raw = defaultdict(list)
    for it in unified:
        by_gid_raw[it["gid"]].append(it)

    for gid, arr in list(by_gid_raw.items()):
        if len(arr) < 2:
            continue
        src_g = arr[0].get("src", "")

        if src_g in ("otzer", "heichal"):
            # Disambiguate multi-part tracks inside same Heichal recording whose titles lack #1/#2
            by_t = defaultdict(list)
            for x in arr:
                by_t[x["t"]].append(x)
            for same_t_items in by_t.values():
                if len(same_t_items) > 1 and src_g == "heichal":
                    part_nums = []
                    for x in same_t_items:
                        m_pt = re.search(r'_part_(\d+)([ab])?(?:_|\.|$)', x.get("au") or "", re.I)
                        tok = f"{m_pt.group(1)}{(m_pt.group(2) or '').lower()}" if m_pt else ""
                        part_nums.append((tok, m_pt.group(1) if m_pt else "", (m_pt.group(2) or "").upper() if m_pt else "", x))
                    if len({p for p, _, _, _ in part_nums if p}) == len(same_t_items):
                        for p, num_s, side_s, x in part_nums:
                            heb_pt = num_to_heb_letters(int(num_s)) if num_s.isdigit() else num_s
                            side_lbl = f" צד {side_s}" if side_s else ""
                            x["t"] = f"{x['t']} (חלק {heb_pt}{side_lbl})"
                    elif any("5710" in (x.get("au") or "") for x in same_t_items) and any("5711" in (x.get("au") or "") for x in same_t_items):
                        for x in same_t_items:
                            yr_lbl = 'תש"י' if "5710" in (x.get("au") or "") else 'תשי"א'
                            x["t"] = f"{x['t']} ({yr_lbl})"

            # Detect if 2+ distinct recordings collided into the same gid (identical title OR identical ord)
            t_counts = defaultdict(int)
            for x in arr:
                t_counts[x["t"]] += 1
            if any(c > 1 for c in t_counts.values()):
                def sub_series_key(x):
                    au = x.get("au") or ""
                    if src_g == "otzer":
                        m_ym = re.search(r'/(\d{4}/\d{2})/', au)
                        return m_ym.group(1) if m_ym else "0"
                    m_cd = re.search(r'_((?:mr|lt|tk)[0-9a-z-]+)(?:_part|_|\.)', au, re.I)
                    return m_cd.group(1).lower() if m_cd else "0"

                by_sub = defaultdict(list)
                for x in arr:
                    by_sub[sub_series_key(x)].append(x)

                # Assign clean slot index within each sub-batch when the same ord/title appears again
                final_buckets = []
                for skey in OrderedDict.fromkeys(sub_series_key(x) for x in arr):
                    sub_arr = by_sub[skey]
                    used_slots = []  # list of sets of seen (ord, title)
                    for x in sub_arr:
                        tok = (x.get("ord"), x["t"])
                        placed = False
                        for slot_idx, seen_toks in enumerate(used_slots):
                            if tok not in seen_toks:
                                seen_toks.add(tok)
                                final_buckets.append((f"{skey}#{slot_idx}", x))
                                placed = True
                                break
                        if not placed:
                            used_slots.append({tok})
                            final_buckets.append((f"{skey}#{len(used_slots)-1}", x))

                bucket_order = list(OrderedDict.fromkeys(bk_k for bk_k, _ in final_buckets))
                if len(bucket_order) > 1:
                    b_map = {bk_k: idx + 1 for idx, bk_k in enumerate(bucket_order)}
                    for bk_k, x in final_buckets:
                        n_idx = b_map[bk_k]
                        x["gid"] = f"{gid}__rec{n_idx}"
                        base_ser = x.get("ser") or ("אוצר החסידות" if src_g == "otzer" else "היכל מנחם")
                        x["ser"] = f"{base_ser} — הקלטה {num_to_heb_letters(n_idx)}"
        elif src_g == "gdrive":
            # Disambiguate separate Drive files that happen to share exact display title (e.g. 'לא ברור' or '16'/'16 ')
            by_t = defaultdict(list)
            for x in arr:
                x["t"] = x["t"].strip()
                by_t[x["t"]].append(x)
            for same_t_items in by_t.values():
                if len(same_t_items) > 1:
                    for idx_dup, x in enumerate(same_t_items, start=1):
                        x["t"] = f"{x['t']} ({idx_dup})"

    # --------------------------------------------------------------------------
    # Auto-number anonymous multi-series under same (cat, r, b, v, sec)
    # --------------------------------------------------------------------------
    by_parent = defaultdict(list)
    for it in unified:
        by_parent[(it["cat"], it["r"], it["b"], it["v"], it["sec"])].append(it)

    for pkey, items_in_sec in by_parent.items():
        # Distinct gids in this parent
        distinct_gids = list(OrderedDict.fromkeys(x["gid"] for x in items_in_sec))
        if len(distinct_gids) > 1:
            # Ensure tracks sharing same parent with generic ser='היכל מנחם' get clear distinct Hebrew series numbers
            generic_gids = [g for g in distinct_gids if any(x["gid"] == g and x["ser"] == "היכל מנחם" for x in items_in_sec)]
            if len(generic_gids) > 1:
                for idx_g, g in enumerate(generic_gids, start=1):
                    heb_l = num_to_heb_letters(idx_g)
                    for x in items_in_sec:
                        if x["gid"] == g:
                            x["ser"] = f"סדרה {heb_l} (היכל מנחם)"

    # --------------------------------------------------------------------------
    # Canonical Maamar Tagging (`ma`, `mas`, `mo`) for books with multi-maamar series
    # --------------------------------------------------------------------------
    # Exact order from Kehot Sefer HaMaamarim 5666 Mafteach (pp. VII-XI) + archive sections
    H66_ORDER_MAP = [
        (10, 'יו"ט של ר"ה'),
        (20, 'זה היום'),
        (30, 'שובה ישראל'),
        (50, 'ביום השמיני עצרת'),
        (60, 'ויכולו השמים'),
        (70, 'אלה תולדות נח'),
        (80, "ויאמר ה' לך לך"),
        (100, 'ואברהם זקן'),
        (110, 'ויתן לך'),
        (120, 'ויצא'),
        (185, 'תחילת ההמשך — שיעורים ללא ציון מאמר'),
        (190, 'החודש הזה'),
        (200, "ויולך ה'"),
        (210, 'זאת חוקת'),
        (220, 'כי עמך מקור חיים'),
        (230, 'אדם כי יקריב'),
        (240, 'אדם כי יהיה בעור'),
        (245, 'המשך החודש הזה — כללי'),
        (250, 'קדושים תהיו'),
        (270, "כי תבואו וגו' ושבתה"),
        (275, 'ושאבתם מים בששון'),
        (280, 'במדבר סיני'),
        (340, 'אז ישיר ישראל'),
        (350, 'כי מראש אמנה'),
        (370, 'ומקנה רב'),
        (410, 'כי המצוה'),
        (420, 'תקעו בחודש (תרס"ז)'),
        (440, 'בסוכות תשבו - ביום השמיני (תרס"ז)'),
        (510, 'כל השונה הלכות'),
        (520, 'אם בחוקותי תלכו'),
        (530, 'בשעה שהקדימו (תרס"ז)'),
        (540, "אנכי ה' אלקיך (תרס\"ז)"),
        (550, 'פנים בפנים (תרס"ז)'),
        (560, 'אין עומדין (תרס"ז)'),
        (590, "קדש ישראל לה' (תרס\"ח)"),
        (650, 'היושבת בגנים (תרס"ז)'),
        (900, 'לפני "באתי לגני" (תשל"א)'),
    ]
    H66_IDX = {name: pos for pos, name in H66_ORDER_MAP}

    def canon_h66_maamar(raw_name):
        s = raw_name.strip()
        low_s = s.lower()
        exact_map = {
            "זאת חקת": "זאת חוקת",
            "אדם כי יהי' בעור": "אדם כי יהיה בעור",
            "כי ידעתיו, ואברהם זקן": "ואברהם זקן",
            "כי תבאו וגו' ושבתה": "כי תבואו וגו' ושבתה",
            "אם בחקותי תלכו": "אם בחוקותי תלכו",
            "בשעה שהקדימו - תרס\"ז": 'בשעה שהקדימו (תרס"ז)',
            "תקעו בחודש - תרס\"ז": 'תקעו בחודש (תרס"ז)',
            "בסוכות תשבו - ביום השמיני - תרס\"ז": 'בסוכות תשבו - ביום השמיני (תרס"ז)',
            "היושבת בגנים - תרס\"ז": 'היושבת בגנים (תרס"ז)',
            "קדש ישראל לה' - תרס\"ח": "קדש ישראל לה' (תרס\"ח)",
            "כל השונה הלכות - תרס\"ז": "כל השונה הלכות",
        }
        if s in exact_map:
            return exact_map[s]
        if "beshah" in low_s or "bsha" in low_s:
            return 'בשעה שהקדימו (תרס"ז)'
        if "anochi" in low_s:
            return "אנכי ה' אלקיך (תרס\"ז)"
        if "panim" in low_s or "punim" in low_s:
            return 'פנים בפנים (תרס"ז)'
        if "omdin" in low_s:
            return 'אין עומדין (תרס"ז)'
        if "hachodesh" in low_s or "המשך החודש" in s:
            return 'החודש הזה'
        if "vayolech" in low_s:
            return "ויולך ה'"
        if "chukas" in low_s or "chokat" in low_s or "chukat" in low_s:
            return 'זאת חוקת'
        if "imcha" in low_s or "emech" in low_s:
            return 'כי עמך מקור חיים'
        if "yakriv" in low_s or "adom ke ya" in low_s:
            return 'אדם כי יקריב'
        if "ihie beor" in low_s or "ki yihye" in low_s:
            return 'אדם כי יהיה בעור'
        if "veshav" in low_s or "vishav" in low_s:
            return 'ושאבתם מים בששון'
        if "bamidbar" in low_s:
            return 'במדבר סיני'
        if "yashir" in low_s:
            return 'אז ישיר ישראל'
        if "merosh" in low_s:
            return 'כי מראש אמנה'
        if "hashone" in low_s or "hasone" in low_s:
            return 'כל השונה הלכות'
        if "yut rh" in low_s or "yom tov" in low_s:
            return 'יו"ט של ר"ה'
        return s

    for it in unified:
        bk = it.get("b", "")
        t = it.get("t", "")
        src = it.get("src", "")
        gid = it.get("gid", "")

        if bk == 'המשך תרס"ו':
            ma = ""
            mas = None
            if src == "heichal":
                stem = re.sub(r'\s*-\s*\d+\s*$', '', t).strip()
                if stem == "החודש הזה, ויולך":
                    ma, mas = "החודש הזה", ["החודש הזה", "ויולך ה'"]
                elif stem == "ויולך ה' - זאת חקת":
                    ma, mas = "ויולך ה'", ["ויולך ה'", "זאת חוקת"]
                elif stem == "ואברהם זקן - ויתן לך":
                    ma, mas = "ואברהם זקן", ["ואברהם זקן", "ויתן לך"]
                else:
                    ma = canon_h66_maamar(stem)
            elif src == "gdrive":
                if "019-024 Hachodesh [4]" in gid or "Hemshech Hachodesh-JEM" in gid or "019-024 Hachodesh [3]" in gid:
                    m_tp = re.search(r'(?:—|- 00 -)\s*0*(\d{1,3})\s*(?:[-_\s]*[ABab]|\[|$)', t)
                    if not m_tp:
                        m_tp = re.match(r'^0*(\d{1,3})-[ABab]', t)
                    tp = int(m_tp.group(1)) if m_tp else 0
                    if 1 <= tp <= 7:
                        ma = 'החודש הזה'
                    elif 8 <= tp <= 14:
                        ma = "ויולך ה'"
                    elif tp == 15:
                        ma = 'זאת חוקת'
                    elif 16 <= tp <= 25:
                        ma = 'כי עמך מקור חיים'
                    elif 26 <= tp <= 31:
                        ma = 'כל השונה הלכות'
                    else:
                        ma = 'המשך החודש הזה — כללי'
                elif "001 (Yom-tov)-49" in gid:
                    lt = t.lower()
                    if "yom tov" in lt:
                        ma = 'יו"ט של ר"ה'
                    elif "vaichulu" in lt:
                        ma = 'ויכולו השמים'
                    elif "noach" in lt:
                        ma = 'אלה תולדות נח'
                    elif "vayolech" in lt or "vayoilech" in lt:
                        ma = "ויולך ה'"
                    elif "ki imcha" in lt:
                        ma = 'כי עמך מקור חיים'
                    elif "veshavsa" in lt:
                        ma, mas = 'אדם כי יהיה בעור', ['אדם כי יהיה בעור', "כי תבואו וגו' ושבתה"]
                    elif "adam ihie beor" in lt:
                        ma = 'אדם כי יהיה בעור'
                    elif "bamidbar" in lt:
                        ma = 'במדבר סיני'
                    elif "az yashir" in lt:
                        ma = 'אז ישיר ישראל'
                    elif "ki hamitzvah" in lt or "ki hamizvah" in lt:
                        ma = 'כי המצוה'
                    elif "umikne" in lt:
                        ma = 'ומקנה רב'
                    elif "bati legani" in lt:
                        ma = 'לפני "באתי לגני" (תשל"א)'
                    else:
                        ma = 'תחילת ההמשך — שיעורים ללא ציון מאמר'
                elif "010-11vavraham" in gid:
                    ma, mas = "ואברהם זקן", ["ואברהם זקן", "ויתן לך"]
                elif "010-Viavarahom" in gid:
                    ma = "ואברהם זקן"
                elif "001-Yut RH" in gid:
                    ma = 'יו"ט של ר"ה'
                elif "019-024 Hachodesh [1(-old)]" in gid or ("019-Hachodesh" in gid and not ("hachodesh" in t.lower() or "pg 16" in t.lower())):
                    ma = 'המשך החודש הזה — כללי'
                elif "053-56 Bshoah" in gid:
                    ma = canon_h66_maamar(t)
                else:
                    # Standard single-maamar folder inside 5666
                    vname = it.get("v", "")
                    if vname in H66_IDX:
                        ma = vname
                    elif vname == 'המשך החודש הזה (י"ט–כ"ד)':
                        sec_n = canon_h66_maamar(it.get("sec", "") or it.get("ser", ""))
                        if sec_n in H66_IDX:
                            ma = sec_n
                        elif "doc" in gid:
                            ma = 'המשך החודש הזה — כללי'
                        else:
                            ma = 'החודש הזה'
                    else:
                        ma = canon_h66_maamar(it.get("ser", "").replace("Google Drive: ", "") or vname)
            elif src == "otzer":
                raw_oz = re.sub(r'^המשך תרס["\'\u05f4\u05f3]?ו\s*(?:ד["\'\u05f4\u05f3]?ה\s*)?', '', it.get("sec", "") or t).strip()
                oz_map = {
                    'ושבתה הארץ': "כי תבואו וגו' ושבתה",
                    'ויולך': "ויולך ה'",
                    'אז ישיר': 'אז ישיר ישראל',
                    'כי עמך': 'כי עמך מקור חיים',
                    'החודש': 'החודש הזה',
                    'כל השונה תרס"ז': 'כל השונה הלכות - תרס"ז',
                    'בסוכות תשבו תרס"ז': 'בסוכות תשבו - ביום השמיני (תרס"ז)',
                    'תקעו תרס"ז': 'תקעו בחודש - תרס"ז',
                    'אנכי תרס"ז': "אנכי ה' אלקיך - תרס\"ז",
                    'בשעה שהקדימו תרס"ז': 'בשעה שהקדימו (תרס"ז)',
                    'פנים בפנים תרס"ז': 'פנים בפנים (תרס"ז)',
                    'קדש ישראל תרס"ח': "קדש ישראל לה' - תרס\"ח",
                    'היושבת בגנים תרס"ז': 'היושבת בגנים - תרס"ז',
                }
                ma = oz_map.get(raw_oz, canon_h66_maamar(raw_oz))
                if ma:
                    it["v"] = ma
                    it["sec"] = ma
            if it.get("v") == "קדש ישראל לה' (תרס\"ח)":
                it["v"] = "קדש ישראל לה' - תרס\"ח"
            elif it.get("v") == 'היושבת בגנים (תרס"ז)':
                it["v"] = 'היושבת בגנים - תרס"ז'
            if ma:
                it["ma"] = ma
                if mas:
                    it["mas"] = mas
                if ma in H66_IDX:
                    it["mo"] = H66_IDX[ma]
            vname = it.get("v", "")
            v_head = vname.split(" — ")[0].split(" - ")[0].replace(' (י"ט–כ"ד)', "").strip()
            v_canon = canon_h66_maamar(v_head)
            if v_canon in H66_IDX:
                it["vo"] = H66_IDX[v_canon]
            elif it.get("mo"):
                it["vo"] = it["mo"]

        elif bk == 'המשך תער"ב':
            h72_ord = {
                'סימנים מ"ט–פ"ח': 1, 'מצה זו': 2, 'ועתה ישראל': 3, 'שופטים': 4, 'כי תצא': 5, 'כי תבא': 6,
                'אתם נצבים': 7, 'ביום השמיני עצרת': 8, 'ויגש - העת"ר': 9, 'יהודה אתה - העת"ר': 10,
                'ואלה שמות העת"ר': 11, 'ואלה שמות העת"ר - וידבר אלקים העת"ר': 11,
                'וידבר אלקים העת"ר': 12, 'סימנים שפ"ד–שצ"ט': 13, 'כללי': 14,
            }
            if src == "heichal":
                it["ma"] = re.sub(r'\s*-\s*\d+\s*$', '', t).strip()
            else:
                it["ma"] = it.get("v") or "כללי"
            if it["ma"] in h72_ord:
                it["mo"] = h72_ord[it["ma"]]
            vname = it.get("v", "")
            if vname in h72_ord:
                it["vo"] = h72_ord[vname]

        elif bk == 'דרך מצותיך':
            if it.get("v") == "מצות אחדות ה'":
                it["v"] = "אחדות ה'"
            dm_ord = {
                'מילה': 1, 'ציצית': 2, 'זכירת ומחיית עמלק': 3, 'יעוד ופדיון אמה העבריה': 4,
                'תגלחת המצורע': 5, 'האמנת אלקות': 6, 'השבתת חמץ ואכילת מצה': 7,
                'דין עבד עברי': 8, 'מינוי מלך': 9, "אחדות ה'": 10,
                'אהבת ישראל': 11, 'שרש מצות התפלה': 12,
            }
            vname = it.get("v", "")
            if vname in dm_ord:
                it["vo"] = dm_ord[vname]

        elif bk in ('תורה אור', 'לקוטי תורה'):
            if it.get("v") == 'שיר השירים / אלול':
                it["v"] = 'שיר השירים'
            chumash_vo = {
                'ספר בראשית': 1, 'ספר שמות': 2, 'חנוכה ופורים': 3,
                'ספר ויקרא': 1, 'ספר במדבר': 2, 'ספר דברים': 3,
                'ימים טובים — מועדים': 4, 'שיר השירים': 5,
            }
            vname = it.get("v", "")
            if vname in chumash_vo:
                it["vo"] = chumash_vo[vname]
            raw_sec = (it.get("sec") or t or "").strip()
            # Unify sec variations like "וירא מאמר דה פתח אליהו" -> "וירא › פתח אליהו"
            if "פתח אליהו" in raw_sec and ("וירא" in raw_sec or it.get("p") == "וירא"):
                it["sec"] = "וירא › פתח אליהו"
            raw_ma = it["sec"].split("›")[-1].strip()
            raw_ma = re.sub(r'^(?:תורה אור|לקוטי תורה|ליקוטי תורה)\s*(?:פרשת\s+\S+\s*)?(?:מאמר\s+)?(?:ד["\'\u05f4]?ה\s+|דה\s+)?', '', raw_ma).strip()
            raw_ma = re.sub(r'\s*[-–]\s*[א-ת]{1,2}[\':.]?\s*-\s*#\d+\s*$', '', raw_ma).strip()
            if "any lidody" in t.lower() or "אני לדודי" in raw_ma:
                raw_ma = "אני לדודי"
            elif "shchora" in t.lower() or "שחורה אני" in raw_ma:
                raw_ma = "שחורה אני"
            it["ma"] = raw_ma or vname

        elif bk == 'ספר המאמרים מלוקט':
            vname = (it.get("v") or "").strip()
            # Unify bare חלק ב'-ו' or stray volume labels into clean canonical volumes
            if re.fullmatch(r"חלק\s+[א-ו][\'\u05f3]?", vname):
                hk = vname if vname.endswith(("'", "\u05f3")) else vname + "'"
                vname = f'מלוקט (מהדורת קה"ת) — {hk}'
            elif vname == "ספר המאמרים מלוקט (Drive)":
                vname = "מאמרים מלוקטים — כללי"
            elif vname in ("ספר בראשית", "ספר שמות", "ספר ויקרא", "ספר במדבר", "ספר דברים"):
                vname = "לפי פרשיות השבוע"
            elif vname not in (
                'חלק א - תשרי-חשון', 'חלק ב - כסלו-שבט', 'חלק ג - אדר-סיון', 'חלק ד - תמוז-אלול',
                'מלוקט (מהדורת קה"ת) — חלק א\'', 'מלוקט (מהדורת קה"ת) — חלק ב\'',
                'מלוקט (מהדורת קה"ת) — חלק ג\'', 'מלוקט (מהדורת קה"ת) — חלק ד\'',
                'מלוקט (מהדורת קה"ת) — חלק ה\'', 'מלוקט (מהדורת קה"ת) — חלק ו\'',
                'לפי מועדי השנה', 'לפי פרשיות השבוע', 'מאמרים מלוקטים — כללי',
            ):
                p_hint = it.get("p") or ""
                if p_hint in HOLIDAY_TO_MONTH:
                    vname = "לפי מועדי השנה"
                elif p_hint in PARSHA_TO_CHUMASH:
                    vname = "לפי פרשיות השבוע"
                else:
                    vname = "מאמרים מלוקטים — כללי"
            it["v"] = vname
            mlk_vo = {
                'חלק א - תשרי-חשון': 1, 'חלק ב - כסלו-שבט': 2, 'חלק ג - אדר-סיון': 3, 'חלק ד - תמוז-אלול': 4,
                'מלוקט (מהדורת קה"ת) — חלק א\'': 11, 'מלוקט (מהדורת קה"ת) — חלק ב\'': 12,
                'מלוקט (מהדורת קה"ת) — חלק ג\'': 13, 'מלוקט (מהדורת קה"ת) — חלק ד\'': 14,
                'מלוקט (מהדורת קה"ת) — חלק ה\'': 15, 'מלוקט (מהדורת קה"ת) — חלק ו\'': 16,
                'לפי מועדי השנה': 21, 'לפי פרשיות השבוע': 22, 'מאמרים מלוקטים — כללי': 23,
            }
            it["vo"] = mlk_vo.get(vname, 99)
            canon_ma = canon_melukat_maamar(it.get("sec") or t, it)
            it["sec"] = canon_ma
            it["ma"] = canon_ma
            yn_m = extract_years(canon_ma)[1]
            if not (yn_m and 5710 <= yn_m < 5765):
                yn_cand = it.get("yn")
                yn_m = yn_cand if (yn_cand and 5710 <= yn_cand < 5765) else None
            it["mo"] = ((yn_m or 5790) * 100) + calc_maamar_month_offset(canon_ma, it.get("p") or "")

        elif bk == 'מאמרים (בלתי מוגה ותורת מנחם)':
            canon_ma = canon_melukat_maamar(it.get("sec") or t, it)
            it["sec"] = canon_ma
            it["ma"] = canon_ma
            yn_m = it.get("yn") if (it.get("yn") and it.get("yn") < 5765) else None
            it["mo"] = ((yn_m or 5790) * 100) + calc_maamar_month_offset(canon_ma, it.get("p") or "")

        elif bk == 'הדרנים':
            sec_s = (it.get("sec") or t or "").strip()
            blob_h = f"{it.get('v','')} {sec_s} {t}".lower()
            if "ברכות" in blob_h or "moed" in blob_h or "ש\"ס" in blob_h:
                it["v"] = 'הדרנים על הש"ס'
                it["sec"] = 'הדרן על מסכתות ברכות ומועד קטן'
            elif "יארצייט" in blob_h or "משניות" in blob_h:
                it["v"] = 'הדרנים על משניות ויארצייט'
                it["sec"] = 'הדרן על סדר לימוד משניות (יארצייט)'
            elif "תשל\"ה" in blob_h or "תשלה" in blob_h or "5735" in blob_h:
                it["v"] = 'הדרנים על הרמב"ם'
                it["sec"] = 'הדרן על הרמב"ם — תשל"ה'
            elif "תשמ\"ו" in blob_h or "תשמו" in blob_h or "5746" in blob_h or "5746" in it.get("gid", ""):
                it["v"] = 'הדרנים על הרמב"ם'
                it["sec"] = 'הדרן על הרמב"ם (תשמ"ו)'
            else:
                it["v"] = 'הדרנים על הרמב"ם'
                it["sec"] = 'הדרן על הרמב"ם'

        elif bk == 'ספרי המאמרים וקונטרסים':
            vname = it.get("v", "")
            if 'קונטרסים ב' in vname:
                it["vo"] = 57005
            elif it.get("yn"):
                it["vo"] = it["yn"] * 10
            if src == "heichal":
                stem = re.sub(r'\s*-\s*\d+\s*$', '', t).strip()
                if stem == "כל המאריך באחד, אהללה ה' בחיי":
                    it["ma"] = 'כל המאריך באחד (ת"ש)'
                    it["mas"] = ['כל המאריך באחד (ת"ש)', "אהללה ה' בחיי (ת\"ש)"]
                else:
                    it["ma"] = f"{stem} ({vname.replace('ספר המאמרים ', '')})" if "ספר המאמרים " in vname else stem
            elif src == "podcast_study":
                lt = t.lower()
                if "haumnom" in lt: it["ma"] = 'האומנם ישב (תרמ"ג)'
                elif "vaera 5735" in lt: it["ma"] = 'וארא (תשל"ה)'
                elif "veavdi" in lt: it["ma"] = 'ודויד עבדי (תשל"ב)'
                elif "vechozakta" in lt or "vechozokto" in lt: it["ma"] = 'וחזקת (תשכ"ח)'
                elif "zeh hayom" in lt: it["ma"] = 'זה היום (תשי"א)'
            elif src == "video_chasidut":
                if "וידעת" in t:
                    it["ma"] = 'וידעת - מאסקאווא (תרנ"ז)'
                elif "באתי לגני" in t:
                    it["ma"] = 'באתי לגני - תש"י (תש"י)'
            elif src == "gdrive":
                lt = t.lower()
                if "veyada" in lt:
                    it["ma"] = 'וידעת - מאסקאווא (תרנ"ז)'
                elif vname == 'ספר המאמרים תרנ"ז' and it.get("sec") == "001":
                    it["ma"] = 'מאמרי תרנ"ז (סדרה ב\')'
                elif "5665 rosh hashana" in lt:
                    it["ma"] = 'ראש השנה (תרס"ה)'
                elif "5665 [001] shavuos" in lt:
                    it["ma"] = 'חג השבועות א\' (תרס"ה)'
                elif "5665 [002] shavuos" in lt:
                    it["ma"] = 'חג השבועות ב\' (תרס"ה)'
                elif vname == 'ספר המאמרים תש"ח' and it.get("sec") == "5708":
                    it["ma"] = 'מאמרי תש"ח — כללי'
                elif "vechol" in lt or "וכל העם" in t:
                    it["ma"] = 'וכל העם (תרס"ה)'
                elif "תדמיוני" in t:
                    it["ma"] = 'ואל מי תדמיוני (תרס"ה)'
                elif "נשא את ראש" in t:
                    it["ma"] = 'נשא את ראש (תרס"ה)'
                elif "tzena" in lt:
                    it["ma"] = 'צאינה וראינה (תש"ח)'
                elif "ki minase" in lt:
                    it["ma"] = 'כי מנסה (תש"ח)'
                elif "vayach" in lt:
                    it["ma"] = 'ויחלום (תש"ח)'
                elif "shuva" in lt:
                    it["ma"] = 'שובה ישראל (תרפ"ו)'
                else:
                    raw_s = it.get("sec") or it.get("v") or "כללי"
                    it["ma"] = f"{raw_s} ({vname.replace('ספר המאמרים ', '')})" if "ספר המאמרים " in vname and vname not in raw_s else raw_s
            if it.get("ma") and it.get("yn"):
                m_off = 50
                lt_m = it["ma"]
                if any(k in lt_m for k in ["ר\"ה", "ראש השנה", "תשרי", "לולב", "שמיני"]): m_off = 10
                elif any(k in lt_m for k in ["שובה", "אלה", "ויגש", "ויחלום"]): m_off = 20
                elif any(k in lt_m for k in ["באתי", "שבט", "אדר", "פורים", "זכור"]): m_off = 30
                elif any(k in lt_m for k in ["החודש", "פסח", "מצה"]): m_off = 40
                elif any(k in lt_m for k in ["שבועות", "הר סיני", "במדבר", "נשא", "צאינה"]): m_off = 60
                it["mo"] = it["yn"] * 100 + m_off

    # Placement rules shared by every source (scripts/curate.py)
    for why, n in curate.place(unified).most_common():
        print(f"[curate] {n:5d}  {why}")

    # Separate Content/Maamar Year (y) vs Shiur Delivery Year (sy) + Explicit Venue/Audience (loc), ZERO guessing!
    PRE_5710_BOOKS = {
        "תניא — לקוטי אמרים", "תניא — שער היחוד והאמונה", "תניא — אגרת התשובה",
        "תניא — אגרת הקודש וקונטרס אחרון", "תורה אור", "לקוטי תורה", "דרך מצותיך",
        'המשך תרס"ו', 'המשך תער"ב',
    }
    LOC_RULES = [
        ("בארא פארק", re.compile(r'\bborough\s*park\b|\bboro\s*park\b|\[bp\]|\bbp\b|בארא\s*פארק|בורו\s*פארק', re.I)),
        ("אושען פארקוויי", re.compile(r'ocean\s*pkwy|אושען\s*פארקוויי', re.I)),
        ("שיעורי טלפון", re.compile(r'שיעורי?\s*טלפון|שיעורים\s+בטלפון|\bphone\b', re.I)),
        ("מונסי", re.compile(r'\bmonsey\b|מונסי|מאנסי', re.I)),
        ("לונדון", re.compile(r'\blondon\b|לונדון', re.I)),
        ("ירושלים (בנייני האומה)", re.compile(r'בנייני\s+האומה', re.I)),
        ("ירושלים", re.compile(r'(?:^|[\s(/\-\[])(?:ב|ל)?ירושלים(?:$|[\s)/\]\-,])|\byirush[ao]l[ae]y?im\b|\byerushal[ae]y?im\b|\bjerusalem\b', re.I)),
        ('כפר חב"ד', re.compile(r'כפר\s*חב["״]?ד|כפח|\bkfar\s*chabad\b|\bkfarchabad\b', re.I)),
        ("טורונטו", re.compile(r'טורונטו|\btoronto\b|\btornato\b', re.I)),
        ("בני ברק", re.compile(r'בני\s*ברק|\bbnei\s*brak\b', re.I)),
        ("תל אביב", re.compile(r'תל\s*אביב|\btel\s*aviv\b', re.I)),
        ("מלבורן", re.compile(r'מלבורן|\bmelbourne\b', re.I)),
        ("בית רבקה", re.compile(r'בית\s+רבקה', re.I)),
        ("770", re.compile(r'(?:^|[\s(/\-\[ב])770(?:$|[\s)/\]\-])')),
        ("כינוס השלוחים", re.compile(r'כינוס\s+השלוחים|מלוו?ה?\s*מלכה\s+לשלוחים', re.I)),
        ("התוועדות חסידים", re.compile(r'התוו?עדות|התוועדויות|farbre?ing|פארבריינגען', re.I)),
    ]
    for it in unified:
        # Never keep "en" on audio/video shiurim (leave empty -> unknown if no other language is verified)
        if "en" in (it.get("l") or []):
            it["l"] = [c for c in it["l"] if c != "en"]

        bk_i = it.get("b", "")
        cat_i = it.get("cat", "")
        yrs_i = list(it.get("y") or [])

        # Chazaros of the Rebbe's farbrengen: same year is both Rebbe's date (y) and Chazora delivery year (sy)
        if "חזרות" in bk_i and yrs_i and not it.get("sy"):
            yn_i = it.get("yn") or 0
            if 5710 <= yn_i <= 5753:
                it["sy"] = num_to_hebrew_year(yn_i)
                it["syn"] = yn_i

        # Reb Yoel's own farbrengens: move delivery year (>= 5730) to sy and drop commemorative source years when sy is known
        if bk_i == "התוועדויות חסידים וזיכרונות" and yrs_i:
            if it.get("sy"):
                it["y"], it["yn"], it["decs"] = [], 0, []
            else:
                yn_i = it.get("yn") or 0
                if yn_i >= 5730:
                    it["sy"] = num_to_hebrew_year(yn_i)
                    it["syn"] = yn_i
                    it["y"], it["yn"], it["decs"] = [], 0, []

        # Hemshech Hachodesh (תשמ"ד / 5744) recordings lacking year in folder/Heichal metadata
        gid_i = it.get("gid") or ""
        if not it.get("sy") and (
            "Hemshech Hachodesh-JEM" in gid_i
            or "019-024 Hachodesh [4]" in gid_i
            or "051-52Kal Hasone" in gid_i
            or gid_i.endswith("_rsb037")
        ):
            it["sy"] = 'תשמ"ד'
            it["syn"] = 5744

        # Separate explicit delivery years out of y when impossible for the content author:
        # 1) >= 5755 on non-PDF shiurim (after 5754) -> delivery year sy
        # 2) >= 5720 on pre-5710 books (Tanya / Torah Or / Rashab) -> delivery year sy (e.g. PHONE 5744)
        if cat_i != "ספרים וכתבים (PDF)" and it.get("y"):
            cutoff = 5720 if (bk_i in PRE_5710_BOOKS or it.get("r") in (REBBE_ZAKEN, REBBE_ZZ, REBBE_RASHAB)) else 5755
            kept_y = []
            moved_sy = []
            for ytok in it["y"]:
                yl, ynum, _ = extract_years(ytok)
                if ynum >= cutoff:
                    moved_sy.append((ytok, ynum))
                else:
                    kept_y.append((ytok, ynum))
            if moved_sy:
                if not it.get("sy"):
                    it["sy"] = moved_sy[-1][0]
                    it["syn"] = moved_sy[-1][1]
                it["y"] = [t for t, _ in kept_y]
                it["yn"] = max((n for _, n in kept_y), default=0)
                it["decs"] = list(OrderedDict.fromkeys(year_to_decade(n) for _, n in kept_y if year_to_decade(n)))

        if it.get("syn") and not it.get("sdec"):
            sdec = year_to_decade(it["syn"])
            if sdec:
                it["sdec"] = sdec

        # Explicit venue / audience tag only (leave empty -> "לא ידוע" when not stated)
        if not it.get("loc"):
            blob_loc = " ".join([it.get("t", ""), it.get("sub", ""), it.get("ser", ""), it.get("sec", ""), it.get("gid", "")])
            if bk_i == "התוועדויות חסידים וזיכרונות":
                blob_loc += " התוועדות"
            for loc_lbl, loc_rx in LOC_RULES:
                if loc_rx.search(blob_loc):
                    it["loc"] = loc_lbl
                    break

    # Tag A/B side pairs that belong to the same 1 shiur so the UI renders 1 shiur with 2 sides!
    def ab_pair_key_and_title(it):
        if "pdf" in (it.get("f") or []) and "audio" not in (it.get("f") or []):
            return None, None, ""
        src_i = it.get("src", "")
        if src_i in ("hebrewbooks", "melukat", "video_chasidut"):
            return None, None, ""
        raw_t = re.sub(r'\s+', ' ', (it.get("t") or "")).strip()
        if src_i == "heichal":
            au_u = it.get("au") or ""
            m_ha = re.search(r'reb_yoel_kahn_(.+?)_part_(\d+)([ab])(?:_|\.|$)', au_u, re.I)
            if not m_ha:
                m_ha = re.search(r'_part_(\d+)([ab])(?:_|\.|$)', au_u, re.I)
            if m_ha:
                if len(m_ha.groups()) == 3:
                    code_s, pnum, side_c = m_ha.group(1).lower(), m_ha.group(2), m_ha.group(3).upper()
                else:
                    code_s, pnum, side_c = re.sub(r'\s*-\s*#\d+\s*$', '', raw_t).lower(), m_ha.group(1), m_ha.group(2).upper()
                base_ha = re.sub(r'\s*(?:-\s*#\d+|\(חלק\s+[^)]+\))+\s*$', '', raw_t).strip()
                return f"ha:{code_s}:{base_ha.lower()}:{pnum}", side_c, f"{base_ha} — שיעור {pnum}"
            return None, None, ""

        # Handle Musogim translated A/B titles ("... — חלק א'" / "חלק ב'")
        if it.get("gid") == "gd_dir_008-speeches/Musogim BaChasiduss":
            m_mus = re.match(r'^(.+?)\s*—\s*חלק\s*([אב])[\'׳]?$', raw_t)
            if m_mus:
                return f"mus:{m_mus.group(1).strip().lower()}", ("A" if m_mus.group(2) == "א" else "B"), m_mus.group(1).strip()

        m_ctx = re.match(r'^(.+?)\s+—\s+(.+)$', raw_t)
        ctx_pre = f"{m_ctx.group(1)} — " if m_ctx else ""
        t0 = m_ctx.group(2).strip() if m_ctx else raw_t
        if src_i == "youtube":
            t0 = re.sub(r'^P\d+\s+', '', t0, flags=re.I).strip()

        # Bare suffix side after folder/context prefix: 'Parshas Acharei — A' & 'B'
        if m_ctx and t0.upper() in ("A", "B"):
            return f"ab:solo:{m_ctx.group(1).strip().lower()}", t0.upper(), m_ctx.group(1).strip()

        # Prefix side marker: '004-A Atah...', '025-A-2 ...', '001-A [Hachodesh]'
        m_pre = re.match(r'^(\d+(?:-\d+)?)\s*[-–]+\s*([AB])(?=[-\s]|$)(.*)$', t0, re.I)
        if m_pre:
            rest = re.sub(r'^[\s-]+', ' ', m_pre.group(3)).strip()
            if not re.match(r'^[a-z]', rest, re.I) or "-" in m_pre.group(0)[:len(m_pre.group(1)) + 3]:
                rest_stem = re.sub(r'(?:\s*(?:\[[^\]]*\]?|pg\.?\s*[\d-]+.*))+$', '', rest, flags=re.I).strip()
                stem = f"{m_pre.group(1)} {rest_stem}".strip().lower()
                disp = f"{ctx_pre}{m_pre.group(1)}{(' ' + rest) if rest else ''}".strip()
                return f"ab:{stem}", m_pre.group(2).upper(), disp

        # Suffix side marker with optional trailing bracket/page note: '001 A [49]', '1 A Pg 167 [Dibur]', '016b-17 A'
        m_suf = re.match(r'^(.+?)(?:[\s_-]+|(?<=\d))([AB])(?:\s*(\[[^\]]*\]?|pg\.?\s*[\d-]+.*))?$', t0, re.I)
        if m_suf and not re.search(r'\bside\b', m_suf.group(1), re.I):
            stem = m_suf.group(1).strip().lower()
            extra = (m_suf.group(3) or "").strip()
            disp = f"{ctx_pre}{m_suf.group(1).strip()}{(' ' + extra) if extra else ''}".strip()
            return f"ab:{stem}", m_suf.group(2).upper(), disp

        # Dashed-number / attached side marker with trailing title (run AFTER m_suf so '016b-17 A' & '018-19a A' hit m_suf):
        # '-6a--Ain Beit' & '-6b--Ain Beit', '022--2B V’chazaktah'
        m_dash = re.match(r'^(-?\d+)\s*([ab])\s*[-–—]+(.+)$', t0, re.I)
        if m_dash:
            num_s, rest_d = m_dash.group(1).lstrip('-'), re.sub(r'^[\s-]+', '', m_dash.group(3)).strip()
            disp = f"{ctx_pre}{num_s} {rest_d}".strip()
            return f"ab:{num_s.lower()} {rest_d.lower()}", m_dash.group(2).upper(), disp
        m_pre2b = re.match(r'^(\d+-\d+)\s*[-–]*([AB])(?=[-\s]|$)(.*)$', t0, re.I)
        if m_pre2b:
            rest = re.sub(r'^[\s-]+', ' ', m_pre2b.group(3)).strip()
            rest_stem = re.sub(r'(?:\s*(?:\[[^\]]*\]?|pg\.?\s*[\d-]+.*))+$', '', rest, flags=re.I).strip()
            stem = f"{m_pre2b.group(1)} {rest_stem}".strip().lower()
            disp = f"{ctx_pre}{m_pre2b.group(1)}{(' ' + rest) if rest else ''}".strip()
            return f"ab:{stem}", m_pre2b.group(2).upper(), disp

        # Chazoroh / bare Side A + 'b' Side B ('1' & '1 b', 'Derech Mitzvotecha 05' & '05b')
        m_bonly = re.match(r'^(.+?)(?:\s+|(?<=\d))([bB])$', t0)
        if m_bonly:
            return f"ab:{m_bonly.group(1).strip().lower()}", "B", f"{ctx_pre}{m_bonly.group(1).strip()}".strip()
        t0_clean = re.sub(r'(?:\s*(?:\[[^\]]*\]|\(\d+\)|pg\.?\s*[\d-]+.*))+$', '', t0, flags=re.I).strip()
        return f"ab:{(t0_clean or t0).lower()}", None, f"{ctx_pre}{t0}".strip()

    def loose_ab_key(it):
        raw_t = re.sub(r'\s+', ' ', (it.get("t") or "")).strip()
        m_c = re.match(r'^(.+?)\s+—\s+(.+)$', raw_t)
        c_pre = f"{m_c.group(1)} — " if m_c else ""
        t0 = m_c.group(2).strip() if m_c else raw_t
        # Strip leading sub-tape index (e.g. '022-2-A' / '022--2B' -> '022-A' / '022-B', '009-57A' -> '009 A')
        m_p = re.match(r'^(\d+(?:-\d+)?)(?:-\d+)?\s*[-–]*([AB])(?=[-\s]|$)(.*)$', t0, re.I)
        if m_p:
            rest = re.sub(r'^[\s-]+', ' ', m_p.group(3)).strip()
            rest_k = re.sub(r'(?:\bpg\.?\s*[\d-]+(?:\s*-\s*\d+)?|\[[^\]]*\])', ' ', rest, flags=re.I).strip().lower()
            rest_k = re.sub(r'(\d)-(\d)', r'\1 \2', rest_k)
            rest_k = re.sub(r'\b0+(\d+)\b', r'\1', rest_k)
            rest_k = re.sub(r'[^a-z0-9\u0590-\u05ff]+', ' ', rest_k).strip()
            num_k = m_p.group(1).lstrip('0') or '0'
            k = f"lpre:{num_k}:{rest_k}" if rest_k else f"lnum:{num_k}"
            return k, m_p.group(2).upper(), f"{c_pre}{m_p.group(1)} {rest}".strip()
        # Numbered bare stem + optional [sof] / Pg note ('5 A[sof]' + '5 [sof] B', '1 B' + '1 A-Pg. 10-20', '1 B' + '1 PG-285-6 A')
        m_n = re.match(r'^(\d+)(?:\s*(?:[-–]|\[[^\]]*\]|pg\.?\s*[\d-]+|\d+))*\s*([AB])(?:\s*(?:[-–]|\[[^\]]*\]|pg\.?\s*[\d-]+).*)*$', t0, re.I)
        if m_n:
            return f"lnum:{m_n.group(1).lstrip('0') or '0'}", m_n.group(2).upper(), f"{c_pre}{m_n.group(1)}".strip()
        # Camel/attached trailing uppercase A/B and missing spaces after digits: '1Din Eved Ivrey A' / '1Din Eved Ivrey B' / '3 Din Eved IvreyA' / '109-110--Ki sisaB'
        m_s = re.match(r'^(.+?)\s*[-–]*([AB])$', t0)
        if m_s and not re.search(r'\bside\b', m_s.group(1), re.I):
            s_clean = re.sub(r'(\d)([a-zA-Z])', r'\1 \2', m_s.group(1))
            s_clean = re.sub(r'\b57\d{2}\b|\[[^\]]*\]|\bpg\.?\s*[\d-]+', ' ', s_clean, flags=re.I)
            s_clean = re.sub(r'[^a-z0-9\u0590-\u05ff]+', ' ', s_clean.lower()).strip()
            if s_clean:
                return f"lsuf:{s_clean}", m_s.group(2).upper(), f"{c_pre}{m_s.group(1).strip()}".strip()
        return None, None, ""

    pair_seq = 0
    by_gid_pair = defaultdict(list)
    for x in unified:
        by_gid_pair[x["gid"]].append(x)
    for gid, arr in by_gid_pair.items():
        if len(arr) < 2:
            continue
        buckets = defaultdict(list)
        for x in arr:
            st, sd, disp = ab_pair_key_and_title(x)
            if st:
                buckets[st].append((sd, disp, x))
        for st, grp in buckets.items():
            if len(grp) != 2:
                continue
            sides_set = {s for s, _, _ in grp}
            if sides_set == {"A", "B"}:
                pair_a = next(g for g in grp if g[0] == "A")
                pair_b = next(g for g in grp if g[0] == "B")
            elif sides_set == {None, "B"}:
                pair_a = next(g for g in grp if g[0] is None)
                pair_b = next(g for g in grp if g[0] == "B")
            elif sides_set == {"A", None}:
                pair_a = next(g for g in grp if g[0] == "A")
                pair_b = next(g for g in grp if g[0] is None)
            else:
                continue
            pair_seq += 1
            pk_id = f"p{pair_seq}"
            _, disp_a, it_a = pair_a
            _, disp_b, it_b = pair_b
            # Prefer longer descriptive disp (with ctx prefix or [note]) if one has extra detail
            best_disp = disp_a if len(disp_a) >= len(disp_b) else disp_b
            # Avoid ending in stray dash/space
            best_disp = re.sub(r'\s*[-—–]+\s*$', '', best_disp).strip()
            it_a["pk"], it_a["sd"], it_a["pt"] = pk_id, "A", best_disp
            it_b["pk"], it_b["sd"], it_b["pt"] = pk_id, "B", best_disp
            base_ord = it_a.get("ord") or it_b.get("ord") or 0
            it_a["ord"] = base_ord
            if (it_b.get("ord") or 0) <= base_ord:
                it_b["ord"] = base_ord + 1
        # Second pass on still-unpaired items in this gid (optional sub-index / punctuation variance)
        unp_buckets = defaultdict(list)
        for x in arr:
            if not x.get("pk"):
                st, sd, disp = loose_ab_key(x)
                if st:
                    unp_buckets[st].append((sd, disp, x))
        for st, grp in unp_buckets.items():
            if len(grp) == 2 and {g[0] for g in grp} == {"A", "B"}:
                pair_a = next(g for g in grp if g[0] == "A")
                pair_b = next(g for g in grp if g[0] == "B")
                pair_seq += 1
                pk_id = f"p{pair_seq}"
                _, disp_a, it_a = pair_a
                _, disp_b, it_b = pair_b
                best_disp = re.sub(r'\s*[-—–]+\s*$', '', (disp_a if len(disp_a) >= len(disp_b) else disp_b)).strip()
                it_a["pk"], it_a["sd"], it_a["pt"] = pk_id, "A", best_disp
                it_b["pk"], it_b["sd"], it_b["pt"] = pk_id, "B", best_disp
                base_ord = it_a.get("ord") or it_b.get("ord") or 0
                it_a["ord"] = base_ord
                if (it_b.get("ord") or 0) <= base_ord:
                    it_b["ord"] = base_ord + 1
        # Fallback: if an entire gid folder has only 2 tracks and they are unambiguously Side A + Side B
        if len(arr) == 2 and all(not x.get("pk") for x in arr):
            res0 = ab_pair_key_and_title(arr[0])
            res1 = ab_pair_key_and_title(arr[1])
            if {res0[1], res1[1]} == {"A", "B"}:
                pair_a, disp_a = (arr[0], res0[2]) if res0[1] == "A" else (arr[1], res1[2])
                pair_b, disp_b = (arr[1], res1[2]) if res0[1] == "A" else (arr[0], res0[2])
                pair_seq += 1
                pk_id = f"p{pair_seq}"
                best_disp = disp_a if len(disp_a) >= len(disp_b) else disp_b
                best_disp = re.sub(r'\s*[-—–]+\s*$', '', best_disp).strip()
                pair_a["pk"], pair_a["sd"], pair_a["pt"] = pk_id, "A", best_disp
                pair_b["pk"], pair_b["sd"], pair_b["pt"] = pk_id, "B", best_disp
                base_ord = pair_a.get("ord") or pair_b.get("ord") or 0
                pair_a["ord"] = base_ord
                if (pair_b.get("ord") or 0) <= base_ord:
                    pair_b["ord"] = base_ord + 1

    # Inject probed audio/video durations from raw_cache/durations_cache.json
    dur_cache_path = os.path.join(BASE_DIR, "raw_cache", "durations_cache.json")
    if os.path.exists(dur_cache_path):
        try:
            dur_cache = json.load(open(dur_cache_path, encoding="utf-8"))
            dur_applied = 0
            for x in unified:
                if not (x.get("d") or 0) > 0:
                    dv = dur_cache.get(x["id"], 0)
                    if isinstance(dv, int) and dv > 0:
                        x["d"] = dv
                        dur_applied += 1
            if dur_applied:
                print(f"[Durations] Applied {dur_applied} probed durations")
        except Exception as e:
            print("WARN loading durations_cache.json:", e)

    if HIDE_PDF_AND_TEXT_BOOKS:
        unified = [
            it for it in unified
            if it.get("cat") != "ספרים וכתבים (PDF)"
            and it.get("src") not in ("hebrewbooks", "melukat")
            and (it.get("au") or it.get("dr") or it.get("vi"))
        ]
        for it in unified:
            if it.get("f"):
                it["f"] = [fmt for fmt in it["f"] if fmt != "pdf"]
            it.pop("pd", None)
            it.pop("pl", None)

    # Sort unified cleanly so tracks within each gid are in exact ascending order!
    source_priority = {
        "hebrewbooks": 0, "podcast_tanya": 1, "podcast_fabrenguen": 2, "otzer": 3,
        "merkaz_anash": 4, "monsey": 5, "melukat": 6, "podcast_study": 7,
        "podcast_chazara": 8, "video_chasidut": 9, "youtube": 10, "heichal": 11, "gdrive": 12, "r2_archive": 13,
    }
    unified.sort(key=lambda x: (source_priority.get(x["src"], 99), x["gid"], x["ord"], x["t"]))

    # Unify verified duplicates (acoustic fingerprints + exact identical media IDs) while keeping copies accessible
    by_id_dup = {x["id"]: x for x in unified}
    gid_sizes_dup = defaultdict(int)
    for x in unified:
        gid_sizes_dup[x["gid"]] += 1

    dup_edge_meta = {}  # tuple(sorted([id1, id2])) -> (sim_pct, kind)
    dup_pair_rows = {}  # tuple(sorted([id1, id2])) -> raw audio_dupes row
    dupes_json_path = os.path.join(BASE_DIR, "scripts", "audio_dupes.json")
    if os.path.exists(dupes_json_path):
        try:
            d_data = json.load(open(dupes_json_path, encoding="utf-8"))
            for row in d_data.get("pairs", []):
                ida, idb = row.get("a"), row.get("b")
                if ida in by_id_dup and idb in by_id_dup and ida != idb:
                    ia, ib = by_id_dup[ida], by_id_dup[idb]
                    if ia.get("pk") and ia["pk"] == ib.get("pk"):
                        continue
                    k = (ida, idb) if ida < idb else (idb, ida)
                    sim_pct = int(round(min(1.0, float(row.get("sim", 0))) * 100))
                    knd = row.get("kind", "")
                    prev = dup_edge_meta.get(k)
                    if not prev or (prev[1] == "partial_overlap" and knd != "partial_overlap") or (knd != "partial_overlap" and sim_pct > prev[0]):
                        dup_edge_meta[k] = (sim_pct, knd)
                        dup_pair_rows[k] = row
        except Exception as e:
            print("WARN loading audio_dupes.json:", e)

    contain_edges = {}  # (q, t) -> metrics dict
    low_speech_tracks = {}  # id -> active speech seconds
    contain_json_path = os.path.join(BASE_DIR, "scripts", "audio_containment.json")
    if os.path.exists(contain_json_path):
        try:
            c_data = json.load(open(contain_json_path, encoding="utf-8"))
            for ce in c_data.get("edges", []):
                contain_edges[(ce["q"], ce["t"])] = ce
            low_speech_tracks = c_data.get("low_speech", {})
        except Exception as e:
            print("WARN loading audio_containment.json:", e)

    media_seen = {}
    for x in unified:
        m_keys = []
        if x.get("au"):
            m_keys.append(("au", x["au"].strip().lower()))
        if x.get("vi"):
            m_keys.append(("vi", x["vi"].strip().lower()))
        if x.get("dr"):
            m_dr = re.search(r"/d/([a-zA-Z0-9_-]{15,})", x["dr"])
            m_keys.append(("dr", m_dr.group(1) if m_dr else x["dr"].strip()))
        for mk in m_keys:
            prev = media_seen.get(mk)
            if prev and prev["id"] != x["id"] and not (x.get("pk") and x["pk"] == prev.get("pk")):
                k = (prev["id"], x["id"]) if prev["id"] < x["id"] else (x["id"], prev["id"])
                dup_edge_meta[k] = (100, "exact_url")
            else:
                media_seen[mk] = x

    # Complete-linkage clique clustering on full equivalent edges prevents transitive bridge collapses across compilation tapes
    adj_full = defaultdict(set)
    pair_sims = {}
    for (ida, idb), (spct, knd) in dup_edge_meta.items():
        pair_sims[(ida, idb)] = spct
        if knd == "partial_overlap":
            continue
        da = by_id_dup[ida].get("d") or 0
        db = by_id_dup[idb].get("d") or 0
        if da > 0 and db > 0 and max(da, db) > 1.70 * min(da, db):
            continue
        adj_full[ida].add(idb)
        adj_full[idb].add(ida)

    def edge_tier(ida, idb):
        da, db = by_id_dup[ida].get("d") or 0, by_id_dup[idb].get("d") or 0
        if da <= 0 or db <= 0:
            return 1
        r = max(da, db) / min(da, db)
        return 2 if r <= 1.15 else (1 if r <= 1.35 else 0)

    sorted_edges = sorted(
        dup_edge_meta.items(),
        key=lambda kv: (
            0 if kv[1][1] == "partial_overlap" else 1,
            edge_tier(kv[0][0], kv[0][1]),
            kv[1][0],
            -abs((by_id_dup[kv[0][0]].get("d") or 0) - (by_id_dup[kv[0][1]].get("d") or 0)),
        ),
        reverse=True,
    )

    cid_of = {}
    clique_ids = {}
    next_cid = 0
    for (ida, idb), (spct, knd) in sorted_edges:
        if idb not in adj_full.get(ida, ()):
            continue
        ca, cb = cid_of.get(ida), cid_of.get(idb)
        if ca is None and cb is None:
            next_cid += 1
            cid_of[ida] = cid_of[idb] = next_cid
            clique_ids[next_cid] = [ida, idb]
        elif ca is not None and cb is None:
            mem = clique_ids[ca]
            if all(idb in adj_full[u] and not (by_id_dup[idb].get("pk") and by_id_dup[idb]["pk"] == by_id_dup[u].get("pk")) for u in mem):
                ds = [by_id_dup[u].get("d") or 0 for u in mem + [idb] if (by_id_dup[u].get("d") or 0) > 0]
                if not ds or max(ds) <= 1.70 * min(ds):
                    cid_of[idb] = ca
                    mem.append(idb)
        elif ca is None and cb is not None:
            mem = clique_ids[cb]
            if all(ida in adj_full[u] and not (by_id_dup[ida].get("pk") and by_id_dup[ida]["pk"] == by_id_dup[u].get("pk")) for u in mem):
                ds = [by_id_dup[u].get("d") or 0 for u in mem + [ida] if (by_id_dup[u].get("d") or 0) > 0]
                if not ds or max(ds) <= 1.70 * min(ds):
                    cid_of[ida] = cb
                    mem.append(ida)
        elif ca != cb:
            ma, mb = clique_ids[ca], clique_ids[cb]
            if all(v in adj_full[u] and not (by_id_dup[u].get("pk") and by_id_dup[u]["pk"] == by_id_dup[v].get("pk")) for u in ma for v in mb):
                ds = [by_id_dup[u].get("d") or 0 for u in ma + mb if (by_id_dup[u].get("d") or 0) > 0]
                if not ds or max(ds) <= 1.70 * min(ds):
                    for v in mb:
                        cid_of[v] = ca
                        ma.append(v)
                    del clique_ids[cb]

    dup_clusters = {cid: [by_id_dup[nid] for nid in nids] for cid, nids in clique_ids.items()}

    DUP_SRC_RANK = {
        "heichal": 10, "podcast_chazara": 9, "podcast_tanya": 9, "podcast_fabrenguen": 9,
        "podcast_study": 8, "merkaz_anash": 8, "monsey": 8, "otzer": 6,
        "gdrive": 5, "youtube": 4, "melukat": 3, "video_chasidut": 2, "hebrewbooks": 1,
    }
    def dup_primary_score(x):
        sec = x.get("sec") or ""
        has_specific_sec = 1 if (sec and not re.match(r"^(?:מאמרי\s+ת|Drive|0\d{2}(?:$|\s*[-–])|\d{4}\b|[0-9-]+$|אוצר החסידות$)", sec)) else 0
        has_rashab_yr = bool(re.search(r"\b56(?:4\d|5\d|6\d|7\d|80)\b|תר(?:נ|ס|ע|מ)[״\"'׳]?[א-ת]", x.get("t") or ""))
        rebbe_match = 0 if (has_rashab_yr and x.get("r") == 'כ"ק אדמו"ר') else 1
        s_rank = DUP_SRC_RANK.get(x.get("src", ""), 0)
        # Among non-canonical tiers (Drive/Otzer/Video, s_rank <= 6), prefer full-length masters over half-cassettes
        dur_tier = int((x.get("d") or 0) // 180) if s_rank <= 6 else 0
        return (
            1 if x.get("au") else 0,
            rebbe_match,
            s_rank,
            dur_tier,
            has_specific_sec,
            1 if x.get("ma") else 0,
            1 if gid_sizes_dup[x["gid"]] >= 2 else 0,
            1 if x.get("pk") else 0,
            1 if x.get("y") else 0,
            len(x.get("t") or ""),
        )

    # Phase A: Pick primary for each complete-linkage clique, then apply Series-Coherence + Whole-Segment Containment passes
    def _series_key_dup(x):
        if x.get("ts"):
            return (x.get("b") or "", f"ts::{x['ts']}")
        return (x.get("b") or "", f"gid::{x.get('gid') or x.get('ser') or x['id']}")

    cluster_members = {}  # root_id -> list of dicts
    node_root = {x["id"]: x["id"] for x in unified}
    for _cid, clus in dup_clusters.items():
        if len(clus) < 2:
            continue
        clus.sort(key=dup_primary_score, reverse=True)
        root_x = clus[0]
        cluster_members[root_x["id"]] = list(clus)
        for m in clus:
            node_root[m["id"]] = root_x["id"]
    for x in unified:
        if x["id"] not in node_root or (node_root[x["id"]] == x["id"] and x["id"] not in cluster_members):
            cluster_members[x["id"]] = [x]
            node_root[x["id"]] = x["id"]

    # Pass B1: Series-coherence swap (fixes 1-2 zombie winners inside an otherwise swallowed small series)
    ser_orig_dup = Counter(_series_key_dup(x) for x in unified)
    ser_act_dup = Counter(_series_key_dup(by_id_dup[r]) for r in cluster_members)
    for rid in list(cluster_members.keys()):
        mem = cluster_members[rid]
        if len(mem) < 2:
            continue
        ir = by_id_dup[rid]
        rsk = _series_key_dup(ir)
        if ser_act_dup[rsk] <= 3 and ser_orig_dup[rsk] >= 3:
            cands = []
            ir_rank = DUP_SRC_RANK.get(ir.get("src", ""), 0)
            for m in mem:
                if m["id"] == rid:
                    continue
                msk = _series_key_dup(m)
                if (
                    ser_act_dup[msk] >= max(5, 3 * ser_act_dup[rsk])
                    and DUP_SRC_RANK.get(m.get("src", ""), 0) >= ir_rank
                    and min(m.get("d") or 0, ir.get("d") or 0) >= 0.85 * max(1, m.get("d") or 0, ir.get("d") or 0)
                ):
                    cands.append((ser_act_dup[msk], DUP_SRC_RANK.get(m.get("src", ""), 0), m))
            if cands:
                cands.sort(key=lambda t: (t[0], t[1]), reverse=True)
                best_m = cands[0][2]
                cluster_members[best_m["id"]] = cluster_members.pop(rid)
                for mm in mem:
                    node_root[mm["id"]] = best_m["id"]
                ser_act_dup[rsk] -= 1
                ser_act_dup[_series_key_dup(best_m)] += 1

    # Build neighbor index from dup_pair_rows + contain_edges
    contain_adj = defaultdict(set)
    for (ida, idb) in dup_pair_rows:
        contain_adj[ida].add(idb)
        contain_adj[idb].add(ida)
    for (q, t) in contain_edges:
        contain_adj[q].add(t)
        contain_adj[t].add(q)

    def _pair_iv_in_target(q_id, p_id, pr):
        iq, ip = by_id_dup[q_id], by_id_dup[p_id]
        dq, dp = float(iq.get("d") or 0), float(ip.get("d") or 0)
        if dq <= 0 or dp <= 0 or not pr:
            return None
        if pr.get("anchors", 0) < 2 or pr.get("kind") == "partial_overlap" or float(pr.get("sim", 0)) < 0.72:
            return None
        sp = float(pr.get("spd", 1.0) or 1.0)
        off = float(pr.get("off_s", 0.0))
        if q_id > p_id:
            off = -off / sp
            sp = 1.0 / sp
        s0 = max(0.0, off)
        e0 = min(dp, off + dq * sp)
        if e0 <= s0:
            return None
        return (s0, e0, (e0 - s0) / max(1.0, dq * sp), (e0 - s0))

    def _is_contained_in(q_id, p_id):
        iq, ip = by_id_dup[q_id], by_id_dup[p_id]
        dq, dp = iq.get("d") or 0, ip.get("d") or 0
        if dq <= 0 or dp <= 0:
            return (False, 0.0)
        ce = contain_edges.get((q_id, p_id))
        k = (q_id, p_id) if q_id < p_id else (p_id, q_id)
        pr = dup_pair_rows.get(k)
        if ce:
            qc, nq, nh = ce.get("qcov", 0), ce.get("nq", 0), ce.get("nh", 0)
            fs, fe, after_s = ce.get("fs", 1.0), ce.get("fe", 0.0), ce.get("after_s", 999)
            sim, zv = ce.get("sim", 0), ce.get("z", 0)
            q_act = ce.get("q_act") or dq
            if qc >= 0.72 and (nh >= 2 or (nq <= 2 and sim >= 0.78 and zv >= 8.0)):
                return (True, qc)
            if 0.42 <= qc < 0.72 and fs <= 0.25 and fe >= 0.75 and nh >= 4 and sim >= 0.78:
                return (True, qc)
            if fs <= 0.15 and nh >= 2 and sim >= 0.75 and after_s <= 60 and dp >= dq * 1.15:
                return (True, qc + 0.20)
            # Trailing/leading silent cassette padding: real active speech is >=85% covered inside P
            if 120 <= q_act <= dq * 0.78 and nh >= 2 and sim >= 0.78 and pr and pr.get("anchors", 0) >= 2:
                iv = _pair_iv_in_target(q_id, p_id, pr)
                if iv and iv[3] >= 0.85 * q_act:
                    return (True, iv[3] / q_act)
        iv = _pair_iv_in_target(q_id, p_id, pr)
        if iv and iv[2] >= 0.78:
            return (True, iv[2])
        return (False, 0.0)

    # Pass B2: Contained-segment attachment (2 passes allow clean raw-Drive sub-clips to chain via half-tapes -> canonical masters)
    for _pass_b2_iter in range(2):
        for q_root in sorted(list(cluster_members.keys()), key=lambda r: by_id_dup[r].get("d") or 0):
            mem_q = cluster_members.get(q_root)
            if not mem_q or len(mem_q) > 8:
                continue
            all_raw_q = all(DUP_SRC_RANK.get(m.get("src", ""), 0) <= 5 for m in mem_q)
            if len(mem_q) > 2 and not all_raw_q:
                continue
            iq = by_id_dup[q_root]
            q_sk = _series_key_dup(iq)
            dq = iq.get("d") or 0
            q_rank = DUP_SRC_RANK.get(iq.get("src", ""), 0)
            cand_prs = {node_root.get(nb) for m in mem_q for nb in contain_adj.get(m["id"], ())}
            best_target = None
            for p_root in cand_prs:
                if not p_root or p_root == q_root or p_root not in cluster_members:
                    continue
                ip = by_id_dup[p_root]
                dp = ip.get("d") or 0
                if _series_key_dup(ip) == q_sk and (max(dq, dp) / max(1, min(dq, dp))) > 1.30:
                    continue
                p_rank = DUP_SRC_RANK.get(ip.get("src", ""), 0)
                if len(mem_q) > 2 and p_rank < 8:
                    continue
                if q_rank > p_rank and not (q_rank <= 5 and dp >= dq * 1.15):
                    continue
                if q_rank == p_rank and dp < dq * 0.90:
                    continue
                best_ok = (False, 0.0)
                q_cands = [iq] + [m for m in mem_q if m["id"] != q_root and min(m.get("d") or 0, dq) >= 0.85 * max(1, m.get("d") or 0, dq)]
                for mq in q_cands:
                    for mpb in cluster_members[p_root]:
                        if mpb["id"] != p_root and not (min(mpb.get("d") or 0, dp) >= 0.88 * max(1, mpb.get("d") or 0, dp) or (p_rank >= 8 and iq.get("b") == ip.get("b"))):
                            continue
                        ok, sc = _is_contained_in(mq["id"], mpb["id"])
                        if ok and sc > best_ok[1]:
                            best_ok = (ok, sc)
                if not best_ok[0]:
                    continue
                score = (p_rank * 1000) + (best_ok[1] * 100) + dp * 0.001
                if best_target is None or score > best_target[0]:
                    best_target = (score, p_root)
            if best_target:
                p_root = best_target[1]
                # Only attach extra sibling in mem_q if its pk differs from p_root's pk
                p_pk = by_id_dup[p_root].get("pk")
                for mm in cluster_members.pop(q_root):
                    if p_pk and mm.get("pk") == p_pk:
                        continue
                    node_root[mm["id"]] = p_root
                    cluster_members[p_root].append(mm)

    # Pass B3: Composite Drive/Video file L covered >= 80% by union of >= 2 shorter tracks (at least 1 canonical s_rank >= 6)
    for L_root in list(cluster_members.keys()):
        mem_L = cluster_members.get(L_root)
        if not mem_L or len(mem_L) > 2:
            continue
        iL = by_id_dup[L_root]
        dL = float(iL.get("d") or 0)
        if dL <= 0 or DUP_SRC_RANK.get(iL.get("src", ""), 0) > 6:
            continue
        by_P = {}
        for nb in contain_adj.get(L_root, ()):
            P = node_root.get(nb)
            if not P or P == L_root or P not in cluster_members:
                continue
            iP = by_id_dup[P]
            dP = float(iP.get("d") or 0)
            p_rank = DUP_SRC_RANK.get(iP.get("src", ""), 0)
            if p_rank < 5 or dP >= dL * 0.90:
                continue
            targets = {P, nb} if min(by_id_dup[nb].get("d") or 0, dP) >= 0.88 * max(1, by_id_dup[nb].get("d") or 0, dP) else {P}
            for target_p in targets:
                k = (target_p, L_root) if target_p < L_root else (L_root, target_p)
                iv = _pair_iv_in_target(target_p, L_root, dup_pair_rows.get(k))
                if iv and iv[3] >= 0.55 * (by_id_dup[target_p].get("d") or dP):
                    by_P.setdefault(P, []).append((iv[0], iv[1], p_rank, dP))
                ce = contain_edges.get((target_p, L_root))
                if ce and ce.get("nh", 0) >= 4 and ce.get("qcov", 0) >= 0.60 and float(ce.get("sim", 0)) >= 0.74 and ce.get("t_ivs"):
                    tivs = sorted(ce["t_ivs"])
                    grp = []
                    for s, e in tivs:
                        if not grp or s > grp[-1][1] + 420:
                            grp.append([s, e])
                        else:
                            grp[-1][1] = max(grp[-1][1], e)
                    for s, e in grp:
                        by_P.setdefault(P, []).append((s, min(dL, e, s + dP * 1.10), p_rank, dP))
        if len(by_P) >= 2 and any(any(r >= 6 for _, _, r, _ in ivs) for ivs in by_P.values()):
            all_ivs = sorted([(s, e) for ivs in by_P.values() for s, e, _, _ in ivs])
            mrg = []
            for s, e in all_ivs:
                if not mrg or s > mrg[-1][1] + 120:
                    mrg.append([s, e])
                else:
                    mrg[-1][1] = max(mrg[-1][1], e)
            cov_s = sum(e - s for s, e in mrg)
            if cov_s / dL >= 0.80:
                best_P = sorted([(max(r for _, _, r, _ in ivs), by_id_dup[P].get("d") or 0, P) for P, ivs in by_P.items()], reverse=True)[0][2]
                for mm in cluster_members.pop(L_root):
                    node_root[mm["id"]] = best_P
                    cluster_members[best_P].append(mm)

    # Pass B4: Near-blank Side-B cassettes (<=90s speech) whose Side-A pk mate merged into canonical master P,
    # plus completely dead-air (low_speech==0, quiet hiss std<0.36) archive tracks inside >=65%-absorbed series
    pk_active_mate_target = {}
    for rid, mem in cluster_members.items():
        if len(mem) >= 2:
            for m in mem[1:]:
                if m.get("pk") and DUP_SRC_RANK.get(by_id_dup[rid].get("src", ""), 0) >= 6:
                    pk_active_mate_target[m["pk"]] = rid
    for rid in list(cluster_members.keys()):
        if len(cluster_members.get(rid) or []) != 1:
            continue
        ir = by_id_dup[rid]
        if ir.get("pk") and ir["pk"] in pk_active_mate_target and rid in low_speech_tracks and low_speech_tracks[rid] <= 90:
            p_root = pk_active_mate_target[ir["pk"]]
            if p_root != rid and p_root in cluster_members and _series_key_dup(ir) != _series_key_dup(by_id_dup[p_root]):
                for mm in cluster_members.pop(rid):
                    node_root[mm["id"]] = p_root
                    cluster_members[p_root].append(mm)

    sig_db_path = os.path.join(CACHE_DIR, "audio_sigs.sqlite")
    if os.path.exists(sig_db_path):
        import sqlite3, zlib, array, math
        sk_groups_b4 = defaultdict(list)
        for x in unified:
            sk_groups_b4[_series_key_dup(x)].append(x)
        silent_cands = []
        for s_key, lst in sk_groups_b4.items():
            if len(lst) < 4:
                continue
            act_in_s = [x for x in lst if x["id"] in cluster_members]
            duped_in_s = [x for x in lst if x["id"] not in cluster_members]
            if len(duped_in_s) / len(lst) < 0.65:
                continue
            t_roots = Counter(node_root[x["id"]] for x in duped_in_s if DUP_SRC_RANK.get(by_id_dup[node_root[x["id"]]].get("src", ""), 0) >= 6)
            if not t_roots:
                continue
            top_t_root = t_roots.most_common(1)[0][0]
            for x in act_in_s:
                xid = x["id"]
                if xid in cluster_members and len(cluster_members[xid]) == 1 and (x.get("d") or 0) >= 600 and DUP_SRC_RANK.get(x.get("src", ""), 0) <= 5 and low_speech_tracks.get(xid, 999) == 0:
                    silent_cands.append((xid, top_t_root))
        if silent_cands:
            sconn = sqlite3.connect(sig_db_path, timeout=30)
            try:
                for xid, top_t_root in silent_cands:
                    if xid not in cluster_members or top_t_root not in cluster_members:
                        continue
                    row_s = sconn.execute("SELECT n_frames, q8 FROM sigs WHERE id=? AND status='ok'", (xid,)).fetchone()
                    if not row_s:
                        continue
                    nf_s, blob_s = row_s
                    arr_s = array.array("b")
                    arr_s.frombytes(zlib.decompress(blob_s))
                    if nf_s < 20 or len(arr_s) != nf_s * 6:
                        continue
                    band_stds = []
                    for c_idx in range(6):
                        col = arr_s[c_idx::6]
                        s1 = sum(col)
                        s2 = sum(v * v for v in col)
                        mu = s1 / nf_s
                        var = max(0.0, (s2 / nf_s) - (mu * mu)) / 400.0
                        band_stds.append(math.sqrt(var))
                    if (sum(band_stds) / 6.0) < 0.36:
                        for mm in cluster_members.pop(xid):
                            node_root[mm["id"]] = top_t_root
                            cluster_members[top_t_root].append(mm)
            finally:
                sconn.close()

    # Pass B5a: Release single/pair lower-tier stubs (<=2 original tracks, e.g. 1-track otzer) that stole a track from a >=5-track series
    ser_act_b5 = Counter(_series_key_dup(by_id_dup[r]) for r in cluster_members)
    for rid in list(cluster_members.keys()):
        mem = cluster_members.get(rid)
        if not mem or len(mem) < 2:
            continue
        ir = by_id_dup[rid]
        rsk = _series_key_dup(ir)
        if ser_orig_dup[rsk] <= 2 and DUP_SRC_RANK.get(ir.get("src", ""), 0) <= 6:
            cands = [
                m for m in mem[1:]
                if _series_key_dup(m) != rsk
                and ser_orig_dup[_series_key_dup(m)] >= 5
                and ser_act_b5[_series_key_dup(m)] >= 4
                and (m.get("b") == ir.get("b") or (m.get("r") and m.get("r") == ir.get("r")))
                and not (m.get("pk") and any(o["id"] != m["id"] and o.get("pk") == m["pk"] for o in mem))
            ]
            if cands:
                cands.sort(key=lambda m: (ser_act_b5[_series_key_dup(m)], ser_orig_dup[_series_key_dup(m)], DUP_SRC_RANK.get(m.get("src", ""), 0)), reverse=True)
                cand_m = cands[0]
                msk = _series_key_dup(cand_m)
                cluster_members[cand_m["id"]] = cluster_members.pop(rid)
                for mm in mem:
                    node_root[mm["id"]] = cand_m["id"]
                ser_act_b5[rsk] -= 1
                ser_act_b5[msk] += 1
                print(f"[Pass B5a] Yielded stub {ir['id']} ({ir['t']}) -> {cand_m['id']} ({cand_m['t']})")

    # Pass B5b: Preserve a complete continuous series Q when 100% of an incomplete series P's active tracks sit inside Q's clips while Q still has >=20 tracks uncovered
    p_active_by_sk = defaultdict(list)
    q_clusters_by_sk = defaultdict(set)
    for rid, mem in cluster_members.items():
        p_active_by_sk[_series_key_dup(by_id_dup[rid])].append(rid)
        for m in mem:
            q_clusters_by_sk[_series_key_dup(m)].add(rid)

    for p_sk, p_rids in list(p_active_by_sk.items()):
        if len(p_rids) < 5 or (p_rids and by_id_dup[p_rids[0]].get("cat") != "ספרים"):
            continue
        # Count how many of p_rids contain members of each candidate Q_sk
        q_hit_counts = Counter()
        for prid in p_rids:
            seen_qsk = {_series_key_dup(m) for m in cluster_members.get(prid, [])}
            for qsk in seen_qsk:
                if qsk != p_sk and qsk[0] == p_sk[0]:
                    q_hit_counts[qsk] += 1
        for q_sk, hits in q_hit_counts.most_common():
            if hits < len(p_rids):
                continue
            q_act_rids = p_active_by_sk.get(q_sk, [])
            if len(q_act_rids) < 20 or ser_orig_dup[q_sk] < 2 * len(p_rids):
                continue
            # Swap each P_sk cluster root -> primary member of Q_sk (releasing any distinct-pk Side B of Q_sk!)
            swapped = 0
            for prid in list(p_rids):
                mem = cluster_members.get(prid)
                if not mem:
                    continue
                q_mems = sorted([m for m in mem if _series_key_dup(m) == q_sk], key=lambda x: (x.get("ord") or 0, x.get("t") or ""))
                if not q_mems:
                    continue
                q_pri = q_mems[0]
                released_mates = []
                seen_pks = {q_pri.get("pk")} if q_pri.get("pk") else set()
                kept = []
                for mm in mem:
                    if mm["id"] == q_pri["id"]:
                        continue
                    if _series_key_dup(mm) == q_sk and mm.get("pk") and mm["pk"] not in seen_pks:
                        seen_pks.add(mm["pk"])
                        released_mates.append(mm)
                    else:
                        kept.append(mm)
                # Re-home Side-B duplicates (sd=="B") onto matching released Side-B mate when clean
                b_mate = next((rm for rm in released_mates if rm.get("sd") == "B"), None)
                kept_pri = [q_pri]
                kept_b = [b_mate] if b_mate else []
                for mm in kept:
                    if b_mate and mm.get("sd") == "B" and (mm.get("src") == "gdrive") and (max(mm.get("d") or 0, b_mate.get("d") or 0) <= 1.15 * max(1, min(mm.get("d") or 0, b_mate.get("d") or 0))):
                        kept_b.append(mm)
                    else:
                        kept_pri.append(mm)
                cluster_members.pop(prid)
                cluster_members[q_pri["id"]] = kept_pri
                for km in kept_pri:
                    node_root[km["id"]] = q_pri["id"]
                for rm in released_mates:
                    rm_mem = kept_b if (b_mate and rm["id"] == b_mate["id"]) else [rm]
                    cluster_members[rm["id"]] = rm_mem
                    for xm in rm_mem:
                        node_root[xm["id"]] = rm["id"]
                swapped += 1
            print(f"[Pass B5b] Unified complete series {q_sk[1]} ({ser_orig_dup[q_sk]} tracks) over partial {p_sk[1]} ({len(p_rids)} tracks, swapped {swapped})")
            break

    # Hebrew names for titles that arrive in English (scripts/hebrew_names.py); source title kept in "ot"
    name_log, name_unknown = hebrew_names.hebraize(unified)
    for why, n in name_log.most_common():
        print(f"[names] {n:5d}  {why}")
    for lab, n in name_unknown.most_common(40):
        print(f"[names] not translated ({n}): {lab}")

    dup_unified_count = 0
    for root_id, clus in cluster_members.items():
        if len(clus) < 2:
            continue
        pri = by_id_dup[root_id]
        pri_label = pri.get("pt") or pri["t"]
        pri_dups = []
        for d in clus:
            if d["id"] == pri["id"]:
                continue
            if pri.get("pk") and pri["pk"] == d.get("pk"):
                continue
            if not pri.get("sy") and d.get("sy"):
                pri["sy"] = d["sy"]
                if d.get("syn"):
                    pri["syn"] = d["syn"]
                if d.get("sdec"):
                    pri["sdec"] = d["sdec"]
            elif pri.get("sy") and not pri.get("syn") and d.get("syn"):
                pri["syn"] = d["syn"]
                if d.get("sdec") and not pri.get("sdec"):
                    pri["sdec"] = d["sdec"]
            if pri.get("b") != "התוועדויות חסידים וזיכרונות" and not pri.get("y") and d.get("y"):
                pri["y"] = list(d["y"])
                pri["yn"] = d.get("yn") or 0
                pri["decs"] = list(d.get("decs") or [])
            if not pri.get("p") and d.get("p"):
                pri["p"] = d["p"]
            if pri.get("cat") != "ניגונים":
                pri_l = pri.get("l") or []
                dup_l = d.get("l") or []
                if not pri_l and dup_l:
                    pri["l"] = list(dup_l)
                elif (
                    "he" not in pri_l
                    and "he" in dup_l
                    and pri.get("src") in ("heichal", "gdrive", "podcast_study", "monsey", "merkaz_anash")
                    and d.get("src") in ("otzer", "podcast_fabrenguen", "podcast_tanya", "gdrive", "video_chasidut", "youtube")
                ):
                    pri["l"] = ["he"]
            if not pri.get("loc") and d.get("loc"):
                pri["loc"] = d["loc"]
            if not pri.get("vi") and d.get("vi"):
                pri["vi"] = d["vi"]
                if "video" not in pri.get("f", []):
                    pri.setdefault("f", []).append("video")
            k = (pri["id"], d["id"]) if pri["id"] < d["id"] else (d["id"], pri["id"])
            spct = pair_sims.get(k, 0)
            d["dupOf"] = pri["id"]
            d["dupP"] = pri_label
            d["dupSrc"] = pri["src"]
            if spct >= 85:
                d["dupSim"] = spct
            preserve_cross_book_s = (
                d.get("cat") == "ספרים"
                and d.get("b") in ("ספר המאמרים מלוקט", "מאמרים (בלתי מוגה ותורת מנחם)", "ספרי המאמרים וקונטרסים")
            )
            cross_maamar_b = (
                d.get("cat") == "ספרים" and pri.get("cat") == "ספרים" and d.get("r") == pri.get("r")
                and {d.get("b"), pri.get("b")} == {"ספר המאמרים מלוקט", "מאמרים (בלתי מוגה ותורת מנחם)"}
            )
            same_book_b = (d.get("b") == pri.get("b") and d.get("cat") == pri.get("cat"))
            keep_meta = same_book_b or cross_maamar_b or preserve_cross_book_s
            keep_cross_fields = cross_maamar_b or preserve_cross_book_s
            d_entry = {
                ek: ev for ek, ev in (
                    ("id", d["id"]),
                    ("t", d["t"]),
                    ("src", d["src"]),
                    ("gid", d["gid"]),
                    ("d", d.get("d", 0)),
                    ("au", d.get("au", "")),
                    ("dr", d.get("dr", "")),
                    ("vi", d.get("vi", "")),
                    ("pg", d.get("pg", "")),
                    ("dl", d.get("dl", "")),
                    ("sim", spct if spct >= 85 else 0),
                    ("cat", d.get("cat") if (keep_meta and d.get("cat") != pri.get("cat")) else ""),
                    ("r", d.get("r") if (keep_meta and (d.get("r") != pri.get("r") or d.get("cat") != pri.get("cat"))) else ""),
                    ("b", d.get("b") if keep_meta else ""),
                    ("v", d.get("v") if (keep_cross_fields or (same_book_b and d.get("v") != pri.get("v"))) else ""),
                    ("sec", d.get("sec") if (keep_cross_fields or (same_book_b and d.get("sec") != pri.get("sec"))) else ""),
                    ("ma", d.get("ma") if (keep_cross_fields or (same_book_b and d.get("ma") != pri.get("ma"))) else ""),
                ) if ev not in ("", 0, None)
            }
            if d_entry.get("src") == "gdrive" and d_entry.get("dr") and d_entry.get("dl", "").startswith("https://drive.google.com/uc?export=download"):
                d_entry.pop("dl", None)
            pri_dups.append(d_entry)
            dup_unified_count += 1
        if pri_dups:
            pri["dups"] = pri_dups

    for why, n in curate.by_sound(unified).items():
        print(f"[curate] {n:5d}  {why}")
    for why, n in curate.mark_unknown(unified).items():
        print(f"[curate] {n:5d}  {why}")

    # Explicit verified direct R2 streaming URLs for Bati Legani 5727 (Hebrew, 2-part series)
    # Keep our unified 2-part series primary; both parts stream smoothly from Cloudflare R2.
    gd_b5727_1 = by_id_dup.get("gd_1f_BQ_akldwIeYbzx37HAvcvZloim-Ijb")
    gd_b5727_2 = by_id_dup.get("gd_1VonbUMP8GxiM2oOg6i6_7syTEYb6H2QC")
    if gd_b5727_1:
        gd_b5727_1["au"] = "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev/audio/melukat/bati-legani-5727-part-1.mp3"
    if gd_b5727_2:
        gd_b5727_2["au"] = "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev/audio/melukat/bati-legani-5727-part-2.mp3"
    oz_b5727_1 = by_id_dup.get("oz_8360")
    if gd_b5727_1 and oz_b5727_1 and not gd_b5727_1.get("dupOf") and not oz_b5727_1.get("dupOf"):
        oz_b5727_1["dupOf"] = gd_b5727_1["id"]
        oz_b5727_1["dupP"] = gd_b5727_1["t"]
        oz_b5727_1["dupSrc"] = gd_b5727_1["src"]
        oz_b5727_1["dupSim"] = 90
        gd_b5727_1.setdefault("dups", []).append({
            ek: ev for ek, ev in (
                ("id", oz_b5727_1["id"]),
                ("t", oz_b5727_1["t"]),
                ("src", oz_b5727_1["src"]),
                ("gid", oz_b5727_1["gid"]),
                ("d", oz_b5727_1.get("d", 0)),
                ("au", oz_b5727_1.get("au", "")),
                ("pg", oz_b5727_1.get("pg", "")),
                ("sim", 90),
            ) if ev not in ("", 0, None)
        })
        dup_unified_count += 1

    # Apply vetted high-confidence Hebrew language overrides from F:\ (Melukat 1-6 - Hebrew, sim >= 0.752)
    f_lang_ov_path = os.path.join(BASE_DIR, "scripts", "f_verified_lang_overrides.json")
    if os.path.exists(f_lang_ov_path):
        try:
            force_he_ids = set(json.load(open(f_lang_ov_path, encoding="utf-8")).get("force_he_ids") or [])
            he_ov_cnt = 0
            for it in unified:
                if it["id"] in force_he_ids and it.get("cat") != "ניגונים" and "he" not in (it.get("l") or []):
                    it["l"] = ["he"]
                    he_ov_cnt += 1
            print(f"Applied {he_ov_cnt} vetted F:\\ Hebrew language overrides")
        except Exception as e:
            print("WARN loading f_verified_lang_overrides.json:", e)

    sources_meta = {
        "heichal": {"name": "היכל מנחם (Chassidus App)", "url": "https://chassidus.com/rebyoel/"},
        "gdrive": {"name": "Google Drive — אוסף ר' יואל", "url": "https://drive.google.com/drive/folders/0B7BtXyKG9O_rQmdKOUd2U0owYk0?resourcekey=0-EZQ3wdHgQEgeD14j3cKLUQ&usp=drive_link"},
        "podcast_chazara": {"name": "פודקאסט חזרות הרבי", "url": "https://anchor.fm/s/da801cec/podcast/rss"},
        "podcast_tanya": {"name": "פודקאסט שיעורי תניא בעברית", "url": "https://anchor.fm/s/d53b97d4/podcast/rss"},
        "podcast_study": {"name": "Study Chassidus Podcast", "url": "https://anchor.fm/s/45ba83a4/podcast/rss"},
        "podcast_fabrenguen": {"name": "פודקאסט התוועדויות בעברית", "url": "https://anchor.fm/s/67553a2c/podcast/rss"},
        "video_chasidut": {"name": "וידאו חסידות.נט", "url": "http://video.chasidut.net/videos/load/hachozer"},
        "merkaz_anash": {"name": "מרכז אנ\"ש (Chassidus Perspective)", "url": "https://merkazanash.com/videos"},
        "monsey": {"name": "היכל מנחם מאנסי", "url": "https://heichalmenachemmonsey.org/cat/rabbunim/yoel-kahn/"},
        "melukat": {"name": "Project Melukat", "url": "https://projectmelukat.org/"},
        "youtube": {"name": "יוטיוב / סינון 770", "url": "https://sinun770.org/author/UCHNCfybOXvA1N3P1B1Eyg-A/"},
        "otzer": {"name": "אוצר החסידות", "url": "https://otzerhachassidus.com/%D7%9E%D7%92%D7%99%D7%93%D7%A9%D7%99%D7%A2%D7%95%D7%A8/%D7%94%D7%A8%D7%91-%D7%99%D7%95%D7%90%D7%9C-%D7%9B%D7%94%D7%9F/"},
        "hebrewbooks": {"name": "HebrewBooks (ספרים מודפסים)", "url": "https://hebrewbooks.org/54885"},
        "r2_archive": {"name": "ארכיון קול מנחם", "url": "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev"},
    }

    active_sources_meta = {
        k: v for k, v in sources_meta.items()
        if not HIDE_PDF_AND_TEXT_BOOKS or k not in ("hebrewbooks", "melukat")
    }
    active_cat_order = [c for c in CAT_ORDER if any(x["cat"] == c for x in unified)]
    active_cat_info = {c: CAT_INFO[c] for c in active_cat_order if c in CAT_INFO}

    payload = {
        "meta": {
            "totalCount": len(unified),
            "seriesCount": len(set(x["gid"] for x in unified)),
            "multiSeriesCount": sum(1 for k, g in defaultdict(int, ((x["gid"], 0) for x in unified)).items()),
            "sources": active_sources_meta,
            "catOrder": active_cat_order,
            "catInfo": active_cat_info,
            "rebbeOrder": REBBE_ORDER,
            "rebbeInfo": REBBE_INFO,
            "booksByRebbe": BOOKS_BY_REBBE,
            "bookInfo": BOOK_INFO,
        },
        "items": unified,
    }
    # Compute exact unique/multiSeries/dup/pdf counts before compacting empty fields
    active_unified = [x for x in unified if not x.get("dupOf")]
    gid_cnt = defaultdict(int)
    for x in active_unified:
        gid_cnt[x["gid"]] += 1
    payload["meta"]["uniqueCount"] = len(active_unified)
    payload["meta"]["dupCount"] = dup_unified_count
    payload["meta"]["seriesCount"] = len(gid_cnt)
    payload["meta"]["multiSeriesCount"] = sum(1 for c in gid_cnt.values() if c >= 2)
    payload["meta"]["pdfCount"] = sum(1 for x in active_unified if "pdf" in x.get("f", []))

    # Precompute series overlap telemetry per book for clean Browse "לפי סדרת שיעורים" UI
    def _dir_key_meta(x):
        bk = x.get("b") or ""
        if bk.startswith("תניא"):
            return (bk, x.get("ts") or x.get("ser") or "כללי")
        return (bk, x.get("gid") or x["id"])

    def _target_label_meta(pri):
        ts = pri.get("ts")
        if ts and ts != "כללי":
            return ts
        ser = pri.get("ser") or ""
        src_n = sources_meta.get(pri.get("src", ""), {}).get("name", "") or pri.get("src", "")
        if ser and not ser.startswith("Google Drive:") and ser != src_n:
            return ser
        bk = pri.get("b") or ""
        if not bk.startswith("תניא"):
            ma = pri.get("ma") or ""
            if ma:
                return ma
        if ser.startswith("Google Drive: "):
            tail = ser[14:].strip()
            if tail:
                return tail
        return src_n or pri.get("v") or ser

    dir_orig_cnt = Counter()
    dir_act_cnt = Counter()
    dir_dup_targets = defaultdict(Counter)
    for x in unified:
        if x.get("cat") != "ספרים":
            continue
        bk, dk = _dir_key_meta(x)
        mkey = f"{bk}\t{dk}"
        dir_orig_cnt[mkey] += 1
        if not x.get("dupOf"):
            dir_act_cnt[mkey] += 1
        else:
            pri = by_id_dup.get(x["dupOf"])
            if pri:
                dir_dup_targets[mkey][_target_label_meta(pri)] += 1

    series_dir_meta = {}
    for mkey, o_cnt in dir_orig_cnt.items():
        a_cnt = dir_act_cnt[mkey]
        d_cnt = o_cnt - a_cnt
        if a_cnt >= 1 and d_cnt >= 2 and (d_cnt / max(1, o_cnt)) >= 0.50:
            ranked_targets = dir_dup_targets[mkey].most_common(4)
            top_c = [lbl for lbl, cnt in ranked_targets if lbl and (cnt >= 2 or d_cnt < 6)][:2]
            if not top_c and ranked_targets:
                top_c = [ranked_targets[0][0]]
            series_dir_meta[mkey] = {
                "o": o_cnt,
                "a": a_cnt,
                "d": d_cnt,
                "c": top_c,
            }
    payload["meta"]["seriesDirMeta"] = series_dir_meta

    # Partition unified items into fast, balanced on-demand chunks
    def assign_chunk_id(x):
        cat, rb, bk, gid = x["cat"], x.get("r", ""), x.get("b", ""), x["gid"]
        if cat == "ספרים":
            if rb == 'כ"ק אדמו"ר הזקן':
                if bk == "תניא — לקוטי אמרים":
                    h = int(hashlib.md5(gid.encode("utf-8")).hexdigest()[:4], 16) % 2
                    return f"tanya_la_{h + 1}"
                if bk.startswith("תניא"):
                    return "tanya_rest"
                return "az_torah_or_lt"
            if rb == 'כ"ק אדמו"ר הצמח צדק':
                return "tzemach_tzedek"
            if rb == 'כ"ק אדמו"ר הרש"ב':
                if 'תרס"ו' in bk:
                    return "samech_vov"
                if 'תער"ב' in bk:
                    return "ayen_bet"
                return "rashab_maamarim"
            if rb == 'כ"ק אדמו"ר מוהריי"צ':
                return "rayatz"
            if rb == 'כ"ק אדמו"ר':
                if bk == "ספר המאמרים מלוקט":
                    h = int(hashlib.md5(gid.encode("utf-8")).hexdigest()[:4], 16) % 3
                    return f"melukat_{h + 1}"
                if bk == "ליקוטי שיחות":
                    return "likutei_sichos"
                return "rebbi_other"
        if cat == "חזרות על התוועדויות הרבי":
            return "chazaros"
        if cat == "התוועדויות חסידים וזיכרונות":
            return "fabrengens"
        if cat == "פרשיות השבוע":
            return "parshios"
        if cat == "ענינא דיומא":
            return "inyana_dyoma"
        if cat == "סוגיות בחסידות":
            return "sugyos"
        if cat == "ניגונים":
            return "nigunim"
        return "seforim_pdf"

    chunks_raw = defaultdict(list)
    rollup_items = defaultdict(list)
    id_map_grouped = defaultdict(list)
    pdf_items_slim = []

    def slim_item(x):
        cx = {k: v for k, v in x.items() if v not in ("", 0, [], None)}
        if cx.get("src") == "gdrive" and cx.get("dr") and cx.get("dl", "").startswith("https://drive.google.com/uc?export=download"):
            cx.pop("dl", None)
        return cx

    for x in unified:
        cid = assign_chunk_id(x)
        sx = slim_item(x)
        chunks_raw[cid].append(sx)
        id_map_grouped[cid].append(x["id"])
        rollup_items[(x["cat"], x.get("r", ""), x.get("b", ""))].append((cid, x))
        if not x.get("dupOf"):
            seen_extra_keys = set()
            for d in x.get("dups", ()):
                db = d.get("b")
                if not db:
                    continue
                dcat = d.get("cat") or x["cat"]
                dr = d.get("r") or x.get("r", "")
                key = (dcat, dr, db)
                if key != (x["cat"], x.get("r", ""), x.get("b", "")) and key not in seen_extra_keys:
                    seen_extra_keys.add(key)
                    rollup_items[key].append((cid, x))
        if "pdf" in x.get("f", []) and not x.get("dupOf"):
            pdf_items_slim.append(sx)

    chunks_dir = os.path.join(DATA_DIR, "chunks")
    if os.path.exists(chunks_dir):
        shutil.rmtree(chunks_dir)
    os.makedirs(chunks_dir, exist_ok=True)

    hash_acc = hashlib.sha256()
    chunks_meta = OrderedDict()
    total_chunks_kb = 0.0
    for cid in sorted(chunks_raw.keys()):
        c_items = chunks_raw[cid]
        c_json = json.dumps(c_items, ensure_ascii=False, separators=(",", ":"))
        c_js = f'window.__REBYOEL_CHUNK({json.dumps(cid)},{c_json});\n'
        hash_acc.update(c_js.encode("utf-8"))
        c_path = os.path.join(chunks_dir, f"{cid}.js")
        with open(c_path, "w", encoding="utf-8") as cf:
            cf.write(c_js)
        kb = round(os.path.getsize(c_path) / 1024, 1)
        total_chunks_kb += kb
        chunks_meta[cid] = {"f": f"data/chunks/{cid}.js", "n": len(c_items), "kb": kb}

    if pdf_items_slim:
        # Dedicated compact PDF chunk so 'ספרים ו-PDF' opens in one tiny fetch
        pdf_json = json.dumps(pdf_items_slim, ensure_ascii=False, separators=(",", ":"))
        pdf_js = f'window.__REBYOEL_CHUNK("_pdf_all",{pdf_json});\n'
        hash_acc.update(pdf_js.encode("utf-8"))
        pdf_path = os.path.join(chunks_dir, "_pdf_all.js")
        with open(pdf_path, "w", encoding="utf-8") as pf:
            pf.write(pdf_js)
        chunks_meta["_pdf_all"] = {
            "f": "data/chunks/_pdf_all.js",
            "n": len(pdf_items_slim),
            "kb": round(os.path.getsize(pdf_path) / 1024, 1),
            "aux": True,
        }

    # Precomputed Stage 1/2/3 Browse Rollups across (lang, fmt) combinations
    stage_rollups = []
    langs = ("all", "yi", "he", "__unknown__")
    fmts = ("all", "audio", "video") if HIDE_PDF_AND_TEXT_BOOKS else ("all", "audio", "video", "pdf")
    for (cat, rb, bk), entry_list in rollup_items.items():
        bk_chunks = sorted({cid for cid, _ in entry_list})
        stats = {}
        for l_val in langs:
            for f_val in fmts:
                sub_gids = set()
                sub_units = set()
                for _, item in entry_list:
                    if item.get("dupOf"):
                        continue
                    if l_val == "__unknown__":
                        if item.get("l"):
                            continue
                    elif l_val != "all" and l_val not in item.get("l", []):
                        continue
                    if f_val != "all" and f_val not in item.get("f", []):
                        continue
                    sub_units.add(item.get("pk") or item["id"])
                    sub_gids.add(item["gid"])
                if sub_units:
                    stats[f"{l_val}|{f_val}"] = [len(sub_units), len(sub_gids)]
        stage_rollups.append({
            "cat": cat,
            "r": rb,
            "b": bk,
            "chunks": bk_chunks,
            "stats": stats,
        })

    payload["meta"]["chunks"] = chunks_meta
    payload["meta"]["stageRollups"] = stage_rollups

    # ID -> Chunk index file loaded lazily only for unknown ?shiur=<id> / saved bookmarks
    id_map_path = os.path.join(DATA_DIR, "id_map.js")
    id_map_js = "window.__REBYOEL_ID_MAP = " + json.dumps(id_map_grouped, ensure_ascii=False, separators=(",", ":")) + ";\n"
    hash_acc.update(id_map_js.encode("utf-8"))
    with open(id_map_path, "w", encoding="utf-8") as imf:
        imf.write(id_map_js)

    # Also fold frontend assets into build_ver so UI/CSS/JS changes always rotate sw.js & ?v=
    for ui_asset in ("styles.css", "app.js", "config.js", "manifest.webmanifest", "icon.svg"):
        ap = os.path.join(BASE_DIR, ui_asset)
        if os.path.exists(ap):
            with open(ap, "rb") as af:
                hash_acc.update(af.read())
    idx_path_pre = os.path.join(BASE_DIR, "index.html")
    if os.path.exists(idx_path_pre):
        raw_idx = open(idx_path_pre, encoding="utf-8").read()
        norm_idx = re.sub(r'\?v=[a-zA-Z0-9_-]+', '', raw_idx)
        hash_acc.update(norm_idx.encode("utf-8"))

    build_ver = hash_acc.hexdigest()[:10]
    boot_payload = {"buildVersion": build_ver, "meta": payload["meta"]}
    boot_path = os.path.join(DATA_DIR, "boot.js")
    boot_js = "window.SHIURIM_BOOT = " + json.dumps(boot_payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(boot_path, "w", encoding="utf-8") as bf:
        bf.write(boot_js)

    # Remove legacy monolithic file if still present so repo stays fast & clean
    legacy_js = os.path.join(DATA_DIR, "shiurim_data.js")
    if os.path.exists(legacy_js):
        os.remove(legacy_js)

    # Stamp cache-busting ?v=<build_ver> on assets in index.html and sw.js
    idx_path = os.path.join(BASE_DIR, "index.html")
    if os.path.exists(idx_path):
        idx_txt = open(idx_path, encoding="utf-8").read()
        for asset in ("styles.css", "config.js", "data/boot.js", "app.js"):
            idx_txt = re.sub(
                rf'({re.escape(asset)})(?:\?v=[a-zA-Z0-9_-]+)?',
                rf'\1?v={build_ver}',
                idx_txt,
            )
        with open(idx_path, "w", encoding="utf-8") as idxf:
            idxf.write(idx_txt)

    sw_path = os.path.join(BASE_DIR, "sw.js")
    if os.path.exists(sw_path):
        sw_txt = open(sw_path, encoding="utf-8").read()
        sw_txt = re.sub(
            r'const BUILD_VERSION = "[^"]*";',
            f'const BUILD_VERSION = "{build_ver}";',
            sw_txt,
        )
        with open(sw_path, "w", encoding="utf-8") as swf:
            swf.write(sw_txt)

    write_sitemap(payload["meta"]["stageRollups"])

    boot_kb = os.path.getsize(boot_path) / 1024
    idmap_kb = os.path.getsize(id_map_path) / 1024
    print(
        f"BUILT chunked data v={build_ver}: boot.js={boot_kb:.1f} KB, id_map.js={idmap_kb:.1f} KB, "
        f"{len(chunks_raw)} data chunks ({total_chunks_kb / 1024:.2f} MB total) | "
        f"{len(unified)} items in {len(gid_cnt)} groups ({payload['meta']['multiSeriesCount']} multi-lesson series)"
    )
    for c in CAT_ORDER:
        cnt = sum(1 for x in unified if x["cat"] == c)
        print(f"  CAT {c}: {cnt}")
    for rb in REBBE_ORDER:
        cnt = sum(1 for x in unified if x["r"] == rb)
        print(f"    REBBE {rb}: {cnt}")


def write_sitemap(rollups):
    """List the main pages for search engines, using the same addresses app.js produces."""
    pages = [{}, {"view": "catalog"}, {"view": "portals"}]
    by_cat = {}
    for row in rollups:
        books = by_cat.setdefault(row["cat"], [])
        if (row.get("r") or "", row["b"]) not in books:
            books.append((row.get("r") or "", row["b"]))
    for cat, books in by_cat.items():
        names = {b for _, b in books}
        if cat == "ספרים":
            pages.append({"cat": cat})
            pages += [{"cat": cat, "r": r, "b": b} if r else {"cat": cat, "b": b} for r, b in books]
        else:
            pages.append({"cat": cat, "b": names.pop()} if len(names) == 1 else {"cat": cat})
    base = "https://otzar-reb-yoel.vercel.app/"
    locs = [base + ("?" + urllib.parse.urlencode(p) if p else "") for p in pages]
    with open(os.path.join(BASE_DIR, "sitemap.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        f.writelines(f"  <url><loc>{html.escape(u)}</loc></url>\n" for u in locs)
        f.write("</urlset>\n")


if __name__ == "__main__":
    build()
