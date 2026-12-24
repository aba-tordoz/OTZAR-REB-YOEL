"""
Builds scripts/r2_uploaded_items.json strictly from CONFIRMED-UPLOADED audio files
in r2_prep/upload_state.json + r2_prep/r2_manifest.json.

Rules:
- Zero local media hosting; only public Cloudflare R2 URLs (R2_BASE_URL + r2_key).
- Excludes PDFs while HIDE_PDF_AND_TEXT_BOOKS is True, and excludes non-Reb-Yoel / test files.
- Never guesses unknown language (leaves l=[] when folder/filename doesn't explicitly state it).
- Maps strictly into canonical OTZAR-REB-YOEL taxonomy (cat, r, b, v, sec, ser, gid, ord).
"""
import json, os, re, sys, hashlib, urllib.parse, collections

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

R2_PREP = r"C:\Users\avremi-c\.gemini\antigravity\brain\9b6afb32-2750-493e-874c-6297cc9f5ce8\scratch\r2_prep"
MANIFEST = os.path.join(R2_PREP, "r2_manifest.json")
STATE = os.path.join(R2_PREP, "upload_state.json")
R2_BASE_URL = "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.join(HERE, "r2_uploaded_items.json")

REBBE_ZAKEN = 'כ"ק אדמו"ר הזקן'
REBBE_ZZ = 'כ"ק אדמו"ר הצמח צדק'
REBBE_RASHAB = 'כ"ק אדמו"ר הרש"ב'
REBBE_RAYYATZ = 'כ"ק אדמו"ר מוהריי"צ'
REBBE_LUBAVITCH = 'כ"ק אדמו"ר'

EXCLUDE_SUBSTRS = (
    "audio/tests/",
    "yoel myers",
    "ר' זושא קטעים",
    "הרב אלפרוביץ זושא",
    "tanach\\navi\\",
    "\\מבחנים\\",
    "pinchas tietz",
    "חריטאנאוו",
    "schonfeld",
    "rabinowitz",
    "\\nussach\\",
)

VID_EXTS = (".mp4", ".wmv", ".mpg", ".avi", ".3gp", ".mkv", ".mov", ".webm", ".m4v")
HEB_MONTHS = ["תשרי", "חשון", "כסלו", "טבת", "שבט", "אדר", "ניסן", "אייר", "סיון", "תמוז", "אב", "אלול"]
ENG_MONTH_MAP = {
    "tishrei": "תשרי", "tishrey": "תשרי", "tishray": "תשרי",
    "cheshvan": "חשון", "marcheshvan": "חשון",
    "kislev": "כסלו", "kislav": "כסלו",
    "teves": "טבת", "tevet": "טבת",
    "shvat": "שבט", "shevat": "שבט",
    "adar": "אדר",
    "nissan": "ניסן", "nisan": "ניסן",
    "iyar": "אייר", "iyer": "אייר",
    "sivan": "סיון",
    "tammuz": "תמוז", "tamuz": "תמוז",
    "av": "אב", "ov": "אב",
    "elul": "אלול",
}

def clean_title(raw_t, folder_name):
    t = (raw_t or "").strip()
    t = re.sub(r'^RY-Melukat\s*\[[^\]]*\]\s*-\s*Melukat-\d+\s*-\s*\d+\s*-\s*', '', t, flags=re.I).strip()
    t = re.sub(r'^\d{2}\s*-\s*', '', t).strip() if t.startswith("00 - ") else t
    t = re.sub(r'_+', ' ', t).strip()
    t_no_br = re.sub(r'\[\d+\]\s*$', '', t).strip()
    if t_no_br.lower() in ("הקלטה", "track", "audio", "recording", "") or re.fullmatch(r'[\d\s\-abABא-ת]{1,6}', t_no_br):
        base = re.sub(r'\[\d+\]\s*$', '', folder_name or "").strip()
        if base and base not in ("000 לפי חודשים", "אידיש", "עברית", "שונות"):
            return f"{base} — {t}" if (t and t_no_br.lower() not in ("הקלטה", "track", "audio", "recording")) else base
    return t or folder_name or "שיעור"

