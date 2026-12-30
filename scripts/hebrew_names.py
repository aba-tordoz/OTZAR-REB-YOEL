"""
Hebrew display names for recordings whose source title is in English or transliteration.

hebraize(items) is called once, after duplicate detection. The source title is kept in "ot"
(hidden, searchable). A title is built from what is known about the recording (maamar, mitzvah,
parsha) plus its tape / side / part; nothing is invented when a word is not recognised.
"""
import collections
import re

from curate import heb_year, numeral, quote_year

LATIN = re.compile(r"[A-Za-z]")
WORD = re.compile(r"[A-Za-z]{2,}|(?<![A-Za-z])[C-Zc-z](?![A-Za-z])")

# Whole titles (short essays and talks): real translations.
FULL = {
    "tziyon bemishpot": "ציון במשפט תפדה",
    "Depth of the Dance": "עומק הריקוד", "Focusing on Torah’s Essence": "ההתמקדות בעצם התורה",
    "From Ches to Hei": "מחי\"ת לה\"א", "Freedom or Wealth?": "חירות או עושר?", "The Endless Voice": "הקול שאינו פוסק",
    "After Simchas Torah: V'Yaakov Halach L'Darko": "אחרי שמחת תורה: ויעקב הלך לדרכו",
    "After Simchas Torah_ V_Yaakov Halach L_Darko": "אחרי שמחת תורה: ויעקב הלך לדרכו",
    "Continuous Freedom": "חירות תמידית", "Chametz: Prohibition or Mitzvah?": "חמץ: איסור או מצוה?",
    "Yud Tes Kislev_ Letter from The Alter Rebbe to the Berdichiver": "י\"ט כסלו: מכתב אדמו\"ר הזקן לר' לוי יצחק מברדיטשוב",
    "Reading The Megilla": "קריאת המגילה", "Descending Upwards": "ירידה צורך עלייה", "Avraham’s Old Age": "זקנתו של אברהם",
    "Chazak Chazak Venischazek!": "חזק חזק ונתחזק!", "Two Sisters and a Lesson in Piety": "שתי אחיות ולימוד בחסידות",
    "The Mabul’s Praise": "שבחו של המבול", "A Reward of Dust and Ashes": "שכרו של עפר ואפר",
    "A Name Change With a Difference": "שינוי שם שיש בו חידוש", "The Twofold Blessing": "הברכה הכפולה",
    "The Egyptian Anochi": "אנכי בלשון מצרי", "The Depth of Coronation": "עומק ההכתרה", "Of Roots and Branches": "שרשים וענפים",
    "Is Devarim Different?": "האם ספר דברים שונה?", "Golus, and How to Leave It": "הגלות, וכיצד יוצאים ממנה",
    "A Tree of the Field": "עץ השדה", "The Essence of Yom Kippur": "עצם מהותו של יום הכיפורים",
    "A Thought from Reb Levi Yitzchak": "רעיון מר' לוי יצחק", "The Ultimate Vision": "חזון העתיד",
    "The Ongoing Journey": "המסע הנמשך", "The Right Type of Daas": "הדעת הנכונה", "Affectionate Counting": "ספירה מתוך חיבה",
    "A Shepherd and His Flock": "הרועה וצאנו", "The Meraglim’s Mistake": "טעותם של המרגלים",
    "The Avodah of the Three Censuses": "העבודה שבשלושת המניינים", "Not a Wagon More": "אף לא עגלה אחת יותר",
    "Revealing Our Inner Light": "גילוי האור הפנימי", "The Importance of Reward": "חשיבותו של השכר",
    "Of Shemitah and Shabbos": "שמיטה ושבת", "As Holy as Hashem": "קדושים כמו ה'", "White Garments": "בגדי לבן",
    "A Rock, a Covenant, and Half a Coin": "צור, ברית ומחצית המטבע", "Making Torah Our Reality": "התורה כמציאות חיינו",
    "The Yam Suf’s Identity Crisis": "ים סוף ומהותו", "What Is Chassidus?": "מהי חסידות?",
    "Kedoshim - 2nd day Rosh Chodesh Iyyar": "קדושים — ב' דראש חודש אייר",
    "Parshas Shekalim, Mishpatim, Shabbos Mevorchim Adar": "פרשת שקלים, משפטים, שבת מברכים אדר",
    "Logical of existence of god & the prove why we needed to do torah and mitzvoth": "ההוכחה השכלית למציאות ה' ולקיום התורה והמצוות",
    "Hareshima hachadasha - r. yoel": "הרשימה החדשה", "Shoresh Mitzvas Hatfilah": "שרש מצות התפלה",
    "VTHH-Tishray (5769)": "ועד התלמידים — תשרי תשס\"ט", "Vaad-Kinus-Tishrei5769": "ועד התלמידים — כינוס תשרי תשס\"ט",
    "R' Yoel: The Meaning of Tut Altz Vos Ir Kent | ר' יואל: הכוונה בטוט אלץ וואס איר קענט": "ר' יואל: הכוונה בטוט אלץ וואס איר קענט",
    "Nitul story (Reb Yonahson Abshitz)": "סיפור לניטל (ר' יהונתן אייבשיץ)",
}
PHRASES = [  # sentences inside a longer title
    (r"^(?:Shonos|other) — ", ""), (r"\bLevin\b", "לוין"), (r"\bBraun\b", "בראון"), (r"\bWolberg\b", "וולברג"), (r"\bPaltiel\b", "פלטיאל"),
    (r"\bWeisberg\b", "ווייסברג"), (r"\bD Feldman\b", "ד. פלדמן"), (r"Kuntris-(\d+)", r"קונטרס \1"), (r"Lkutay Sichas C-(\d+)", r"לקוטי שיחות חלק \1"), (r"\bLICH\b", "Licha"), (r"Purim-Goral Dpurim Viyom Kipurim", "הגורל דפורים ויום הכיפורים"),
    (r"RY-Farbreingens|Farbrengens|Farbreingen", "התוועדות"),
    (r"R' Yoel: Moshiach is here; The Rebbe wants that we should live with Moshiach!", "ר' יואל: משיח כאן; הרבי רוצה שנחיה עם משיח!"),
    (r"R' Yoel: The Rebbe's Gezunt is not dependent on doctors!", "ר' יואל: בריאותו של הרבי אינה תלויה ברופאים!"),
    (r"R' Yoel: The call to bring Moshiach didn't change Ch\"v after Chof Zayin Adar", "ר' יואל: הקריאה להביא את המשיח לא השתנתה ח\"ו אחרי כ\"ז אדר"),
    (r"R' Yoel: The identity of Moshiach is a central part of living with Moshiach", "ר' יואל: זהותו של משיח היא חלק מרכזי בלחיות עם משיח"),
    (r"R' Yoel: Live with Moshiach by Learning the Rebbe's Sichos", "ר' יואל: לחיות עם משיח על ידי לימוד שיחות הרבי"),
    (r"Full Video: Nshei Chabad Melava Malka To Greet Moshiach", "מלוה מלכה של נשי חב\"ד לקבלת פני משיח (הווידאו המלא)"),
    (r"Yosef and Yehudah: Which Brother Is Better\?", "יוסף ויהודה: מי עדיף?"), (r"The Incredible Power of Yom Kippur", "כוחו המופלא של יום הכיפורים"),
    (r"Connecting to the Rebbe", "התקשרות לרבי"), (r"Sarah Lives On!", "שרה חיה וקיימת!"), (r"Chassidus and the Number Three", "חסידות והמספר שלוש"),
    (r"Canceling Our Spiritual Debts", "שמיטת החובות הרוחניים"), (r"A Pile of Stones", "גל אבנים"), (r"The Definition of a Jew", "הגדרתו של יהודי"),
    (r"The Joy of Kabolas Ol", "השמחה שבקבלת עול"), (r"Being Forced: Vice Or Virtue\?", "כפייה: חיסרון או מעלה?"),
    (r"The Baal Shem Tov’s (\d+)th Birthday", r"יום הולדתו ה-\1 של הבעל שם טוב"), (r"The Significance of The Chanukah Candles", "משמעותם של נרות חנוכה"),
    (r"R' Yoel Farbrengs Leil Chof Ches Sivan 5753 \|", ""), (r"R' Yoel's Farbrengen Yud Alef Nissan 5749", ""),
    (r"12th & 13th of Tammuz", "י\"ב-י\"ג תמוז"), (r"Achdus Hashem \(Unity of G-d\) According to Chassidus", "אחדות ה' על פי חסידות"),
    (r"\(?W\d*\)? ?= CHASSIDIC PHILOSOPHY AND PRACTIC\w*(?: SHLICHUS)?", "פילוסופיה חסידית ושליחות"), (r"Chassidic Philosophy & Shlichus", "פילוסופיה חסידית ושליחות"),
    (r"pesach sheni, siyum hashloshim shel dovid raskin", "פסח שני, סיום השלושים של ר' דוד רסקין"),
    (r"-- ?Reb Yoel Kahn ?-- ?Lessons on The Parsha", ""), (r"Letter from Alter Rebbe", "מכתב אדמו\"ר הזקן"),
    (r"First Three Nights of Sukkos", "ג' לילות הראשונים דסוכות"), (r"First Two Nights of Sukkos", "ב' לילות הראשונים דסוכות"),
    (r"First Night of Sukkos - Sicha to Guests", "ליל א' דסוכות — שיחה לאורחים"), (r"First Night of Sukkos", "ליל א' דסוכות"),
    (r"Second Night of Sukkos", "ליל ב' דסוכות"), (r"Fifth Night of Sukkos \(Shabbos\)", "ליל ה' דסוכות (שבת)"), (r"Sixth Night of Sukkos \(Shabbos\)", "ליל ו' דסוכות (שבת)"),
    (r"Beginning \[mostly inaudible\]", "— ההתחלה [ברובה לא נשמעת]"), (r"\[partial\]", "(חלקי)"), (r"\[incomplete\]", "(לא שלם)"), (r"\[missing end\]", "(חסר הסוף)"),
    (r"\[missing beginning\]", "(חסרה ההתחלה)"), (r"\[missing\]", "(חסר)"), (r"\(old\)", "(הקלטה ישנה)"), (r"Shabbos Mevorchim", "שבת מברכים"),
    (r"Yud Beis Tamm?uz", "י\"ב תמוז"), (r"Tes-?\s*Yud Kislev", "ט'-י' כסלו"), (r"Yud Tes-Chof Kislev", "י\"ט-כ' כסלו"), (r"Yud Tes Kislev", "י\"ט כסלו"),
    (r"Yud Kislev", "י' כסלו"), (r"Yud Al[ei](?:ph|f) Niss?an", "י\"א ניסן"), (r"Yud Niss?an", "י' ניסן"), (r"Yud Sh[ei]?vat|yud shvot", "י' שבט"),
    (r"Vov Tamm?uz", "ו' תמוז"), (r"Vov Tishrei", "ו' תשרי"), (r"Guimel Tamm?uz", "ג' תמוז"), (r"Chof Gimmel Adar II", "כ\"ג אדר שני"), (r"Chof Zayin Adar", "כ\"ז אדר"),
    (r"Chof Ches Nissan", "כ\"ח ניסן"), (r"Chof Shevat", "כ' שבט"), (r"Chof Cheshvan", "כ' חשון"), (r"Jof Ov|Chaf Av", "כ' אב"), (r"Beis Nis+an", "ב' ניסן"), (r"Bais ?Iyar", "ב' אייר"),
    (r"Pesach Sh[ea]+[ni]+[iey]*", "פסח שני"), (r"Ach?[aro]+[aoi]+n Shell? pesach", "אחרון של פסח"), (r"shvihi shel pesach", "שביעי של פסח"), (r"lipesach", "לפסח"), (r"lacharon shel pesach", "לאחרון של פסח"),
    (r"Shmini Atzeres", "שמיני עצרת"), (r"Simchas Torah?", "שמחת תורה"), (r"Rosh ?Ha?Shana?h?|Rosh HaSonah", "ראש השנה"), (r"Rosh[- ]Chode?sh?", "ראש חודש"), (r"\bR['\"-]*C\b|\bR\"C\b", "ר\"ח"),
    (r"Yo?i?m Kipp?ur(?:im)?", "יום כיפור"), (r"\bYK\b", "יום כיפור"), (r"Sha?bb?[aou]+[st] Shu?va", "שבת שובה"), (r"sabos shuva", "שבת שובה"), (r"Sha?b[bo]*[aou]*[st] Hag[ao]d[oa]l?", "שבת הגדול"),
    (r"La[gh] ?B[_'’]?u?[ -]?[Oo]mer|lag baomer", "ל\"ג בעומר"), (r"CHM Sukaas", "חול המועד סוכות"), (r"Erev Sh[vo]+[aou]+s", "ערב שבועות"), (r"chag hashvoes", "חג השבועות"),
    (r"Ba[yi]+n Hamaytzurim", "בין המצרים"), (r"Krias Yam suf", "קריעת ים סוף"), (r"parshas Hachode[ds]*h", "פרשת החודש"), (r"(?:Mitzvas )Purim", "מצות פורים"),
    (r"Mich?to?a?v Kil+[aeiu]*l?[aeiuy]+|MCITAV KALLY", "מכתב כללי"), (r"Mic[ht]+[oa]v", "מכתב"), (r"hemshech|emshech", "המשך"), (r"Yom Iuyn", "יום עיון"),
    (r"B[ao]*[us]+[aeiy]+ Lig+a?nie?y?|bas+i le?g+a?n?i?", "באתי לגני"), (r"shtus dekdusha", "שטות דקדושה"), (r"giluy chsidus", "גילוי החסידות"), (r"yfutzu mayonois", "יפוצו מעיינותיך"),
    (r"yi[us]+[od]+[aioy]+m? hachasidus", "יסודות החסידות"), (r"yiudim gasmiyim", "יעודים גשמיים"), (r"mase godal", "מעשה גדול"), (r"teva-lmala mteva", "טבע ולמעלה מהטבע"), (r"pada Bishalom", "פדה בשלום"),
    (r"avrahom drizen", "אברהם דריזין"), (r"Nitul Story", "סיפור לניטל"), (r"chnuch ktan", "חינוך קטן"), (r"Perek|Parek|\bPrek\b", "פרק"), (r"Prokim|Perokim", "פרקים"),
    (r"\d*Farbr?[_.]*\s*R[_.'’]* ?Yoel|\bFarbr?[_.]*|far\.(?= )", "התוועדות"), (r"RY-Farbreingens|Farbrengens|Farbre[in]*g[ein]*|Farbreigen|Fabrenguen|FARBREGEN|Hitvaadut", "התוועדות"),
    (r"(?:-? ?)(?:Reb|Rab|Rabbi|R[-'’_. ]*) ?Yoel (?:Kahn|Kahan|Kohn)", ""), (r"\d*Kahan R' Yoel|Yoel Kahn", ""), (r"yoelfar", "התוועדות "), (r"yoelshiur", "שיעור "), (r"kinusbhvaad", "כינוס"),
    (r"\.?(?:mp3|wmv|wma)\b(?: ?\(audio/mpeg Object\))?|\(audio/mpeg Object\)|AUDIO\d*|- copia\b", ""), (r"Unity of G-d", "אחדות ה'"),
    (r"Beis Rifka", "בית רבקה"), (r"Geitza?[td]d? (?:Shul|S[_.]?)", "שול גייטסהעד"), (r"\bBP\b|Borough Park", "בארא פארק"), (r"ocean pkwy", "אושן פארקוויי"), (r"PHONE", "שיעורי טלפון"), (r"PARSIYOS", "פרשיות"), (r"\(sichos\)", "(שיחות)"),
    (r"New -|Edirol|\bVOICE", ""), (r"\bmain Sess?ion\b", "החלק המרכזי"), (r"HaChozrim", "החוזרים"), (r"Chozeroaner", "זכרונות חוזרים"), (r"Shonos", "שונות"), (r"Yirusholayim", "ירושלים"),
    (r"yuston|Texes ?(?:\(\d\))?", "יוסטון"), (r"london|londen", "לונדון"), (r"Lak[e]?wood", "לייקווד"), (r"Atnwerp", "אנטוורפן"), (r"Tornato", "טורונטו"), (r"Manhatten", "מנהטן"), (r"monsey", "מאנסי"), (r"\bMM\b", ""), (r"\bULY\b", ""), (r"Migdal", "מגדל"),
    (r"Taamaei Hamitzvoth", "טעמי המצוות"), (r"Siyum Ho?a?Rambam", "סיום הרמב\"ם"), (r"Kinus Hashluchim", "כינוס השלוחים"), (r"Achdus A?Ha?shem", "אחדות ה'"), (r"Emunas hashem", "אמונת ה'"), (r"Yichuda Iloah", "יחודא עילאה"),
    (r"B?i?['’]?i?'?as HaMoshiach", "ביאת המשיח"), (r"Der Frenk Slach Lanu", "סלח לנו (דער פרענק)"), (r"Pinchas Althaiz", "פינחס אלטהויז"), (r"Zalman Zaltpolsky", "זלמן זלאטאפאלסקי"), (r"Nigunei Hisvaadus", "ניגוני התוועדות"), (r"\d*-?Nigunim — Nigun", "ניגון"),
    (r"Yisroel Oiraiso V'Kudsha Brich Hu - Kudsha Brich Hu|Yisroel Oiraiso V'Kudsha Brich Hu", "ישראל אורייתא וקודשא בריך הוא"), (r"(?:13|\d+) Ikrim", "י\"ג עיקרים"), (r"\bYisroel\b", "ישראל"), (r"Torah - Nos'im B'Yahadus", "תורה — נושאים ביהדות"),
    (r"Niseim B-Asay Licha Rav-Hadren", "עשה לך רב — הדרן "), (r"Niseim B\.*#?", "נושאים בחסידות "), (r"Nosiem-#?", "נושאים — "), (r"Rambam", "רמב\"ם"), (r"BiMishnas Rabaynu —", "במשנת רבינו"),
    (r"Moshav Merkozi", "המושב המרכזי"), (r"Purim-Goral Dpurim Viyom Kipurim", "הגורל דפורים ויום הכיפורים"), (r"Purim-Goral", "פורים — גורל"), (r"Purim-Mfuzar Umifudad", "פורים — מפוזר ומפורד"), (r"Shiv_ah D_nechemta", "שבעה דנחמתא"),
    (r"hachana", "הכנה"), (r"3 Matzos", "ג' מצות"), (r"Rashbi", "רשב\"י"), (r"RABYNU", "רבינו"), (r"Basi LeGani", "באתי לגני"), (r"Chodesh", "חודש"), (r"\bShimona\b", "שמונה"), (r"\[Idish\]|\(Yiddish\)", "(אידיש)"), (r"\(Hebrew\)|-Hebrew\b", "(עברית)"),
    (r"Sikum Prokim", "סיכום פרקים"), (r"Sikum", "סיכום"), (r"Sichot Milemata Lemaila", "שיחות: מלמטה למעלה"), (r"Likutei Amarim|\bLA\b", "לקוטי אמרים"), (r"TANIA|Tanya", "תניא"), (r"Shaar Haichud", "שער היחוד"), (r"Igere[st] Ha[- ]?(?:shuve|t[ie]?shuv[ae]h?|tisuva|tshuva)|igeret-hatshuva|Igeres hatshuve", "אגרת התשובה"),
    (r"Igeres Hakodesh", "אגרת הקודש"), (r"Letter", "אגרת"), (r"Kitzur", "קיצור"), (r"Kituim", "קטעים"), (r"hakdama|Hakdama", "הקדמה"), (r"bigen", ""), (r"\bSHV\b", "שבועות"), (r"\bSB\b", "שבת בראשית"), (r"Siyimiym", "סיומים"),
    (r"C S ch?a?lek (\d+)|ch?elek (\d+) ?LS", r"לקו\"ש חלק \1\2"), (r"Lakush", "לקוטי שיחות"), (r"\bch?elek ?(\d+)", r"חלק \1"), (r"sipurim", "סיפורים"), (r"\bSicha\b", "שיחה"), (r"\bpage\b|\bPg\.?", "עמ'"), (r"\bHearos;?", "הערות "), (r"\binyono\b|\bInyana\.\.", "ענין"), (r"-end\b", "–סוף"),
    (r"Inayana shel Torahs Hachasiduss|En[yi]+n?a Shel Torat Hachassidus|Enyna Shel Torat Chasidus|Enyana Shel Torat Hachassidus", "ענינה של תורת החסידות"), (r"What Is Chassidus\?", "מהי חסידות?"),
    (r"Kuntris", "קונטרס"), (r"Part[t]?\b", "חלק"), (r"Track", "רצועה"), (r"Hadran Al Harambam", "הדרן על הרמב\"ם"), (r"hadren|hadran", "הדרן"), (r"venochem\d*", ""), (r"chazon\b", "חזון"), (r"\bAtem Nitzavim\b", "אתם נצבים"),
    (r"V' R''H shechal beshabath", "וילך — ראש השנה שחל בשבת"), (r"\(Vol\.? ?-?(\d+)\)", r"(חלק \1)"), (r"\bB(\d+) S(\d+)\b", r"חלק \1 שיחה \2"), (r"\bmotzei\b", "מוצאי"), (r"\bVayikra-Hachodesh\b", "ויקרא–החודש"), (r"Krias", "קריעת"), (r"\bParshas\b", "פרשת"),
    (r"Yud", "י'"), (r"\bBirashisr?\b", "בראשית"), (r"\bNoachr\b", "נח"), (r"\bmigila\b", "מגילה"), (r"\bparshyaos\b", "פרשיות"), (r"\bother\b", "שונות"), (r"\bTorah\b", "תורה"), (r"\bAMOLAK\b", "עמלק"), (r"\bde\b|\bin\b|\bFinal\b|\bI(?=-)|\bUNDIFINED\b|\bs\b|\bChazara\b", ""),
]
_PARSHIYOS = ("בראשית", "נח", "לך לך", "וירא", "חיי שרה", "תולדות", "ויצא", "וישלח", "וישב", "מקץ", "ויגש", "ויחי", "שמות", "וארא", "בא",
              "בשלח", "יתרו", "משפטים", "תרומה", "תצוה", "כי תשא", "ויקהל", "פקודי", "ויקרא", "צו", "שמיני", "תזריע", "מצורע",
              "אחרי", "קדושים", "אמור", "בהר", "בחוקותי", "במדבר", "נשא", "בהעלותך", "שלח", "קרח", "חוקת", "בלק", "פנחס", "מטות",
              "מסעי", "דברים", "ואתחנן", "עקב", "ראה", "שופטים", "כי תצא", "כי תבוא", "נצבים", "וילך", "האזינו", "וזאת הברכה")