def detect_explicit_lang(orig_path, sug_lang, cat):
    if cat == "ניגונים":
        return []
    norm = (orig_path or "").lower().replace("''", '"').translate(str.maketrans({"״": '"', "”": '"', "׳": "'", "’": "'"}))
    # Never trust ambiguous "he?" from mixed HE\כק אדש מהמ folders unless explicit Hebrew marker exists
    has_he_explicit = any(k in norm for k in (
        "- hebrew", "hebrew", "לשון הקודש", 'לה"ק', "להק ", " להק", 'לשה"ק', "ivrit",
    )) or (sug_lang == "he" and "אייפוד - לא מסודר" not in norm)
    has_yi_explicit = any(k in norm for k in (
        "\\אידיש\\", "\\ביידיש", "ביידיש", "yiddish", "yidish", "\\יידיש\\",
    )) or (sug_lang == "yi" and not has_he_explicit)
    if has_he_explicit and not has_yi_explicit:
        return ["he"]
    if has_yi_explicit and not has_he_explicit:
        return ["yi"]
    if has_he_explicit and has_yi_explicit:
        # Leaf folder wins if explicit
        leaf = "\\".join(norm.split("\\")[-3:])
        if "hebrew" in leaf or 'לה"ק' in leaf or "לשון הקודש" in leaf:
            return ["he"]
        if "אידיש" in leaf or "ביידיש" in leaf or "yiddish" in leaf:
            return ["yi"]
        return []
    return []

def detect_month(text):
    low = (text or "").lower()
    for m in HEB_MONTHS:
        if m in low:
            return m
    for eng, heb in ENG_MONTH_MAP.items():
        if re.search(rf'\b{eng}\b', low):
            return heb
    return ""

def tag_label(id3):
    id3 = id3 or {}
    return " | ".join(str(id3[k]).strip() for k in ("album", "artist") if str(id3.get(k) or "").strip())

def classify(it):
    rk = it["r2_key"]
    lp = it.get("orig_path") or it.get("local_path") or ""
    lp_norm = lp.replace("''", '"').translate(str.maketrans({"״": '"', "”": '"', "׳": "'", "’": "'"}))
    low = lp_norm.lower()
    parts = [p for p in lp_norm.split("\\") if p]
    fn_stem = os.path.splitext(parts[-1])[0] if parts else ""
    parent = parts[-2] if len(parts) >= 2 else ""
    grandparent = parts[-3] if len(parts) >= 3 else ""

    cat, r, b, v, sec = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", "כללי", parent or fn_stem

    # 1. Nigunim
    if rk.startswith("audio/nigunim/") or "ניגונ" in low:
        cat, r, b, v, sec = "ניגונים", "", "ניגוני חב\"ד", "ניגוני ר' יואל", fn_stem
    # 2. Chazaros
    elif rk.startswith("audio/chazaros/") or "chazoreh" in low or "חזרות" in low:
        cat, r, b = "חזרות על התוועדויות הרבי", "", "חזרות על התוועדויות הרבי"
        m_yr = re.search(r'(57\d{2})', lp_norm)
        v = m_yr.group(1) if m_yr else "שנים שונות"
        sec = parent or fn_stem
    # 3. Tanya
    elif rk.startswith("audio/tanya/") or "תניא" in low:
        cat, r = "ספרים", REBBE_ZAKEN
        if "שער היחוד" in low or "shaar" in low:
            b = "תניא — שער היחוד והאמונה"
        elif "אגרת התשובה" in low or "igeres hatishuva" in low:
            b = "תניא — אגרת התשובה"
        elif "אגרת הקודש" in low or "igeres hakodesh" in low:
            b = "תניא — אגרת הקודש וקונטרס אחרון"
        else:
            b = "תניא — לקוטי אמרים"
        v = "פרקים שונים"
        sec = parent or "תניא"
    # 4. Derech Mitzvosecha (Tzemach Tzedek) — strictly map to the 12 canonical mitzvos!
    elif rk.startswith("audio/tzemach-tzedek/") or "דרך מצות" in low or "derech mitzv" in low:
        if "lt sos tasis" in low:
            cat, r, b, v, sec = "ספרים", REBBE_ZAKEN, "לקוטי תורה", "ימים טובים — מועדים", "שוש תשיש (קניין בית המקדש)"
        else:
            DM_CANON = [
                (("miyla", "mila", "מילה"), "מילה"),
                (("eved ivrey", "eved ivri", "עבד עברי"), "דין עבד עברי"),
                (("amolak", "amalek", "עמלק"), "זכירת ומחיית עמלק"),
                (("tefil", "tfil", "תפלה", "תפילה"), "שרש מצות התפלה"),
                (("tzitzis", "tzitzit", "ציצית"), "ציצית"),
                (("achdus", "אחדות"), "אחדות ה'"),
                (("amo haivreiya", "oma ivriya", "ama haiv", "אמה העברי"), "יעוד ופדיון אמה העבריה"),
                (("haaman", "האמנת"), "האמנת אלקות"),
                (("ahavas yisroel", "אהבת ישראל"), "אהבת ישראל"),
                (("minuy melech", "מינוי מלך"), "מינוי מלך"),
                (("tiglachas", "mitzara", "מצורע", "תגלחת"), "תגלחת המצורע"),
                (("chometz", "matza", "חמץ", "מצה"), "השבתת חמץ ואכילת מצה"),
            ]
            matched_v = next((canon for kws, canon in DM_CANON if any(k in low for k in kws)), "")
            if matched_v:
                cat, r, b, v, sec = "ספרים", REBBE_ZZ, "דרך מצותיך", matched_v, matched_v
            else:
                # Unknown mitzvah — don't invent a 13th Derech Mitzvosecha volume
                cat, r, b, v, sec = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות", "דרך מצותיך (לא ממופה)", parent or fn_stem
    # 5. Rebbe's farbrengens / Reb Yoel's farbrengens (including misrouted audio/rayatz folders!)
    elif (
        rk.startswith("audio/farbrengens/")
        or ("05 reb yoel kahn\\" in low and "אדמור הרייצ" not in low and "אדמו\"ר הריי\"צ" not in low)
        or "farbr" in low or "התוועדות" in low or "התוועדויות" in low or "ליל הסדר תשי" in low
    ):
        cat, r, b = "התוועדויות חסידים וזיכרונות", "", "התוועדויות חסידים וזיכרונות"
        v = detect_month(lp_norm) or "מועדי השנה"
        sec = re.sub(r'^\d+\s*', '', parent).strip() or fn_stem
    # 6. Rashab (Samech Vov / Ayen Beis / Maamarim)
    elif rk.startswith("audio/rashab/") or "רש\"ב" in low or "תרס\"ו" in low or "תער\"ב" in low or "5666" in low or "5672" in low or "תרנז" in low:
        cat, r = "ספרים", REBBE_RASHAB
        if "תער\"ב" in low or "תערב" in low or "5672" in low:
            b = 'המשך תער"ב'
            v = "כללי"
            sec = parent or b
        elif "תרס\"ו" in low or "תרסו" in low or "5666" in low or "ס\"ו" in low:
            b = 'המשך תרס"ו'
            v = re.sub(r'^\d+[-\d]*\s*', '', parent).strip() or "כללי"
            sec = v
        else:
            b = "ספרי המאמרים וקונטרסים"
            v = 'ספר המאמרים תרנ"ז' if ("תרנז" in low or "תרנ\"ז" in low or "5657" in low) else (parent or "מאמרים")
            sec = parent or v
    # 7. Rayatz
    elif rk.startswith("audio/rayatz/") or "ריי\"צ" in low or "רייצ" in low:
        cat, r, b = "ספרים", REBBE_RAYYATZ, "ספרי המאמרים וקונטרסים"
        v = parent if parent and "רייצ" not in parent and "ריי\"צ" not in parent else "מאמרי הריי\"צ"
        sec = v
    # 8. Melukat
    elif "melukat" in low or "מלוקט" in low or rk.startswith("audio/melukat/"):
        cat, r, b = "ספרים", REBBE_LUBAVITCH, "ספר המאמרים מלוקט"
        m_vol = re.search(r'melukat[-\s]*(\d)', low) or re.search(r'מלוקט\s*([א-ו])', lp_norm)
        heb_vols = {"1": "א'", "2": "ב'", "3": "ג'", "4": "ד'", "5": "ה'", "6": "ו'"}
        if m_vol:
            vv = m_vol.group(1)
            v = f"מלוקט (מהדורת קה\"ת) — חלק {heb_vols.get(vv) or vv + chr(39)}"
        else:
            v = "מאמרים מלוקטים — כללי"
        sec = parent if (parent and "melukat" not in parent.lower() and "מלוקט" not in parent) else re.sub(r'\s*\d+\s*[a-dA-D]?$', '', fn_stem).strip()
    # 9. Rebbe Bilty Muga / Kuntresim / Hadranim / Sichos
    elif "בלתי מוגה" in low or "bilty muga" in low:
        cat, r, b, v, sec = "ספרים", REBBE_LUBAVITCH, "מאמרים (בלתי מוגה ותורת מנחם)", "מאמרים בלתי מוגה", parent or fn_stem
    elif "ענינה של תורת" in low or "enyna shel" in low or "inayana" in low:
        cat, r, b, v, sec = "ספרים", REBBE_LUBAVITCH, "קונטרסים", "קונטרס ענינה של תורת החסידות", "קונטרס ענינה של תורת החסידות"
    elif "בית רבינו" in low or "beis rabeynu" in low:
        cat, r, b, v, sec = "ספרים", REBBE_LUBAVITCH, "קונטרסים", "קונטרס בית רבינו שבבבל", "קונטרס בית רבינו שבבבל"
    elif "hadran" in low or "הדרן" in low or "הדרנים" in low:
        cat, r, b = "ספרים", REBBE_LUBAVITCH, "הדרנים"
        v = "הדרנים על משניות" if "mishnayos" in low else (parent or "הדרנים")
        sec = parent or fn_stem
    elif rk.startswith("audio/sichos/") or "שיחות" in low:
        cat, r, b, v, sec = "ספרים", REBBE_LUBAVITCH, "ליקוטי שיחות", "שיחות לפי פרשה / מועד", parent or fn_stem
    # 10. Parshios
    elif "פרשת השבוע" in low:
        cat, r, b = "פרשיות השבוע", "", (parent if parent.startswith("חומש") or parent.startswith("ספר") else "פרשיות כללי")
        if b.startswith("חמוש "):
            b = "ספר " + b[5:]
        elif b.startswith("חומש "):
            b = "ספר " + b[5:]
        v = fn_stem
        sec = fn_stem
    # 11. Inyana Dyoma
    elif "ענינא דיומא" in low or "הכנות לחגים" in low:
        cat, r, b = "ענינא דיומא", "", detect_month(lp_norm) or "מועדי השנה"
        v = parent or fn_stem
        sec = fn_stem
    else:
        cat, r, b = "סוגיות בחסידות", "", "מושגים וסוגיות בחסידות"
        v = parent if parent and parent not in ("אידיש", "עברית", "ר' יואל הרצאות") else "כללי"
        sec = parent or fn_stem

    return cat, r, b, v, sec, parent, grandparent