_N = {  # parshiyos, holidays and months in the spellings found in the sources
    "בראשית": r"B[ie]r[aei]+sh?is|braishis|Berieshis|Bireshis", "נח": r"Noach", "לך לך": r"L[ei]ch L[ei]ch?[ao]", "וירא": r"Vay[aei]+ra", "חיי שרה": r"Cha[yi]+[ae]*i? Sarah?|chai sarah", "תולדות": r"Told[ao]s", "ויצא": r"Va?y[ae]i?tz[aeiy]+",
    "וישלח": r"Va?yi?shla[ch]+", "וישב": r"Va?y[ae]i?s?h?[aei]+v", "מקץ": r"Mika?e?i?tz", "ויגש": r"Va?yi?gash", "ויחי": r"Va?yi?ch[ie]+", "שמות": r"Sh[iem]*[mi]+[aeo]+s", "וארא": r"Va'?e[iy]?ra|Vu[ae]yra", "בא": r"Bo", "בשלח": r"B[ei]?i?sh[ae]*la?[l]?ch", "יתרו": r"Yisro|isro",
    "משפטים": r"Mi[sh]+p[aou]+tim|maspatim", "תרומה": r"T[ea]ruma?h?", "תצוה": r"Tetzaveh", "כי תשא": r"(?:Ki )?[ST]isa", "ויקהל": r"Vay[ae]kh[ae]l", "פקודי": r"P[ei]kud(?:ei|at)", "ויקרא": r"Vayikra", "צו": r"Tzav|TAV", "שמיני": r"Shmini[e]?", "תזריע": r"Tazria[h]?", "מצורע": r"M[ei]tz[oi]+ra|mitzaro",
    "אחרי": r"Acha?rei|Acharay|ach(?=-kid)", "אחרי מות": r"Acharei Mos", "קדושים": r"K[ei]d[o]+shim", "אמור": r"Emor", "בהר": r"B[ei]?i?har|bhar", "בחוקותי": r"B[ei]?chu?k[ou]+[ksc]*[oa]*i?[sy]*(?:ai|oisai|osay|ay)?", "במדבר": r"Bamidbo?a?r", "נשא": r"Nas*[ow]y?|Noso", "בהעלותך": r"B'?e?ha+'?al[ou]s?e?cha|Bhaaloscha",
    "שלח": r"Sh[ei]?i?la?[ae]?ch", "קרח": r"Korach", "חוקת": r"Chuk[ao]s", "בלק": r"B[aou]l[aou]k", "פינחס": r"Pinchas", "מטות": r"Matt?os|macos", "מסעי": r"Mase?i(?:a)?", "דברים": r"D[ei]?i?v[ao]rim|dvorim", "ואתחנן": r"V[aou]+'?e?s?c?h?[aeo]*[sn]*chan+[ao]?n", "עקב": r"Eike?v|Ekev", "ראה": r"Re'?eh|Ria+y?",
    "שופטים": r"Shoftim", "כי תצא": r"(?:Ki )?[ST]a?e?i?tz[aei]+", "כי תבוא": r"(?:Ki )?[ST]avo|Sovo", "נצבים": r"Nitza?vi?m", "וילך": r"Vay[aei]+la?[ei]*ch", "האזינו": r"Ha'?azinu", "וזאת הברכה": r"Ve'zos Ha'beracha",
    "סוכות": r"Sukk?[oa]+[st]", "פסח": r"Pesach", "שבועות": r"li?Sh[vo]+u?[aou]+[ei]*s|Sha?vuos|sh[vo]+[aou]+[ei]*s|Shvuas", "חנוכה": r"Cha?nuka[h]?|chanika", "פורים": r"Purim", "נחמו": r"Nachamu", "פרה": r"Para", "שקלים": r"shi?e?kalim", "מרגלים": r"m[ie]raglim", "החודש": r"Hachodesh|hachidesh", "עמלק": r"amolak",
    "תשרי": r"Tishre[iy]|Tishray|tish", "חשון": r"Mar Cheshvan|Cheshvan|Chesvun", "כסלו": r"Kisl[aei]+v", "טבת": r"T[ae]+[iy]?v[ae][st]|Tevet|teives", "שבט": r"Sh[ei]?i?vat|shvot", "אדר": r"Adar", "ניסן": r"Niss?an", "אייר": r"I+yy?[ao]r", "סיון": r"Sivan", "תמוז": r"Tamm?uz", "מנחם אב": r"Menachem Av", "אב": r"A[vV]", "אלול": r"[Ee]lul",
}
NAMES = [(re.compile(rf"(?<![A-Za-z'’])(?:{rx})(?![A-Za-z'’])", re.I), h) for h, rx in sorted(_N.items(), key=lambda q: -len(q[1]))]
NAMES.sort(key=lambda q: q[1] in ("אב", "בא", "אחרי", "ראה"))
PH = [(re.compile(a, re.I), b) for a, b in PHRASES]