def main():
    m = json.load(open(MANIFEST, encoding="utf-8"))
    st = set(json.load(open(STATE, encoding="utf-8")))
    out = []
    skipped_excl = 0
    for it in m["audio_video"]:
        rk = it["r2_key"]
        if rk not in st:
            continue
        if rk.lower().endswith(VID_EXTS) or rk.lower().startswith("video/"):
            continue
        lp = it.get("orig_path") or it.get("local_path") or ""
        check_blob = (rk + " " + lp).lower()
        if any(bad in check_blob for bad in EXCLUDE_SUBSTRS):
            skipped_excl += 1
            continue
        cat, r, b, v, sec, parent, grandparent = classify(it)
        fn_stem = os.path.splitext(lp.split("\\")[-1])[0] if lp else os.path.splitext(rk.split("/")[-1])[0]
        title = clean_title(it.get("suggested_title") or fn_stem, parent)
        langs = detect_explicit_lang(lp, it.get("suggested_lang", ""), cat)
        m_hash = re.search(r'_([0-9a-f]{8})\.[a-z0-9]+$', rk, re.I)
        uid = f"r2_{m_hash.group(1)}" if m_hash else f"r2_{len(out)}"
        enc_key = "/".join(urllib.parse.quote(seg, safe="") for seg in rk.split("/"))
        au_url = f"{R2_BASE_URL}/{enc_key}"
        dir_hash = hashlib.md5(os.path.dirname(lp).lower().encode("utf-8")).hexdigest()[:6] if lp else "root"
        gid = f"r2_{cat}_{b}_{sec}_{dir_hash}"
        sub_ctx = " › ".join(x for x in (grandparent, parent) if x and x not in ("111 קול מנחם ראשי", "שמע"))
        out.append({
            "id": uid,
            "t": title,
            "cat": cat,
            "r": r,
            "b": b,
            "v": v,
            "sec": sec,
            "ser": f"ארכיון קול מנחם (R2) — {parent}" if parent else "ארכיון קול מנחם (R2)",
            "gid": gid,
            "sub": sub_ctx or "ארכיון קול מנחם (R2)",
            # The file's own album/artist tags often name the maamar when the folder does not.
            "alb": tag_label(it.get("id3")),
            "l": langs,
            "d": int(round(it.get("duration_sec") or 0)),
            "au": au_url,
            "yr_hint_text": f"{parent} {fn_stem}",
            "p_hint_text": f"{parent} {fn_stem}",
        })

    # Deduplicate any accidental id collision & disambiguate identical titles inside same gid
    dedup = {}
    for x in out:
        dedup[x["id"]] = x
    final_items = list(dedup.values())
    by_gid_t = collections.defaultdict(list)
    for x in final_items:
        by_gid_t[(x["gid"], x["t"].strip().lower())].append(x)
    for grp in by_gid_t.values():
        if len(grp) > 1:
            grp.sort(key=lambda z: z["id"])
            for idx_d, z in enumerate(grp, 1):
                z["t"] = f"{z['t']} ({idx_d})"

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(final_items, f, ensure_ascii=False, indent=2)

    print(f"Wrote {len(final_items)} confirmed-uploaded R2 audio items to {OUT_PATH} (excluded={skipped_excl})")
    print("By (cat, b):", collections.Counter((x["cat"], x["b"]) for x in final_items).most_common(25))
    print("By lang:", dict(collections.Counter(",".join(x["l"]) or "unknown" for x in final_items)))

if __name__ == "__main__":
    main()