_YEAR = re.compile(r"(?<!\d)5[67]\d\d(?!\d)")


_MONTHS = "תשרי|מרחשון|מרחשוון|מר חשון|חשון|חשוון|כסלו|טבת|שבט|אדר|ניסן|אייר|סיון|סיוון|תמוז|מנחם אב|אב|אלול"
_DAY = re.compile(rf"(?<![\d/–-])(\d{{1,2}})(?:-(\d{{1,2}}))? (?=(?:{_MONTHS})(?![א-ת]))")
_DAY_WORD = re.compile(rf"(?<![א-ת\"'״׳])(יא|יב|יג|יד|טו|טז|יז|יח|יט|כא|כב|כג|כד|כה|כו|כז|כח|כט|[א-ט]|י|כ|ל) (?=(?:{_MONTHS})(?![א-ת]))")


def _num(n):
    if not 1 <= n <= 30:
        return str(n)
    s = {15: "טו", 16: "טז"}.get(n) or ("", "י", "כ", "ל")[n // 10] + ("", *"אבגדהוזחט")[n % 10]
    return s + "'" if len(s) == 1 else f'{s[0]}"{s[1]}'


def dates(s):
    """5766 -> תשס"ו, 19 כסלו / יט כסלו -> י"ט כסלו, תשכו -> תשכ"ו"""
    s = re.sub(r"(?<=[א-ת])(?:[”“]|'')(?=[א-ת])", '"', s)      # not ״: the printed contents in scripts/views use it in labels
    s = _YEAR.sub(lambda m: heb_year(int(m.group())), quote_year(s))
    s = _DAY.sub(lambda m: "-".join(_num(int(g)) for g in m.groups() if g) + " ", s)
    s = _DAY_WORD.sub(lambda m: (m.group(1) + "'" if len(m.group(1)) == 1 else f'{m.group(1)[0]}"{m.group(1)[1]}') + " ", s)
    return s


def _side(ch):
    return {"a": "א", "b": "ב", "c": "ג", "d": "ד", "e": "ה", "f": "ו", "g": "ז"}.get(ch.lower(), "")


def translate(s, year):
    """Hebrew for a source label, or '' when a word in it is not recognised."""
    s = s.replace("’", "'") if s not in FULL else s
    if s in FULL:
        return FULL[s]
    m = re.match(r"(.+?) - RY-Farbreingens - (.+)$", s)      # "19 Kislav 5745 - RY-... - 2-19 Kislav 5745 A"
    if m:
        n = re.match(r"(\d+)-", m.group(2))
        side = re.search(r"(?<![A-Za-z])([AB])[A-Za-z ]{0,2}$", m.group(2))
        s = f"Farbrengens {m.group(1)}" + (f" — {n.group(1)}" if n else "") + (f" {side.group(1)}" if side else "")
    # "5768-24 teives 1": year, day, month, part
    s = re.sub(r"^(?:00 - )?(57\d\d)-(\d{1,2}) ([A-Za-z]+)(?: (\d+))?$", lambda m: f"{m[2]} {m[3]} {m[1]}" + (f" — חלק {m[4]}" if m[4] else ""), s)
    s = re.sub(r"\[(?=\d+\])", " [", s)
    for rx, h in PH:
        s = rx.sub(lambda m, h=h: " " + (m.expand(h) if "\\" in h else h) + " ", s)
    for rx, h in NAMES:
        s = rx.sub(f" {h} ", s)
    s = _YEAR.sub(lambda m: year(int(m.group())), s)
    s = re.sub(r"(?<![A-Za-z\d])(\d+)([a-g])q?(?![A-Za-z])", lambda m: f"{m.group(1)}{_side(m.group(2))}", s)
    s = re.sub(r"(?<=\d)[qQ]\b", "", s)
    s = re.sub(r"[-\s]*\bAB\b", " צדדים א'-ב'", s)
    s = re.sub(r"\bB[AB]\b", " צד ב'", s)
    s = re.sub(r"(?<![A-Za-z])([AB])(?![A-Za-z'])", lambda m: f" צד {_side(m.group(1))}' ", s)
    s = re.sub(r"(?<![A-Za-z])([ab])(?![A-Za-z'])", lambda m: f" {_side(m.group(1))}' ", s)
    if LATIN.search(s):
        return ""
    return tidy(s)


def tidy(s):
    s = re.sub(r"_+", " ", s)
    s = re.sub(r"\(\s*\)|\[\s*\]", "", s)
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\(\s+", "(", s); s = re.sub(r"\s+\)", ")", s)
    s = re.sub(r"\[\s+", "[", s); s = re.sub(r"\s+\]", "]", s)
    s = re.sub(r"(?:\s*[-–—]\s*){2,}", " — ", s)
    s = re.sub(r"\s+([,;:.])", r"\1", s)
    s = re.sub(r"(?<=[א-ת'\"])\s*-\s+|\s+-\s*(?=[א-ת\d])", " — ", s)
    s = re.sub(r"\b(התוועדות)(?: —)? \1\b", r"\1", s)
    s = re.sub(r"(?:\s*—\s*){2,}", " — ", s)
    s = re.sub(r"\[ — ", "[", s)
    s = re.sub(r"(\d)- ?(?=צד|[א-ת]{3})", r"\1 ", s)
    s = re.sub(r"^(.+?)( \[\d+\])? — \1(?![א-ת'\"])", r"\1\2", s)          # "חנוכה — חנוכה"
    s = re.sub(r" — (\d+) — חלק \1(?!\d)", r" — חלק \1", s)                     # "1 — חלק 1"
    return s.strip(" -–—_,;.&").strip()


def parts(t):
    """Tape, side, part and pages named in a title: '3 A [Pg-114-115]' -> "חלק 3, צד א' (עמ' 114-115)"."""
    s = t.split(" — ")[-1]
    s = re.sub(r"(?<!\d)(?:5[67]\d\d|19[5-9]\d|20\d\d)(?!\d)", " ", s)
    s = re.sub(r"\.mp3|\(\s*\)", " ", s, flags=re.I)
    s = re.sub(r"(?<![A-Za-z])[mMcC]\d(?!\d)", " ", s)       # m4 / C5: the Melukat volume
    pg = re.search(r"\[?\s*Pg[-. ]*(\d+(?:-\d+)?)\s*\]?", s, re.I)
    if pg:
        s = s.replace(pg.group(), " ")
    dup = re.search(r"\((\d)\)\s*$", s)
    s = re.sub(r"[\[(][^\])]*[\])]", " ", s)
    m = re.search(r"part\s*#?(\d+)", s, re.I)
    out = []
    if m:
        out.append(f"חלק {int(m.group(1))}")
        s = s.replace(m.group(), " ")
    else:
        nums = re.findall(r"(?<!\d)(\d+(?:[-,]\d+)*)\s?([a-h](?![A-Za-z]))?q?", s)
        for i, (n, c) in enumerate(nums[:3]):
            n = "-".join(str(int(q)) for q in re.split("[-,]", n))
            out.append((f"חלק {n}" if i == 0 else n) + (_side(c) if c else ""))
    side = re.search(r"(?<![A-Za-z])([A-F])\b(?!')", s) or re.search(r"(?<=[a-z])([AB])$", s.strip())
    if side:
        out.append(f"צד {_side(side.group(1))}'")
    r = ", ".join(out)
    if pg:
        r += f" (עמ' {pg.group(1)})"
    return r


def _heb(s):
    return bool(s) and not LATIN.search(s) and bool(re.search("[א-ת]", s)) and not s.startswith("ארכיון")


def hebraize(items):
    log = collections.Counter()
    unknown = collections.Counter()

    def yr(n):
        return heb_year(n)

    def label(s):
        return translate(s, yr) if LATIN.search(s or "") else (s or "")

    for x in items:
        t = x.get("t") or ""
        if x.get("b") == "ליקוטי שיחות" and len(x.get("sec") or "") > 40:   # a whole title used as a folder name
            x["sec"] = "שבועות" if "שבועות" in x["sec"] else "דברים" if "דברים" in x["sec"] else x["sec"]
        if x.get("b") == "ספרי המאמרים וקונטרסים" and re.match(r'(תשרי תש"ח) \(|(מאמרי תש"ג) \(|ספר המאמרים תש"ג$', x.get("ma") or ""):
            x["ma"] = 'תשרי תש"ח' if "תשרי" in x["ma"] else 'מאמרי תש"ג'
        for f in ("ma", "sec", "v"):
            s = x.get(f)
            if s and LATIN.search(s):
                h = label(s)
                if f != "sec" and not h:
                    unknown[f"{f}: {s}"] += 1
                if h or f == "sec":
                    x[f] = h or (x.get("ma") if _heb(x.get("ma")) else "")
        ctx = next((x[f] for f in ("ma", "sec") if _heb(x.get(f))), "")
        if LATIN.search(t):
            tanya = str(x.get("b") or "").startswith("תניא")
            h = ""
            if x.get("cat") == "ספרים" and ctx and not tanya and x.get("b") not in ("ליקוטי שיחות", "קונטרסים", "רשימות"):
                p = parts(t)
                h = f"{ctx} — {p}" if p else ctx
            if not h:
                h = translate(t, yr)
                if h and (not re.search("[א-ת]{2}", h) or re.fullmatch(r"[\d\s\-–,.\[\]()]*(?:צד [אב]')?", h)):
                    p = parts(t)
                    base = ctx or x.get("p") or x.get("v") or ""
                    h = f"{base} — {p}" if p else base
            if h and ctx and x.get("b") in ("קונטרסים", "רשימות", "ליקוטי שיחות") and re.match(r"[\d\[]|צד", h):
                h = f"{ctx} — {h}"
            if not h:
                p = parts(t)
                base = ctx or x.get("p") or x.get("v") or ""
                h = (f"{base} — {p}" if p else base) if _heb(base) else ""
                log["named from its folder"] += 1
            if h:
                x["ot"] = t
                x["t"] = h
                log["title in Hebrew"] += 1
            else:
                unknown[f"t: {t}"] += 1
        for f in ("ser", "ts", "sub"):
            s = x.get(f)
            if s and LATIN.search(s.replace("Google Drive", "").replace("R2", "").replace("Drive", "")):
                x[f] = _trail(s, label, ctx if f != "sub" else "")
        for f in ("t", "sec", "ser", "sub", "ts"):        # תשנ -> תש"נ
            if x.get(f):
                x[f] = re.sub(r" — (\d+) — חלק \1(?!\d)", r" — חלק \1", dates(x[f]))
    # Chazaros: "5740 Korach" reads better as "פרשת קרח תש"מ"
    parsha = set(_PARSHIYOS)
    for x in items:
        m = re.match(r'(תש[א-ת]*"[א-ת]) (?:— )?([א-ת].*)$', x["t"]) if x.get("ot") and str(x.get("cat")).startswith("חזרות") else None
        if m:
            first = re.split(r" —|;| \(|, ", m.group(2))[0].strip()
            x["t"] = ("פרשת " if first in parsha else "") + f"{m.group(2)} {m.group(1)}"
    # Hemshech Ayin Beis tapes give the siman in brackets: "49-88 [1] — 002 A [50-51]"
    for x in items:
        m = re.search(r"(?:—|^).*?\[(\d{2,3})(?:-(\d{2,3}))?\]?$|—.*\d{3}-(\d\d)[AB]?$", x.get("pt") or x.get("ot") or "")
        if m and (x.get("v") or "").startswith("סימנים "):
            a, b = m.group(1) or m.group(3), m.group(2)
            x["t"] = re.sub(r"^.*? — ", (f"סימנים {numeral(int(a))}–{numeral(int(b))}" if b else f"סימן {numeral(int(a))}") + " — ",
                            re.sub(r"(חלק \d+)(?:-\d+|, \d+)", r"\1", x["t"]), count=1)
    # Two recordings of one series never share a name
    seen = collections.defaultdict(list)
    for x in items:
        if x.get("ot"):
            seen[(x["gid"], x["t"])].append(x)
    for grp in seen.values():
        if len(grp) > 1:
            grp.sort(key=lambda z: (z.get("ord") or 0, z["ot"]))
            for i, z in enumerate(grp, 1):
                z["t"] += f" ({i})"
    # One event or maamar, one spelling
    for x in items:
        if str(x.get("cat")).startswith("התוועדויות") and x.get("sec"):
            if x["sec"] in _PARSHIYOS and x["sec"] not in x["t"]:      # a parsha name guessed from an ordinary word
                x["sec"] = x["t"]
            x["sec"] = re.sub(r"\s*[-–]\s*(?=תש[א-ת]*\"[א-ת])", " ", x["sec"])
        for f in ("ma", "sec"):
            v = x.get(f) or ""
            if x.get("b") == 'המשך תרס"ו' and re.search(r" \(תרס\"[זח]\)$", v) and re.sub(r" \((\S+)\)$", r" - \1", v) == x.get("v"):
                x[f] = x["v"]
            x[f] = re.sub(r" - (\S+) \(\1\)$", r" (\1)", x[f]) if v else x.get(f)
    # "pt" names both sides of a tape together. Keep its siman numbers in the hidden source title.
    for x in items:
        pt = x.get("pt") or ""
        if LATIN.search(pt) or (pt and x.get("ot")):
            if "[" in pt.rsplit("—", 1)[-1]:
                x["ot"] = pt
            x["pt"] = tidy(re.sub(r",? ?צד [אב]'", "", x["t"]))
    return log, unknown


def _trail(s, label, ctx):
    pre = ""
    m = re.match(r"^(Google Drive|Drive|ארכיון קול מנחם \(R2\)(?: —)?)(:| )\s*", s)
    if m:
        pre, s = m.group(), s[m.end():]
    out = []
    for p in re.split(r"\s*›\s*", s):
        h = label(p) if LATIN.search(p) else p
        if h and h not in out:
            out.append(h)
    body = " › ".join(out) or ctx
    if pre.startswith("Drive ") and body.startswith("["):
        pre = "אוסף "
    return (pre + body).strip().rstrip(":—").strip() if body else pre.strip().rstrip(":—").strip()
