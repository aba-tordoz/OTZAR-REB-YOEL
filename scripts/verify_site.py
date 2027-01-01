"""Automatic checks before every commit. Run:  python scripts/verify_site.py          (all parts, one after the other, about ten minutes)
                                        python scripts/verify_site.py data player    (only these parts)
Needs Node.js, Google Chrome and `pip install playwright`. Uses no internet: recordings are replaced by silence.
One Chrome serves the whole run (scripts/browser.py says why): never start a second copy beside it.
Must end with ALL CHECKS PASSED and exit code 0."""
import gzip, contextlib, json, os, re, shutil, socket, sqlite3, subprocess, sys, tempfile, time, traceback, urllib.request
from browser import chrome
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = BROWSER = None                                      # the local server and the one Chrome of this run
DEVICES = {"phone": (390, 844, True), "small": (360, 640, True), "tablet": (820, 1180, True), "desktop": (1440, 900, False)}
failures = 0


def check(name, ok, detail=""):
    global failures
    failures += not ok
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   -> {detail}"))


# ---------------------------------------------------------------- browser
@contextlib.contextmanager
def site(device="phone", scheme="light", offline_copy=False, workers="block"):
    """A visitor who was never here: a new context of the same Chrome, with a storage of its own"""
    w, h, touch = DEVICES[device]
    log = {"errors": [], "requests": []}
    ctx = BROWSER.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, color_scheme=scheme, locale="he-IL", service_workers=workers, timezone_id="America/New_York")
    page = ctx.new_page()

    def outside(route):
        url = route.request.url
        if url.startswith((BASE, "data:", "blob:", "file:")) and "/api/stream" not in url:
            return route.continue_()
        if route.request.resource_type == "media" or "/api/stream" in url:
            return route.fulfill(status=302, headers={"location": BASE + "fake.wav?d=600", "access-control-allow-origin": "*"})
        return route.fulfill(status=200, content_type="text/html", body="outside page")

    if workers == "block":
        page.route("**/*", outside)
    page.on("pageerror", lambda e: log["errors"].append(str(e)))
    page.on("console", lambda m: log["errors"].append(m.text) if m.type == "error" and "404" not in m.text else None)
    page.on("request", lambda r: log["requests"].append(r.url))
    try:
        yield page, log
    finally:
        ctx.close()


def go(page, path="", wait=350):
    page.goto(BASE + path, wait_until="load")
    page.wait_for_timeout(wait)


STATE = """(() => { const P = OtzarPlayer, c = P.current(); return { s: P.state.status, id: c && c.id, t: Math.round(P.time()), title: c && c.title, part: P.state.part,
  parts: c && c.parts.length, i: P.state.index, q: P.state.queue.length } })()"""


def until(page, expression, seconds=15):
    end = time.time() + seconds                       # page.wait_for_function needs eval, which the site's security rules forbid
    while time.time() < end:
        if page.evaluate(expression):
            return True
        page.wait_for_timeout(100)
    return False


def playing(page):
    return until(page, "OtzarPlayer.state.status === 'playing' && OtzarPlayer.time() >= 0")


# ---------------------------------------------------------------- parts
def read(path, start="{"):
    text = open(os.path.join(ROOT, path), encoding="utf-8").read()
    return json.loads(text[text.index(start):max(text.rfind("}"), text.rfind('"')) + 1])


def data():
    """The files of the site: every recording has a place and an address, books follow the printed order"""
    boot = read("data/boot.js")
    books = {s[0]: read(f"data/books/{s[0]}.js") for s in boot["shelves"]}
    check("24 shelves, all in the library", len(books) == 24 and sorted(books) == sorted(s for g in boot["groups"] for s in g[1]), len(books))
    items = []
    for name in sorted(os.listdir(os.path.join(ROOT, "data", "chunks"))):
        items += json.loads((lambda t: t[t.index("["):t.rindex("]") + 1])(open(os.path.join(ROOT, "data", "chunks", name), encoding="utf-8").read()))
    ids = set()
    for n in range(16):
        ids |= {row.split(" ")[0] for row in read(f"data/ids/{n}.js", '"').split("\n")}
    missing = [i["id"] for i in items if i["id"] not in ids]
    check(f"all {len(items)} recordings can be opened by their id", len(items) > 12000 and not missing, missing[:5])
    bad = [p[2] for b in books.values() for l in b["l"] for p in l[1] if not re.match(r"^(?:[hrlamwcp][^:]+|uhttps?://.+|d[\w-]{15,}(?:\|[\w-]+)?|y[\w-]{11})$", p[0])]
    check("every recording has an address", not bad, bad[:5])
    host = open(os.path.join(ROOT, "api", "stream.js"), encoding="utf-8").read()
    player = open(os.path.join(ROOT, "js", "player.js"), encoding="utf-8").read()
    hosts = set(re.findall(r'\w: "https?://([^/"]+)/"', player)) | {re.sub(r"^https?://([^/]+).*", r"\1", p[0][1:]) for b in books.values() for l in b["l"] for p in l[1] if p[0][0] == "u"}
    check("clear sound works for every host (api/stream.js)", all(f'"{h}"' in host for h in hosts), [h for h in hosts if f'"{h}"' not in host])
    proxy = subprocess.run(["node", os.path.join(ROOT, "scripts", "verify_stream.js")], capture_output=True, text=True, encoding="utf-8")
    check("the sound server passes on every address of the site, and only those", proxy.returncode == 0, proxy.stderr[-600:])
    empty = [(s, u[1]) for s, b in books.items() for u in b["u"] if not u[4] and not u[5]]
    check("no empty folders", not empty, empty[:5])
    unnamed = [(s, u[0]) for s, b in books.items() if len(b["u"]) > 1 for u in b["u"] if not u[1].strip()]
    check("every folder has a name", not unnamed, unnamed[:5])
    names = [(s, x) for s, b in books.items() for x in [u[1] for u in b["u"]] + [v[0] for v in b["v"]] + [c[1] for c in b["c"]] if re.search(r"[A-Za-z]{3,}|\.mp3|_|\b5[67]\d\d\b|[Dd]rive|R2|צד [אב]", x)]
    check("folder names are plain Hebrew, without codes or sources", not names, names[:12])
    # names of recordings: every one has a name, no two in one folder are alike
    voices = {s[0]: s[9] for s in boot["shelves"]}
    alike, blank, words = [], [], []
    for s, b in books.items():
        for u in b["u"]:
            sets = [b["s"][i] for i in u[4] + u[5]]
            shown = [x[0] for x in sets]
            blank += [(s, u[1])] * shown.count("")
            if voices[s] in ("topics", "songs"):
                shown = [b["l"][l][0] or f"{u[1]} {n if len(x[2]) > 1 else ''}" for x in sets for n, l in enumerate(x[2])]
            alike += [(s, u[1], x) for x in set(shown) if shown.count(x) > 1]
        series = [c[1] for c in b["c"] if len(c) < 7]
        alike += [(s, "series", x) for x in set(series) if series.count(x) > 1]
        everything = [v[0] for v in b["v"]] + [t for u in b["u"] for t in u[1:3]] + [t for x in b["s"] for t in (x[0], x[3], x[5])] + [l[0] for l in b["l"]] + series
        words += [(s, t) for t in everything if t and re.search(r"""["“”]|[א-ת]'| - |צד [אב]|קלטת \d|^קלטות|(^| )לקות( |$)|אדמוה|לשויו|פינחס|תשד״מ|\(מספר""", t)]
    check("every recording has a name", not blank, blank[:5])
    check("no two recordings of one folder have the same name", not alike, alike[:5])
    check("names are in full words and one spelling", not words, words[:8])
    numbered = [(s, u[1]) for s, b in books.items() for u in b["u"] for i in u[4] if re.search(r"הקלטה \d+$", b["s"][i][0]) and not re.search("לא ידוע|לא זוה", u[1] + u[2])]
    check("recordings have only a number where nothing is known about them", not numbered, numbered[:5])
    dull = [(s, l[0]) for s, b in books.items() for l in b["l"] if re.search("^שיעור$|שיעור (ארוך|קצר|בינוני)$|בלתי מוגה$", l[0])]
    check("no lesson is called just 'lesson', or by its length", not dull, dull[:5])
    chapter = lambda t: (re.match(r"^(?:פרק|סימן|סעיף) ([א-ת״]{1,5})$", t) or [0, ""])[1]
    worth = lambda c: sum(dict(zip("אבגדהוזחטיכלמנסעפצקרשת", [*range(1, 10), *range(10, 100, 10), 100, 200, 300, 400]))[x] for x in c.replace("״", ""))
    outside = []
    for s, b in books.items():
        for c in b["c"]:
            told = re.search(r"(?:פרק|סימן|סעיף) ([א-ת״]{1,5}) עד ([א-ת״]{1,5})(?:,|$)", c[1] + ", " + c[5])
            for u in b["u"]:
                if told and chapter(u[1]) and set(u[4] + u[5]) & set(c[3]) and not worth(told[1]) <= worth(chapter(u[1])) <= worth(told[2]):
                    outside.append((s, u[1], c[1]))
    check("the name of a series covers every chapter where it is listed", not outside, outside[:5])
    check("series do not promise more than they have", not [c[1] for b in books.values() for c in b["c"] if "מתוך" in c[1] + c[5]] and not books["likutei-sichos"]["c"])
    short = [r for r in boot["start"] if r[6] == "he" and 5 <= r[5] <= 40]
    check("the first lessons include short ones in Hebrew", len(short) >= 3, [(r[3], r[5]) for r in boot["start"]])
    others = read("scripts/content/not_reb_yoel.json")["groups"]
    his = "\n".join(read(f"data/ids/{n}.js", '"') for n in range(16))
    gone = re.findall(r"^(\S+) -$", his, re.M)
    left = [i for i in gone if any(p[2] == i for b in books.values() for l in b["l"] for p in l[1])]
    check("recordings of other speakers are not on the site, and it knows that they were", len(others) >= 2 and len(gone) >= 160 and not left and "bemishnas" not in books, (len(gone), left[:3]))
    learned = {"tanya", "shaar-hayichud", "igeres-hateshuvah", "igeres-hakodesh", "samech-vov", "ayin-beis", "rashab", "inyana"}
    called = [(s, c[1]) for s, b in books.items() for c in b["c"] if ("סדר" in c[1]) and s not in learned]
    check("only a book learned in order has series: elsewhere they are cycles", not called and any("לגירסא" in c[1] for c in books["melukat"]["c"]), called[:4])
    shabbos = [books["chazaros"]["u"][i][1] for v, l in books["chazaros"]["v"] if v == "תשמ״ו" for i in l]
    leap = [next((i for i, t in enumerate(shabbos) if t.startswith("פרשת " + p)), -1) for p in ("ויקהל", "צו", "שמיני", "מצורע", "אחרי", "קדושים")]
    check("a leap year: Adar II comes before Nisan", -1 not in leap and leap == sorted(leap), shabbos)
    parts = [(row[2], row[3]) for row in boot["start"] if re.search(r"חלק|\([אב]\)", row[3])]
    other = [row[3] for row in boot["start"] if row[0] != "tanya" and row[3] not in [l[0] for l in books[row[0]]["l"] if any(p[2] == row[2] for p in l[1])]]
    check("the first lessons are whole and have the title of their page", not parts and not other, (parts, other))
    alone = [row[3] for row in boot["start"] if row[0] != "tanya" and not any(len(x[2]) == 1 and any(p[2] == row[2] for p in books[row[0]]["l"][x[2][0]][1]) for x in books[row[0]]["s"])]
    check("the first lessons stand alone, not in the middle of a series", not alone, alone)
    # recordings under three minutes stand last, under a name that says so; one file saved twice is one recording
    sizes = lambda b, s: [[p[1] for p in b["l"][l][1]] for l in b["s"][s][2]]
    total = lambda b, s: sum(map(sum, sizes(b, s))) if all(map(all, sizes(b, s))) else 0
    first, named, twice, title = [], [], [], {i["id"]: re.sub(r"\s", "", re.sub(r"\s*\(\d{1,2}\)\s*$", "", i.get("ot") or i["t"])).lower() for i in items}
    for slug, b in books.items():
        for u in b["u"] if voices[slug] != "songs" else []:
            tiny = [0 < total(b, s) < 180 for s in u[4]]
            first += [(slug, u[1])] * (tiny != sorted(tiny))
            named += [(slug, u[1], b["s"][s][0]) for s, t in zip(u[4], tiny) if t and voices[slug] != "topics" and not b["s"][s][0].startswith("קטע")]
            seen = {}
            for s in u[4]:
                key = (str(sizes(b, s)), "" if len(b["s"][s][2]) > 1 else str([title[p[2]] for p in b["l"][b["s"][s][2][0]][1]]))
                told = lambda x: set(b["s"][x][1].split(",")) - {""}
                if total(b, s) and (key[1] or len({sum(x) for x in sizes(b, s)}) > 1):
                    twice += [(slug, u[1], b["s"][s][0]) for o in seen.get(key, []) if not told(o) or not told(s) or told(o) == told(s)]
                    seen.setdefault(key, []).append(s)
    check("recordings under three minutes stand last in their folder", not first, first[:5])
    check("and are called short pieces, not lessons", not named, named[:5])
    check("one file saved twice is one recording", not twice, twice[:5])
    # a piece of a few minutes has no number among the lessons, and a tape that a machine cut into quarter hours is one lesson
    numbered = []
    for slug, b in books.items():
        if voices[slug] not in ("lessons", "", None): continue
        for u in b["u"]:
            for s in u[4]:
                known = sorted(sum(x) for x in sizes(b, s) if sum(x))
                whole = [d for d in known if d >= 600]
                usual = whole[len(whole) // 2] if whole else 0
                numbered += [(slug, u[1], b["s"][s][0], d) for d in known if d < 180 and usual >= 2 * d and len(known) > 1]
    check("a piece of a few minutes is not a lesson with a number", not numbered, numbered[:5])
    opens = [(slug, c[1], sum(books[slug]["l"][l][1][0][1] for l in books[slug]["s"][s][2][:1])) for slug, b in books.items() for c in b["c"] for s in c[3] if len(b["s"][s][2]) == 1 and 0 < sum(sizes(b, s)[0]) < 180]
    check("no series or cycle has a lesson of a minute", not opens, opens[:5])
    crumbs = [(u[1], sum(x)) for u in books["farbrengens"]["u"] if "לא זוהו" not in u[1] for s in u[4] if len(books["farbrengens"]["s"][s][2]) > 1 and not books["farbrengens"]["s"][s][0].startswith("קטע")
              for x in sizes(books["farbrengens"], s) if 0 < sum(x) < 60]
    check("a part of an evening is never a few seconds", len(crumbs) <= 1, crumbs[:5])
    # /s/<a quarter of a tape> opens the whole lesson at its own minute, and one with hardly any speech is not sent to another tape
    quarter = [re.search(rf"\b{i} (.+)", his).group(1).split(" ") for i in ("r2_9052cc4e", "r2_a7492997")]
    check("the link of a quarter of a tape opens at its minute in the whole lesson", quarter[0][3] == "2673" and quarter[1][:2] == quarter[0][:2] and quarter[1][3] == "4455", quarter)
    cuts = {t: [[round(sum(x) / 60) for x in sizes(books[slug], s)] for u in books[slug]["u"] if u[1].startswith(t) for s in u[4]] for slug, t in
            [("derech-mitzvosecha", "שרש מצות התפלה"), ("derech-mitzvosecha", "ציצית"), ("melukat", "גדול יהי׳ כבוד הבית הזה (תשכ״ב)"), ("hadranim", "הדרן על סדר הלימוד ליארצייט"), ("farbrengens", "י״ב אלול תשס״ה")]}
    check("tapes that a machine cut into equal pieces are whole lessons again", [92, 92, 93, 93, 93, 93, 75, 93, 93, 93] in cuts["שרש מצות התפלה"] and [79] in cuts["הדרן על סדר הלימוד ליארצייט"]
          and [120] in cuts["י״ב אלול תשס״ה"] and not [x for x in cuts["ציצית"] + cuts["גדול יהי׳ כבוד הבית הזה (תשכ״ב)"] if len(x) > 20 or x.count(15) > 2], cuts)
    # a recording that is in a fuller one is no choice of its own: its links open the same lesson there, and an old series keeps its address
    place = {row.split(" ")[0]: row.split(" ")[1:] for n in range(16) for row in read(f"data/ids/{n}.js", '"').split("\n")}
    opens = lambda i: (lambda b, l, part: b["l"][l][1][part][1])(books[boot["shelves"][int(place[i][0])][0]], int(place[i][1]), int((place[i] + ["0"])[2]))
    lengths = {i["id"]: i.get("d") for i in items}
    folded = {i: (lengths[i], opens(i)) for i in ["r2_5a1248ef", "r2_a3b70c64", "r2_e62f2721", "r2_988be6db", "oz_10019", "oz_10018"]}
    check("the link of a copy opens the same lesson in the fuller recording", all(abs(a - b) < 3 for a, b in folded.values()), folded)
    old = [c for c in books["tanya"]["c"] if c[0] == "13yqpoi"]
    check("a series that was a second copy keeps its address, and is listed once", old and old[0][6] and [c[3] for c in books["tanya"]["c"]].count(old[0][3]) == 2, [c[:2] for c in old])
    ranges = [(s, x[0]) for s, b in books.items() for x in b["s"] if re.search(r"\d+ (?:פרקים|סימנים|מאמרים)|מ?פרק \S+ עד|סדרה (?:ב|מ)", x[0])]
    check("on a chapter page a recording is not named by the chapters of its series", not ranges, ranges[:5])
    tube = lambda b, s: all(p[0][0] == "y" for l in b["s"][s][2] for p in b["l"][l][1])       # only on YouTube
    scraps = [(s, u[1]) for s, b in books.items() if voices[s] in ("lessons", "parts") for u in b["u"] if u[4] and 0 < total(b, u[4][0]) < 600 and not any(b["l"][l][0] for l in b["s"][u[4][0]][2]) and max(total(b, x) for x in u[4] if tube(b, u[4][0]) or not tube(b, x)) >= 2 * total(b, u[4][0])]
    check("a short piece is never first where there is a longer recording", not scraps, scraps[:5])
    silent = [(s, u[1]) for s, b in books.items() for u in b["u"] if u[4] and tube(b, u[4][0]) and not all(tube(b, x) for x in u[4])]
    check("a recording with sound comes before one that is only on YouTube", not silent, silent[:5])
    sounds = os.path.join(ROOT, "raw_cache", "audio_sigs.sqlite")                             # on the owner's computer only
    if os.path.exists(sounds):
        with contextlib.closing(sqlite3.connect(f"file:{sounds}?mode=ro", uri=True)) as db:
            short = [(i, lengths[i], round(d)) for i, d in db.execute("SELECT id, pcm_d FROM sigs WHERE status = 'ok'") if i in lengths and d - (lengths[i] or 0) > 60]
        check("no length on the site is shorter than the sound itself", not short, short[:5])
    brief = [(s, x[0], total(b, i)) for s, b in books.items() if voices[s] == "lessons" for i, x in enumerate(b["s"]) if re.match("שיעור קצר", x[0]) and total(b, i) >= 1800]
    check("what is called a short lesson is under half an hour", not brief, brief[:5])
    songs = books["nigunim"]
    listed = [[songs["l"][l][0] for s in u[4] for l in songs["s"][s][2]] for u in songs["u"]]
    named, others = [[x for x, u in zip(listed, songs["u"]) if u[6] == k] for k in (0, 1)]
    check("the melodies that have a name come first, the numbered ones after them", [u[6] for u in songs["u"]] == sorted(u[6] for u in songs["u"]) and len(sum(named, [])) > 25 and not [x for x in sum(named, []) if re.search(r" (?:[א-ת]׳|י״[א-ת])$|מס׳", x)]
          and sum(map(len, listed)) == len(songs["l"]) and not [x for x in sum(listed, []) if re.search("אשרנו|פרענק|כשאמיל|שמחה התוועדות", x)], named[:3])
    remarks = [(s, u[1], l[0]) for s, b in books.items() for u in b["u"] for x in u[4] for l in [b["l"][i] for i in b["s"][x][2]] if re.search(r"^חלקי|^חסרה? |\(חלקי|\(חסר", l[0])]
    check("what is missing in a recording is said in full words", not remarks, remarks[:5])
    last = books["topics"]["v"][-1]
    check("the topics end with the events, and a lesson on a parsha is not among them", last[0] == "הרצאות וכינוסים" and len(last[1]) == 3 and not any("נצבים" in l[0] for l in books["topics"]["l"]), last)
    counted = [x for slug in ("chazaros", "nigunim") for x in [u[1] for u in books[slug]["u"]] + [l[0] for l in books[slug]["l"]] if re.search(r"\d+ מתוך \d", x)]
    check("different evenings and melodies are not numbered as parts of one", not counted, counted[:3])
    short_names = [(slug, u[1]) for slug, b in books.items() for u in b["u"] if re.search(r"(?<![א-ת])ש״פ|נצו״י|אתדל|שמח״ת|ושמ״ע", u[1] + " " + u[2]) or (slug == "torah-or" and not re.search(" · דף [א-ת]{1,3}, [א-ד]$", u[1]))]
    check("names of folders have no abbreviations that a newcomer cannot read", not short_names, short_names[:5])
    pdf = [i["id"] for i in items if i.get("f") == ["pdf"]]
    check("PDFs stay hidden", not pdf, pdf[:3])
    local = [f for d, _, fs in os.walk(ROOT) if ".git" not in d and "raw_cache" not in d and "dist" not in d for f in fs if re.search(r"\.(mp3|m4a|wav|mp4|pdf|wma|ogg)$", f, re.I)]
    check("no recordings or PDFs in the project", not local, local[:3])

    def titles(slug, vol=None):
        b = books[slug]
        units = [(b["u"][i][7], v, b["u"][i][1], b["u"][i][3]) for v, (_, l) in enumerate(b["v"]) for i in l]
        return [(t, n) for _, v, t, n in sorted(units, key=lambda x: (x[1], x[0])) if vol is None or v == vol]

    tan = [t for t, _ in titles("tanya")]
    chapters = [t for t in tan if re.match(r"^פרק [א-ת״׳]+$", t)]
    check("Tanya: chapters 1 to 53 in order", len(chapters) == 53 and chapters[0].startswith("פרק א") and chapters[-1] == "פרק נ״ג", (len(chapters), chapters[:3], chapters[-2:]))
    check("Tanya: title page first, no range folders", tan[0] == "דף השער והקדמה" and not [t for t in tan if re.match(r"^פרקים [א-ת]", t) and t != "פרקים שונים"], tan[:3])
    sv = titles("samech-vov")
    num = [t for t, n in sv if n]
    at = lambda s: next((i for i, t in enumerate(num) if t.startswith(s)), -1)
    numbers = {t: n for slug in ("samech-vov", "ayin-beis") for t, n in titles(slug) if n}
    check("5666: the maamarim carry their printed numbers", [numbers.get(t) for t in ("זה היום", "אז ישיר ישראל", "קדש ישראל לה׳ (תרס״ח)")] == ["ב", "לד", "נט"], numbers)
    check("5666: printed order", 0 <= at("החודש הזה") < at("כי עמך מקור") < at("אז ישיר"), [at("החודש הזה"), at("כי עמך מקור"), at("אז ישיר")])
    check("5672: the maamarim carry their printed numbers", [numbers.get(t) for t in ("ועתה ישראל", "אתם נצבים")] == ["יג", "יז"], numbers)
    silent = [(s, u[1]) for s, b in books.items() for u in b["u"] if not u[4] + u[5]] + [s for s, b in books.items() if b["e"]]
    check("what has no recording is in no list", not silent, silent[:5])
    vols = [v[0] for v in books["melukat"]["v"]]
    check("Melukat: volumes 1 to 6 in order", vols[:6] == [f"מלוקט {c}׳" for c in "אבגדהו"], vols)
    check("Melukat: at least 125 maamarim with recordings", sum(len(v[1]) for v in books["melukat"]["v"][:6]) >= 125)
    check("Kuntres Inyana has its 21 sections", len(titles("inyana")) >= 21 or len(books["inyana"]["u"]) == 1, len(titles("inyana")))
    # Vercel reads these addresses with path-to-regexp, and one it does not understand stops the whole version from going live
    rules = json.load(open(os.path.join(ROOT, "vercel.json"), encoding="utf-8"))
    def strange(source):
        depth, text = 0, re.sub(r"\\.", "_", source)
        for i, c in enumerate(text):
            if c == "(":
                if (text[i + 1:i + 2] == "?") != (depth > 0): return True      # a group must be plain outside, and (?: ) inside another
                depth += 1
            depth -= c == ")"
        return depth != 0 or not source.startswith("/")
    odd = [r["source"] for kind in ("rewrites", "headers", "redirects") for r in rules.get(kind, []) if strange(r["source"])]
    check("Vercel understands every address in vercel.json", not odd and strange("/upload(?:\\.html)?"), odd)
    size = lambda f: os.path.getsize(os.path.join(ROOT, f)) // 1024
    # What a phone downloads on the first visit: the files as they are sent, compressed
    sent = lambda f: len(gzip.compress(open(os.path.join(ROOT, f), "rb").read(), 9))
    weight = sum(sent(f) for f in ("index.html", "styles.css", "js/early.js", "js/text.js", "js/views.js", "js/player.js", "js/app.js", "data/boot.js"))
    check("the first visit stays light: under 81 KB of code and lists", weight < 81 * 1024, f"{weight // 1024} KB")
    check("no file of a book is heavy", max(size(f"data/books/{s}.js") for s in books) < 420, max((size(f"data/books/{s}.js"), s) for s in books))
    week = boot["weeks"]
    check("the weekly parsha table covers the coming year", (time.time() - time.mktime(time.strptime(week["first"], "%Y-%m-%d"))) / 604800 + 52 < len(week["abroad"]))
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    secret = subprocess.run(["git", "grep", "-nIiE", r"secret_access_key\s*=\s*\w|AKIA[0-9A-Z]{16}", "--", ".", ":!scripts/verify_site.py"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", env=env).stdout
    check("no keys in the project", not secret, secret[:100])


def pages():
    """Every kind of page opens on a phone, says what it is, and home loads no book"""
    with site("phone") as (p, log):
        go(p, "", 900)
        books = [u for u in log["requests"] if "/data/" in u and "boot.js" not in u]
        print("Boot chunk requests:", len(books))
        check("home downloads no book and no search index", not books, books[:3])
        check("home names this week's parsha", "פרשת" in p.inner_text("#homeWeek"), p.inner_text("#homeWeek"))
        check("home offers lessons that play in one tap", p.locator(".home [data-play-id]").count() >= 4)
        for path, word in [("library", "ספרייה"), ("tanya", "תניא"), ("tanya/series", "תניא"), ("melukat", "מלוקט"), ("nigunim", "ניגונים"), ("inyana", "ענינה"), ("search?q=tanya", "חיפוש"), ("my", "שלי"), ("more", "עוד"), ("feedback", "כתבו לנו"), ("send", "הקלטות"), ("about", "על האתר"), ("nothing-here", "העמוד לא נמצא")]:
            go(p, path)
            check(f"/{path}", word in p.inner_text("main h1") and p.title().endswith("אוצר שיעורי ר׳ יואל"), p.title())
        check("the About page is hidden", not p.evaluate("fetch('/more').then(r=>r.text()).then(t=>/href=\"[^\"]*about\"/.test(t))") and "noindex" in urllib.request.urlopen(BASE + "about").read().decode())
        chapters(p)
        choosing(p)
        come_back(p)
        go(p, "samech-vov")
        rows = p.locator(".row").count()
        go(p, "samech-vov?all=1")      # an address that somebody kept from the time there was such a button
        check("maamarim without a recording are not shown, and not offered", rows > 20 and p.locator(".row").count() == rows and "אין הקלטה" not in p.inner_text("main") and "אין להם" not in p.inner_text("main"), rows)
        for q, want in [("תניא לב", "פרק ל״ב"), ("basi legani", "באתי לגני"), ('לקו"ש חלק ו', "חלק ו"), ('י"ט כסלו', "י״ט כסלו"), (",bht", "תניא"), ("ניגון", "ניגונים"), ("שיעור של ר' יואל כהן על גאולה", "גאול")]:
            go(p, "search?q=" + urllib.request.quote(q), 500)
            check(f"search: {q}", want in p.inner_text("#found .rows"), p.inner_text("#found")[:80])
        go(p, "search?q=" + urllib.request.quote("קשקשתא בלבלתא"), 400)
        check("a search without results helps", p.locator("#found .empty").count() == 1)
        print("Console/Page errors:", len(log["errors"]))
        check("no errors", not log["errors"], log["errors"][:3])


def chapters(p):
    """What the pages say. The visitors are bochurim and anash: facts about what is here, and no lessons on what Chassidus is"""
    long = {s: read(f"data/books/{s}.js")["a"] for s in p.evaluate("OTZAR_BOOT.shelves.map(s => s[0])")}
    check("every shelf says in a few words what is on it", all(15 < len(t) < 130 for t in long.values()), {s: t for s, t in long.items() if not 15 < len(t) < 130})
    talk = re.compile("מליובאוויטש|שניאורסון|מליאדי|מייסד חב״ד|הרבי ה(?:שלישי|חמישי|שישי)|לא יודעים|להתחיל מכאן|לטעום")
    said = [x for x in [*long.items(), ("home", p.evaluate("OtzarViews.home(OTZAR_BOOT, {})")), ("library", p.evaluate("OtzarViews.library(OTZAR_BOOT)"))] if talk.search(x[1])]
    check("nobody is told who the Rebbeim were", not said, said[:2])
    check("the library goes by the Rebbeim", p.evaluate("OTZAR_BOOT.groups.map(g => g[0]).slice(0, 5)") == ["אדמו״ר הזקן", "אדמו״ר הצמח צדק", "אדמו״ר הרש״ב", "אדמו״ר הריי״צ", "הרבי"])
    go(p, "")
    check("home says what is here, and carries no picture of a logo", "חזרות" in p.inner_text(".hero") and p.locator("#top img, .hero img").count() == 0)
    p.click(".hero [data-act=lang][data-value=he]")
    p.wait_for_timeout(200)
    rows = p.locator("[aria-labelledby=hStart] .row small").all_inner_texts()
    check("who chose Hebrew is offered short Hebrew lessons first", len(rows) == 6 and all("עברית" in r and "שעה" not in r for r in rows[:4]), rows)
    check("the weekly card says its language", "אידיש" in p.inner_text("#homeWeek"), p.inner_text("#homeWeek"))
    small = p.inner_text("#homeLang")
    check("home asks for the language once, and then only a small line is left, that keeps the place", "שיעורים בעברית" in small and "אידיש" not in small and p.evaluate("document.activeElement.dataset.act") == "ask-lang", small)
    p.click("[data-act=ask-lang]")
    p.wait_for_timeout(200)
    check("it opens the question again, on the language that was chosen", p.evaluate("document.activeElement.dataset.value") == "he" and p.get_attribute(".hero [data-value=he]", "aria-pressed") == "true")
    p.click(".hero [data-act=lang][data-value='']")
    p.wait_for_timeout(200)
    check("'all' is an answer too", "בכל השפות" in p.inner_text("#homeLang") and p.locator(".hero [data-act=lang]").count() == 0)
    p.evaluate("OtzarApp.acts.lang({ value: 'he' })")
    go(p, "")
    check("and does not ask again", p.locator(".hero [data-act=lang]").count() == 0 and "שיעורים בעברית" in p.inner_text("#homeLang"))
    chapter = p.evaluate("OtzarApp.book('tanya').then(b => 'tanya/' + b.u.find(u => u[1] === 'פרק י״ב')[0])")
    go(p, chapter)
    name = ".takes > .fold"
    check("a chapter offers one big button and at most three recordings", p.locator(".play-big").count() == 1 and 2 <= p.locator(name).count() <= 3 and not p.evaluate("document.querySelector('.more-takes').open"))
    check("each with its reason", p.locator(name + " .why").count() == p.locator(name).count(), p.inner_text(".takes"))
    check("the language is chosen on the page itself, and the first recording follows it", "עברית" in p.locator(name).first.inner_text())
    p.click(".takes [data-act=lang][data-value='']")
    p.wait_for_timeout(200)
    check("the chosen language keeps the focus", p.evaluate("document.activeElement.dataset.act + document.activeElement.dataset.value") == "lang")
    p.click(".play-big")
    check("the big button plays the first of the three", playing(p) and p.evaluate("OtzarPlayer.current().set == document.querySelector('.takes > .fold [data-play-set]').dataset.playSet"))
    p.evaluate("OtzarPlayer.stop()")
    labels = []
    for path in ["", chapter, "tanya", "tanya/series", "nigunim", "parsha", "more", "search?q=tanya"]:
        go(p, path, 250)
        labels += p.evaluate("[...document.querySelectorAll('.play-big, .disc[aria-label], [data-act=toggle]')].map(e => e.getAttribute('aria-label') || e.innerText).filter(t => /^ניגון/.test(t.trim()))")
    check("ניגון is only a melody", not labels, labels[:3])
    check("lengths are written properly", p.evaluate("[OtzarViews.length(7260), OtzarViews.length(5400)].join('|')") == "שעתיים ודקה|שעה ו־30 דק׳")
    plain_words(p)
    go(p, "parsha")
    check("the parsha shelf opens with this week", "פרשת" in p.inner_text("main [aria-labelledby=hWeek]"))
    p.evaluate("OtzarApp.book('parsha').then(b => OtzarApp.go('parsha/' + b.u.find(u => u[1] === 'וירא')[0]))")
    p.wait_for_timeout(300)
    more = p.locator(".elsewhere .row a")
    names = more.all_inner_texts()
    check("a parsha page leads to its sichos and chazaros", {p.evaluate("e => e.dataset.go.split('/')[0]", h) for h in more.element_handles()} == {"likutei-sichos", "chazaros"} and all("וירא" in n for n in names), names)
    more.last.click()
    p.wait_for_timeout(400)
    check("and the link opens", "וירא" in p.inner_text("h1") and "/chazaros/" in p.url, p.url)
    week = re.sub("<[^>]+>", " ", p.evaluate("OtzarApp.weekHtml(new Date(2026, 11, 29))"))
    check("the home page offers כ״ד טבת, and explains to nobody what it is", "כ״ד טבת" in week and "הילולא" not in week, week)
    told = p.evaluate("""async () => { const out = []; for (const s of OTZAR_BOOT.shelves.map(s => s[0]).filter(s => !OtzarApp.V.isSeries(s))) { const b = await OtzarApp.book(s), shelf = OtzarApp.V.shelfOf(OTZAR_BOOT, s);
      for (const u of b.u) { const html = OtzarApp.V.unitPage(OTZAR_BOOT, s, b, u[0]); if (/חלק מסדרה/.test(html)) out.push(s + '/' + u[0]); } } return out; }""")
    check("outside Tanya and the hemsheichim no recording is called a part of a series", not told, told[:5])
    days = [d for _, _, units in read("data/boot.js")["days"] for d in units if d[2] and re.search(r"חנוכה|פורים|פסח|שבועות|סוכות|כיפור|ראש השנה", d[1])]
    check("and nobody is told what Chanukah is", not days, days)
    go(p, "melukat?open=1")
    text = p.inner_text("details.vol[open]")
    check("Melukat: the year stands once in a row, and the printing date is on the maamar's own page", "תש" in text and "נאמר" not in text and "קונטרס" not in text, text[:90])
    check("Melukat: the shelf says what the year is, and has no tab of series", "השנה שבה נאמר" in p.inner_text(".shelf-head") and not p.locator(".tabs2").count())
    gives = p.evaluate("""async () => { const b = await OtzarApp.book('melukat'), c = b.c.find(c => /לגירסא/.test(c[1])); return [c[0], b.u[c[4][3]][0], b.u[c[4][4]][0], b.u[c[4][4]][1], c[3][4]]; }""")
    go(p, "melukat/" + gives[1])
    says = p.inner_text(".cycle")
    check("a maamar of a cycle leads to the next maamar and to the whole cycle", gives[3] in says and p.locator(f".cycle a[data-go='melukat/series/{gives[0]}']").count() == 1, says)
    p.click(".cycle a >> nth=0")
    p.wait_for_timeout(300)
    check("and the link opens it", p.url.endswith("/melukat/" + gives[2]) and gives[3] in p.inner_text("h1"), p.url)
    p.evaluate("document.querySelectorAll('main details').forEach(d => { d.open = true; })")
    p.locator(f"main [data-act=lesson][data-set='{gives[4]}']").first.click()
    p.click(f"#sheet a[data-go='melukat/series/{gives[0]}']")
    p.wait_for_timeout(300)
    check("so does the menu of a lesson, and the cycle has a page of its own", "לגירסא" in p.inner_text("h1") and "השמעת המחזור" in p.inner_text(".actions") and "סדר" not in p.inner_text("#page"), p.inner_text("#page")[:120])
    for act, value in [("lang", "yi"), ("theme", "dark"), ("theme", ""), ("lang", "")]:
        go(p, "more", 200)
        p.locator(f"[data-act={act}][data-value='{value}']").focus()
        p.keyboard.press("Enter")
        p.wait_for_timeout(150)
        check(f"setting {act} '{value}' keeps the focus", p.evaluate("document.activeElement.dataset.act + '=' + document.activeElement.dataset.value") == f"{act}={value}")


def plain_words(p):
    """Pages that say what is known, once, and no more (the visitor has chosen Hebrew)"""
    def unit(slug, title):
        path = p.evaluate("([s, t]) => OtzarApp.book(s).then(b => s + '/' + b.u.find(u => u[1] === t)[0])", [slug, title])
        go(p, path, 250)
        return p.inner_text("main")
    p.evaluate("OtzarApp.acts.lang({ value: 'he' })")
    for slug, words in [("parsha", "לא ידוע לנו על שיעורים בעברית"), ("moadim", "בעברית יש כאן רק שיעור אחד: יום כיפור"), ("igeres-hateshuvah", "כאן יש רק שיעורים באידיש")]:
        go(p, slug, 250)
        check(f"/{slug} says there is little or nothing in Hebrew", words in p.inner_text(".no-lang") and p.locator(".no-lang a").last.get_attribute("href").startswith("/search?q="), p.inner_text("main")[:200])
    p.evaluate("OtzarApp.acts.lang({ value: '' })")
    go(p, "farbrengens?open=2", 250)
    check("rows of farbrengens name the language", p.locator("details[open] .row small", has_text="אידיש").count() > 5 and p.locator("details[open] .row small", has_text="עברית").count() > 0)
    go(p, "tanya/series", 250)
    check("series are not called complete, and gaps are told", "שלמות" not in p.inner_text(".tabs2") and "דילוגים" in p.inner_text(".tabs2 + .hint") and re.search(r"\d+ פרקים, מפרק", p.inner_text("main")))
    text = unit("farbrengens", "כסלו (שנה לא ידועה)")
    check("recordings of an unknown date are not called one event", "אותה התוועדות" not in text and "הקלטה 1" in text and "רביעית" not in text, text[:200])
    evenings = p.evaluate("OtzarApp.go('farbrengens') || OtzarApp.book('farbrengens').then(b => b.f.map(([id]) => { const u = b.u.find(x => x[0] === id); return [u[1], b.s[u[4][0]][1], b.s[u[4][0]][2].flatMap(l => b.l[l][1].map(x => x[1])).reduce((x, y) => x + y, 0), u[4].length]; }))")
    p.wait_for_timeout(250)
    check("the farbrengens open with a few evenings to begin with, each with its reason: one in Hebrew, one short, one of י״ט כסלו", p.locator("[aria-labelledby=f0] .row .why").count() == len(evenings) == 4
          and any(x[1] == "he" for x in evenings) and any(1200 < x[2] < 1800 for x in evenings) and any("י״ט כסלו" in x[0] for x in evenings) and all(x[3] == 1 for x in evenings), evenings)
    text = unit("samech-vov", "החודש הזה וההמשך — מאמר שלא זוהה")
    check("six hours are not called the shortest", "הקצרה ביותר" not in text and "לא יודעים" not in text, text[:300])
    go(p, "chazaros/2nyh3f8", 250)
    row = p.inner_text(".lessons .row-text").split("\n")
    check("an evening whose end is missing keeps its name, and says so in the small line", row[0] == "פרשת בלק" and row[-1].endswith("הסוף חסר בהקלטה"), row)
    go(p, "nigunim", 250)
    check("the numbered melodies are closed groups, and the big button starts a melody with a name", p.locator(".contents details:not([open])").count() > 5 and p.evaluate("document.querySelector('main').innerText.indexOf('שלש תנועות') < 400"), p.inner_text("main")[:300])
    text = unit("moadim", "י״ט כסלו")
    check("the page of a day leads to its farbrengens", "עוד על י״ט כסלו" in text and p.locator(".elsewhere [data-go^='farbrengens/']").count() > 30, text[-200:])
    text = unit("moadim", "חנוכה")
    check("the year is not written twice in a row", p.evaluate("[...document.querySelectorAll('main > .rows .row-text')].every(e => { const y = e.innerText.match(/ת[א-ת]*״[א-ת]/g) || []; return new Set(y).size === y.length; })"), text[:300])
    text = unit("maamarim", "זה היום עשה ה׳ (תשל״ח)")
    check("a page with one lesson shows its row alone", p.locator(".take .row").count() == 1 and "שיעור אחד" not in text and text.count("שעה ו־11") == 1, text)
    text = unit("likutei-sichos", "ויגש — שיחה ב")
    check("an unknown length is not hidden in the total", "יותר מ־24 דק׳" in text, text)


def choosing(p):
    """Help for whoever does not know what to choose"""
    def unit(slug, title):
        go(p, p.evaluate("([s, t]) => OtzarApp.book(s).then(b => s + '/' + b.u.find(u => u[1] === t)[0])", [slug, title]), 250)
        return p.inner_text("main")
    p.evaluate("OtzarApp.acts.lang({ value: 'he' })")
    text = unit("melukat", "בלילה ההוא (תשכ״ה)")
    check("a piece of a minute is not offered as the Hebrew lesson", "בעברית יש כאן רק קטע קצר" in text and "קטע" not in p.inner_text(".takes >> nth=0") and p.locator(".scraps .fold").count() == 2, text[:300])
    p.click(".play-big")
    check("and the big button does not start it", until(p, "!!OtzarPlayer.current()") and p.evaluate("OtzarPlayer.current().d") > 180, p.evaluate(STATE))
    unit("melukat", "בלילה ההוא (תשכ״ה)")
    p.click(".scraps summary")
    p.locator(".scraps .row-main").first.click()
    check("it still plays when it is chosen", playing(p) and p.evaluate("OtzarPlayer.current().d") == 60)
    p.evaluate("""(() => { const id = OtzarPlayer.current().parts[0][2]; OtzarPlayer.stop(); localStorage.setItem('reb_yoel_progress_v1', JSON.stringify({ [id]: { t: 60, d: 60, w: Math.floor(Date.now() / 1000) + 60 } })); })()""")
    unit("melukat", "בלילה ההוא (תשכ״ה)")
    p.click(".play-big")
    check("nor after it was heard to its end", until(p, "!!OtzarPlayer.current()") and p.evaluate("OtzarPlayer.current().d") > 180, p.evaluate(STATE))
    p.evaluate("OtzarPlayer.stop(); OtzarApp.acts.lang({ value: '' })")
    copies = [i for n in range(16) for i in re.findall(r"\br2_(?:129d696c|974a8413|98d67a30|eed03210)\w*", read(f"data/ids/{n}.js", '"'))]
    names = {urllib.request.urlopen(BASE + "s/" + i).read().decode().split("<title>")[1].split("|")[0] for i in copies}
    check("four copies of one file are one recording, and the link of each still opens it", len(copies) == 4 and len(names) == 1 and "בלילה ההוא" in "".join(names), (copies, names))
    text = unit("melukat", "באתי לגני (תשי״א)")
    check("the first recording says why it is first, and a short one is not offered twice", "הארוכה והמפורטת ביותר" in text and "הקצרה ביותר" in text and "לזמן קצר" not in text, text[:300])
    text = unit("tanya", "פרק ו")
    check("where no short one is offered, there is one lesson for a short time", "שיעור קצר: " in text, text[:300])
    p.click(".takes .hint button")
    check("it is one lesson of 20 to 40 minutes", playing(p) and 1200 <= p.evaluate("OtzarPlayer.current().d") <= 2400, p.evaluate(STATE))
    p.evaluate("OtzarPlayer.stop()")
    go(p, "igeres-hakodesh", 250)
    text = p.inner_text("main")
    check("אגרת הקודש does not speak of what has no recording", "אין הקלטה" not in text and "קונטרס אחרון" not in text, text[-200:])
    go(p, "tanya/series", 250)
    check("the series page offers a few first, each with a reason, and all of them are there", 3 <= p.locator("[aria-labelledby=c0] .row").count() <= 4 and p.locator("[aria-labelledby=c0] .why").count() == p.locator("[aria-labelledby=c0] .row").count()
          and p.evaluate("document.querySelectorAll('main .rows .row').length") == p.evaluate("OtzarApp.book('tanya').then(b => b.c.filter(c => !c[6]).length)"), p.inner_text("main")[:400])
    p.click("main .chips [data-value=he]")
    p.wait_for_timeout(200)
    check("in the chosen language, which is said once in a row", all(t.count("עברית") == 1 for t in p.locator("[aria-labelledby=c0] .row .row-text").all_inner_texts()), p.inner_text("[aria-labelledby=c0]"))
    p.evaluate("OtzarApp.acts.lang({ value: '' })")
    go(p, "farbrengens", 250)
    check("speeches are not counted as farbrengens", re.search(r"נאומי ר׳ יואל\s+\d+ הקלטות", p.inner_text("main")), p.inner_text("main")[-300:])


def come_back(p):
    """The link above a page returns to the visitor's place"""
    go(p, "melukat?open=2")
    row = p.locator("details.vol[open] .row-main").nth(20)
    row.scroll_into_view_if_needed()
    y = p.evaluate("scrollY")
    row.click()
    p.wait_for_timeout(300)
    unit = p.url.split("/")[-1]
    p.click(".back")
    p.wait_for_timeout(400)
    check("back to the book: same volume, same place", p.url.endswith("/melukat?open=2") and y > 300 and abs(p.evaluate("scrollY") - y) < 5, (p.url, y, p.evaluate("scrollY")))
    go(p, "melukat/" + unit)
    p.click(".back")
    p.wait_for_timeout(400)
    seen = p.evaluate("u => { const r = document.querySelector(`[data-go$='/${u}']`)?.getBoundingClientRect(); return !!r && r.top > 0 && r.bottom < innerHeight; }", unit)
    check("from a shared link: the maamar's row is in view", seen and "open=2" in p.url, p.url)
    go(p, "search?q=" + urllib.request.quote("באתי לגני"), 500)
    p.locator("#found a.row-main").last.click()
    p.wait_for_timeout(400)
    check("from the search the link says so", "תוצאות החיפוש" in p.inner_text(".back"), p.inner_text(".back"))
    p.click(".back")
    p.wait_for_timeout(500)
    check("and returns to the results", "/search?q=" in p.url and p.locator("#found .row").count() > 3, p.url)


# a Tanya lesson that stands in two chapters under two names, and what the other chapter has besides it
TWO_CHAPTERS = """(async () => { const V = OtzarViews, b = await OtzarApp.book('tanya'), shelf = V.shelfOf(OTZAR_BOOT, 'tanya'), seen = {};
  for (let i = 0; i < b.u.length; i++) { const u = V.readUnit(b, i); for (const s of u.sets) b.s[s][2].forEach((l, at) => { const t = V.track(shelf, b, u, s, at); (seen[t.id] ||= []).push([u.id, t.title, s, at, t.parts.length]); }); }
  const [id, units] = Object.entries(seen).find(([, x]) => x.length > 1 && x[0][1] !== x[1][1] && x[0][4] === 1);
  return { id, units: units.slice(0, 2).map(x => x.slice(0, 2)), set: units[1][2], at: units[1][3] }; })()"""


def links():
    """Old addresses, shared links and link previews"""
    own = {"ha_2584": "פרק ח", "vc_6200": "פרק ג", "oz_3204": "פרק מ״", "gd_0B0mZErZUkpIRN2JESWt1NDBZT2M": "פרק י ", "gd_0B0mZErZUkpIRc0VyNkxfaVhqU1k": "פרק ל״ב"}
    seen = {i: urllib.request.urlopen(BASE + "s/" + i).read().decode().split("<title>")[1].split("</title>")[0] for i in own}
    check("the link of a copy opens the chapter the copy is filed in", all(name in seen[i] for i, name in own.items()), seen)
    with site("phone") as (p, log):
        old = '?cat=ספרים&r=כ"ק אדמו"ר&b=ספר המאמרים מלוקט'
        for path, want in [("?shiur=ha_3205&t=30", "/topics/"), ("share?shiur=ha_3205", "/topics/"), ("s/ha_3205?t=60", "/topics/"), ("basi5727", "/maamarim/"), ("?go=tanya", "/tanya"), ("?view=catalog&q=tanya&lang=yi", "/search?q=tanya&lang=yi"),
                           ("?view=saved", "/my"), ("?view=feedback", "/feedback"), ("?view=submitArchive", "/send"), ("?view=portals", "/more"), (old, "/melukat"), ("tanya/old-name", "/tanya")]:
            go(p, path, 500)
            check(f"old link {path[:34]}", want in p.url, p.url)
        check("a page that is gone says so above the book", "העמוד הועבר" in p.inner_text("main") and p.locator(".chapter").count() > 40)
        p.evaluate("(() => { navigator.share = undefined; Object.defineProperty(navigator, 'share', { value: d => { window.shared = d; return Promise.resolve(); } }); })()")
        p.locator(".chapter").nth(11).click()
        p.wait_for_timeout(300)
        p.click("[data-act=share-unit]")
        unit = p.evaluate("shared.text")
        p.click(".play-big")
        until(p, "OtzarPlayer.current()")
        p.click(".mini-open")
        p.click("#full [data-act=share-now]")
        check("what is shared names the book", "תניא" in unit and "פרק י״ב" in unit and p.evaluate("shared.text").startswith("תניא, פרק י״ב"), [unit, p.evaluate("shared.text")])
        go(p, "s/ha_3205?t=60", 600)
        a = p.evaluate(STATE)
        check("a shared lesson opens ready at its minute, silent until tapped", a["id"] == "ha_3205" and a["t"] == 60 and a["s"] == "paused" and p.evaluate("full.open"), a)
        p.reload()
        p.wait_for_timeout(700)
        b = p.evaluate(STATE)
        check("after a refresh the shared lesson still waits at its minute", b["id"] == "ha_3205" and b["t"] == 60 and b["s"] == "paused" and not p.evaluate("full.open") and p.locator("details[open] .row.now, .one.now, .row.now").first.is_visible(), b)
        p.evaluate("OtzarApp.go('s/r2_42c485d0?t=60')")
        until(p, "OtzarPlayer.current()?.parts.length === 2 && full.open")
        kept = p.evaluate("(() => { OtzarPlayer.current().parts[0][1] += 900; const x = [OtzarPlayer.state.part, OtzarPlayer.position()]; dispatchEvent(new Event('pagehide')); return x; })()")
        p.reload()
        until(p, "OtzarPlayer.current()", 5)
        again = p.evaluate("[OtzarPlayer.state.part, OtzarPlayer.position()]")
        check("after a refresh the same side of the tape waits, also when a length was wrong", kept == [1, 60] and again == [1, 60], (kept, again))
        p.evaluate("OtzarPlayer.stop()")
        p.evaluate("OtzarApp.go('s/r2_09302537?t=2400')")                                       # further than the length that is known
        check("a shared minute stays in its own file", until(p, "full.open && OtzarPlayer.state.part === 0 && OtzarPlayer.position() === 2400", 5), p.evaluate("[OtzarPlayer.state.part, OtzarPlayer.position()]"))
        p.evaluate("OtzarPlayer.stop()")
        # two files: the minute in the link is counted inside the file that plays
        p.evaluate("(() => { Object.defineProperty(navigator, 'share', { value: d => { window.shared = d; return Promise.resolve(); } }); })()")
        p.evaluate("OtzarApp.go('s/r2_42c485d0?t=60')")
        until(p, "OtzarPlayer.current()?.parts.length === 2 && full.open")
        a = p.evaluate(STATE)
        p.click("#full [data-act=share-now]")
        p.click("#sheet [data-act=share-here]")
        got = p.evaluate("shared")
        check("a lesson of two files is shared with its minute", a["part"] == 1 and "/s/r2_42c485d0?in=" in got["url"] and got["url"].endswith("&t=60") and p.evaluate("OtzarApp.V.clock(OtzarPlayer.time())") in got["text"], (a, got))
        until(p, "!sheet.open")
        p.click("#full [data-act=share-now]")
        p.click("#sheet [data-act=share-track]")
        check("or from its beginning", "/s/" + a["id"] + "?in=" in p.evaluate("shared.url") and "t=" not in p.evaluate("shared.url"), p.evaluate("shared"))
        # one recording on two chapters: the link keeps the chapter it was shared from
        two = p.evaluate(TWO_CHAPTERS)
        for unit, name in two["units"]:
            link = f"s/{two['id']}?in=tanya/{unit}"
            go(p, link + "&t=70", 500)
            until(p, "OtzarPlayer.current() && full.open")
            now = p.evaluate("[OtzarPlayer.current().title, OtzarPlayer.current().unit, Math.round(OtzarPlayer.time()), document.title]")
            seen = urllib.request.urlopen(BASE + link).read().decode()
            seen = [re.search(x, seen).group(1) for x in ('og:title" content="([^"]*)', 'rel="canonical" href="[^"]*?/(tanya[^"]*)"', 'og:url" content="[^"]*?/(s/[^"]*)"')]
            check(f"a lesson shared from {name} opens there, also its preview", now[:3] == [name, unit, 70] and name.split(" · ")[0] in now[3] and seen[:2] == ["תניא, " + name, "tanya/" + unit] and seen[2] in (link, link.split("?")[0]), (now, seen))
        p.evaluate("(() => { Object.defineProperty(navigator, 'share', { value: d => { window.shared = d; return Promise.resolve(); } }); })()")
        p.evaluate("OtzarPlayer.seek(0)")
        p.click("#full [data-act=share-now]")
        check("and is shared on from there", p.evaluate("shared.url").endswith(link) and p.evaluate("shared.text") == "תניא, " + name, p.evaluate("shared"))
        go(p, f"s/{two['id']}?in=tanya/none", 500)
        check("a chapter that is gone does not break the link", p.evaluate(STATE)["id"] == two["id"], p.url)
        check("no errors", not log["errors"], log["errors"][:3])
    with site("phone") as (p, log):
        go(p, "", 900)
        fonts = [u.split("/")[-1] for u in log["requests"] if "woff2" in u]
        check("a Hebrew page does not download the Latin letters", len(fonts) >= 3 and not [f for f in fonts if "latin" in f], fonts)
    html = urllib.request.urlopen(BASE + "s/ha_3205").read().decode()
    check("a shared link shows the lesson's name", 'og:title" content="מהותו של עם ישראל: יהודי' in html and 'og:description" content="סוגיות בחסידות' in html and "שיעור באידיש של ר׳ יואל כהן" in html and "<main" in html and "יהודי" in html.split("<main")[1], re.findall(r'og:title" content="[^"]*', html))
    check("its preview has the book, a picture and an address of its own", "/assets/covers/topics.png" in html and 'og:url" content="https://otzar-reb-yoel.vercel.app/s/ha_3205"' in html and '"AudioObject"' in html and '"BreadcrumbList"' in html)
    html = urllib.request.urlopen(BASE).read().decode()
    check("home arrives with its content", html.count('class="home"') == 1 and "<h1" in html and 'href="/tanya"' in html and 'href="/library"' in html)
    html = urllib.request.urlopen(BASE + "library").read().decode()
    check("other pages arrive without the home page", 'class="home"' not in html and html.count("<h1") == 1)
    html = urllib.request.urlopen(BASE + "tanya").read().decode()
    check("search engines get the chapter list", html.count('href="/tanya/') > 50 and 'canonical" href="https://otzar-reb-yoel.vercel.app/tanya"' in html)
    b = read("data/books/shaar-hayichud.js")
    unit = next((u for u in b["u"] if u[4] and any(not any(p[1] for p in b["l"][l][1]) for l in b["s"][u[4][0]][2])), b["u"][0])[0]
    html = urllib.request.urlopen(BASE + "shaar-hayichud/" + unit).read().decode()
    check("a lesson of unknown length does not last zero seconds for search engines", '"AudioObject"' in html and '"PT0S"' not in html)
    for path, code in [("nothing-here", 404), ("data/none.js", 404), ("tanya/zzzz", 404), ("tanya/series/zzzz", 404), ("tanya/series", 200), ("bemishnas", 410), ("bemishnas/2cy1juv", 410), ("s/r2_cab18cd2", 410), ("s/gd_0B6M-QDrxB03baEVUaF93TDd5U2s", 410), ("constructor", 404), ("__proto__", 404), ("library/more", 404)]:
        try:
            got = urllib.request.urlopen(BASE + path).status
        except urllib.error.HTTPError as e:
            got = e.code
        check(f"/{path} answers {code}", got == code, got)
    unit = read("data/books/tanya.js")["u"][0][0]
    got = [urllib.request.urlopen(BASE + x).url for x in (f"tanya/{unit}/junk/more", "tanya//junk", "s/ha_3205/junk?t=5")]
    check("an address with something extra goes to the clean one", got == [BASE + f"tanya/{unit}", BASE + "tanya", BASE + "s/ha_3205?t=5"], got)

    def post(body, origin):
        r = urllib.request.Request(BASE + "api/feedback", json.dumps(body).encode(), {"Content-Type": "application/json", **({"Origin": origin} if origin else {})})
        try:
            return urllib.request.urlopen(r).status
        except urllib.error.HTTPError as e:
            return e.code
    me = BASE.rstrip("/")
    check("the form refuses other sites, empty messages and robots", [post({"kind": "feedback", "text": "שלום"}, "https://example.com"), post({"kind": "feedback", "text": " "}, me), post({"kind": "feedback", "text": "x" * 9, "website": "x"}, me)] == [403, 400, 200])
    def node(script):
        r = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        return json.loads(r.stdout) if r.returncode == 0 else r.stderr[-400:]
    got = node("""let forwarded = 0; global.fetch = async () => { forwarded++; return { ok: true }; };
        const form = require('./api/feedback.js'), post = async (text, seconds, ip) => { const res = { setHeader() {}, end() {} };
          await form({ method: 'POST', headers: { host: 'x', origin: 'https://x', 'x-forwarded-for': ip }, body: { kind: 'feedback', text, seconds } }, res); return res.statusCode; };
        (async () => { const out = [await post('quick message', 1, '1'), await post('no time at all', undefined, '1'), await post('the same text', 9, '1'), await post('the same text', 9, '2')];
          for (let i = 0; i < 200; i++) await post('message ' + i, 9, '3'); out.push(await post('one more', 9, '3'), await post('from another phone', 9, '4'), forwarded); console.log(JSON.stringify(out)); })();""")
    check("the form cannot be flooded, and one flood does not stop others", got == [429, 429, 200, 200, 429, 200, 7], got)
    got = node("""console.warn = () => {}; const form = require('./api/feedback.js'), out = []; let n = 0;
        const post = async reply => { global.fetch = async () => reply; const res = { setHeader() {}, end() {} };
          await form({ method: 'POST', headers: { host: 'x', origin: 'https://x', 'x-forwarded-for': 'a' + ++n }, body: { kind: 'feedback', text: 'message ' + n, seconds: 9 } }, res); out.push(res.statusCode); };
        (async () => { await post({ ok: true, status: 200, url: 'https://docs.google.com/forms/d/e/x/formResponse' }); await post({ ok: true, status: 200, url: 'https://accounts.google.com/signin' });
          await post({ ok: true, status: 200, url: 'https://docs.google.com/forms/d/e/x/viewform' }); await post({ ok: false, status: 401, url: 'https://docs.google.com/forms/d/e/x/formResponse' }); console.log(JSON.stringify(out)); })();""")
    check("a message counts as sent only when Google took it, not when it asks to sign in", got == [200, 502, 502, 502], got)
    got = node("""const { readFileSync } = require('fs'), page = require('./api/page.js'), titles = {}, about = {}; let bad = 0;
        const rows = [...readFileSync('sitemap.xml', 'utf8').matchAll(/<loc>https:\\/\\/[^/]+\\/([^<]*)<\\/loc><lastmod>\\d{4}-\\d\\d-\\d\\d</g)].map(m => m[1]);
        for (const path of rows.filter(Boolean)) { const res = { setHeader() {}, end(b) { this.body = b; } }; page({ url: '/' + path, query: { path } }, res); bad += res.statusCode !== 200;
          for (const [list, pattern] of [[titles, /<title>([^<]*)/], [about, /name="description" content="([^"]*)/]]) { const t = pattern.exec(res.body)[1]; list[t] = (list[t] || 0) + 1; } }
        const twice = o => Object.keys(o).filter(k => o[k] > 1); console.log(JSON.stringify([rows.length, bad, rows.includes('library'), twice(titles), twice(about).length]));""")
    check("every page in the sitemap opens and has a name of its own", got[0] > 1000 and got[1:4] == [0, True, []] and got[4] < 10, got)


# title of the page: how people write it. By hand, and not taken from search_words.json
SPELLED = """
בראשית: bereishis, bereshit, breishis, Parshas Bereishis
נח: noach, parshas noach, פרשת נח
לך לך: lech lecha, lech-lecha, parshas lech lecha
וירא: vayeira, vayera, vayeiro
חיי שרה: chayei sarah, chayei sara, chaye sarah, chayei soroh
תולדות: toldos, toldot, toledot
ויצא: vayeitzei, vayetzei, vayetze, vayeitze
וישלח: vayishlach, vayishlakh
וישב: vayeishev, vayeshev
מקץ: mikeitz, miketz, mikketz
ויגש: vayigash
ויחי: vayechi, vayehi
שמות: shemos, shemot, shmos, sh'mos
וארא: vaeira, vaera, va'era
בא: bo, parshas bo, parshat bo
בשלח: beshalach, b'shalach, beshallach
יתרו: yisro, yitro
משפטים: mishpatim
תרומה: terumah, trumah, teruma
תצוה: tetzaveh, tetzave, תצווה
כי תשא: ki sisa, ki tisa, ki tissa, תשא
ויקהל: vayakhel, vayak'hel
פקודי: pekudei, pikudei
ויקרא: vayikra
צו: tzav
שמיני: shemini, shmini
תזריע: tazria
מצורע: metzora
אחרי מות: acharei mos, acharei mot, achrei mot, acharei, אחרי
קדושים: kedoshim
אמור: emor
בהר: behar
בחוקותי: bechukosai, bechukotai, b'chukosai, בחקתי
במדבר: bamidbar, bemidbar
נשא: naso, nasso
בהעלותך: behaaloscha, beha'alotcha, behaalotecha, behaalosecha
שלח: shlach, shelach, sh'lach, shlach lecha, שלח לך
קרח: korach
חוקת: chukas, chukat, חקת
בלק: balak
פנחס: pinchas, פינחס
מטות: matos, matot, mattot
מסעי: masei, massei
דברים: devarim, dvarim
ואתחנן: vaeschanan, vaetchanan, va'etchanan
עקב: eikev, ekev
ראה: re'eh, reeh
שופטים: shoftim
כי תצא: ki seitzei, ki teitzei, ki tetze, ki setzei, תצא
כי תבוא: ki savo, ki tavo, תבא
נצבים: nitzavim, ניצבים
וילך: vayelech, vayeilech
האזינו: haazinu, ha'azinu
וזאת הברכה: vezos habracha, v'zos habracha, vezot haberachah, זאת הברכה
ראש השנה: rosh hashanah, rosh hashana, rosh hashono
עשרת ימי תשובה: aseres yemei teshuvah, ten days of repentance, שבת שובה, shabbos shuva
יום כיפור: yom kippur, yom kipur, יום הכיפורים, 10 tishrei
י״ג תשרי: yud gimmel tishrei, 13 tishrei, 13 תשרי
סוכות ושמיני עצרת: sukkos, sukkot, succos, simchas torah, simchat torah, shemini atzeres, shmini atzeret, hoshana rabbah, סוכות, חג הסוכות, שמחת תורה, שמיני עצרת, הושענא רבה
אחרי החגים: acharei hachagim
חודש חשון: chodesh cheshvan, חודש חשוון
ט׳-י׳ כסלו: 9 kislev, 10 kislev, yud kislev, ט׳ כסלו, י׳ כסלו, 10 כסלו
י״ט כסלו: 19 kislev, yud tes kislev, yud-tet kislev, yud tes kislev, 19 כסלו, 19 בכסלו, kislev 19, 19th of kislev
חנוכה: chanukah, hanukkah, chanuka
כ״ד טבת: chof dalet teves, 24 teves, 24 tevet, 24 טבת
יו״ד שבט: yud shvat, yud shevat, 10 shvat, י׳ שבט, י שבט, 10 שבט
ט״ו בשבט: tu bishvat, tu b'shvat, 15 shvat, טו שבט, 15 בשבט
חודש שבט: chodesh shvat
ז׳ אדר: zayin adar, 7 adar, 7 אדר, ז באדר
פרשת זכור: parshas zachor, shabbos zachor, שבת זכור
פורים: purim
פרשת החודש: parshas hachodesh, shabbos hachodesh, שבת החודש
שבת הגדול: shabbos hagadol, shabbat hagadol
י״א ניסן: yud alef nissan, yud aleph nisan, 11 nissan, 11 ניסן
פסח: pesach, passover, חג הפסח
ספירת העומר: sefiras haomer, sefirat ha'omer
שבת מברכים ניסן: shabbos mevorchim nissan, shabbat mevarchim nisan
ראש חודש אייר: rosh chodesh iyar, ר״ח אייר
פסח שני: pesach sheni, 14 iyar
ל״ג בעומר: lag baomer, lag b'omer, 33 בעומר, לג לעומר
שבועות: shavuos, shavuot, shvuos, 6 sivan, ו׳ סיון
חודש סיון: chodesh sivan, חודש סיוון
ג׳ תמוז: gimmel tammuz, gimel tamuz, 3 tammuz, 3 תמוז, גימל תמוז
י״ב-י״ג תמוז: yud beis tammuz, yud beis yud gimmel tammuz, 12-13 tammuz, 12 tammuz, י״ב תמוז, 12 תמוז
י״ז תמוז: 17 tammuz, shiva asar b'tammuz, yud zayin tammuz, שבעה עשר בתמוז, 17 בתמוז
חודש תמוז: chodesh tammuz
בין המצרים ותשעה באב: tisha b'av, tisha bav, 9 av, the three weeks, three weeks, bein hametzarim, תשעה באב, ט׳ באב, בין המצרים, שלושת השבועות
ו׳ אב (יארצייט ר׳ יואל): vov av, 6 av, ו׳ אב, יארצייט ר׳ יואל, yahrzeit reb yoel
שבת נחמו: shabbos nachamu, shabbat nachamu
ט״ו באב: tu b'av, 15 av, 15 אב, טו אב
כ׳ אב: chof av, 20 av, chof menachem av, 20 אב, כף אב
ח״י אלול: chai elul, 18 elul, 18 אלול, חי אלול
חודש אלול: chodesh elul, the month of elul
"""


# What people ask on an ordinary day, and what must stand first (in the title of the first result)
ORDINARY = """
לקוטי אמרים: תניא | שער היחוד והאמונה: שער היחוד | אגרת הקודש: אגרת הקודש | דרך מצותיך: דרך מצותיך | דרך מצוותיך: דרך מצותיך | פרק לב: פרק ל״ב | ענינה של תורת החסידות: ענינה | רשימות: רשימות
אמונה: אמונה | אמנה: אמנה | אהבת ישראל: אהבת ישראל | אהבת ה׳: אהבת ה׳ | תשובה: תשובה | תפילה: תפלה | תפלה: תפלה | שמחה: שמחה | גאולה: גאולה | משיח: משיח | תחיית המתים: תחיית המתים | ביטחון: ביטחון
נשמה: נשמות | ביטול: ביטול | בטול: ביטול | תפילין: תפילין | תפלין: תפילין | מסירת נפש: מסירת נפש | מסירות נפש: מסירת נפש | אור אין סוף: אור אין סוף | קבלת עול: קבלת עול | אורות: אורות | כלים: כלים
שורש מצות התפילה: שרש מצות התפלה | שרש מצות התפלה: שרש מצות התפלה | מצות מילה: מילה | מצות ציצית: ציצית | מידות: מידות | מדות: מידות | בריאת העולם: בריאת העולם | בית המקדש: בית המקדש | תורה ומצוות: תורה ומצוות
שבת: שבת | ראש השנה: ראש השנה | יום כיפור: יום כיפור | חנוכה: חנוכה | פורים: פורים | פסח: פסח | מתן תורה: מתן תורה | ל״ג בעומר: ל״ג בעומר | ספירת העומר: ספירת העומר | העומר: ספירת העומר | י״א ניסן: י״א ניסן | חי אלול: ח״י אלול
ואתה תצוה: ואתה תצוה | ועתה ישראל: ועתה ישראל | אני לדודי: אני לדודי | מים רבים: מים רבים | פדה בשלום: פדה בשלום | אתה הראת: אתה הראת | לכה דודי: לכה דודי | היושבת בגנים: היושבת בגנים | וידעת היום: וידעת היום | שובה ישראל: שובה ישראל
ניגון: ניגונים | ניגון שמחה: שמחה | סיפורים: סיפור | בעל שם טוב: בעל שם טוב | רמב״ם: רמב״ם | הדרן: הדרנים | מכתבי הרבי: מכתבי הרבי | תשמ״ג: תשמ״ג | חזרות תשמ״ז: תשמ״ז | סה״מ: מלוקט | לקו״ש: לקוטי שיחות | שמ״ע: שמיני עצרת
ahavas yisroel: אהבת ישראל | geulah: גאולה | bitachon: ביטחון | farbrengen: התוועדויות | niggunim: ניגונים | sichos: לקוטי שיחות
"""
# Abbreviations as they stand in the names on the site and in ordinary questions, and the same in full words: both must find the same
ABBREVIATED = """
ר״ח כסלו = ראש חודש כסלו = רח כסלו = rosh chodesh kislev | בר״ח שבט = ראש חודש שבט | ר״ח מנ״א = ראש חודש מנחם אב = ר״ח אב | ש״פ נח = שבת פרשת נח = שפ נח | וש״פ ויגש = שבת פרשת ויגש | פ׳ ויגש = פר׳ ויגש = פ ויגש = פרשת ויגש = לפ׳ ויגש | פ׳ זכור = פרשת זכור | ש״פ מטו״מ = שבת פרשת מטות מסעי
ד״ה באתי לגני = ד"ה באתי לגני = דה באתי לגני = באתי לגני = דיבור המתחיל באתי לגני | ב״ל תשי״א = באתי לגני תשי״א | מוצש״ק משפטים = מוצ״ש משפטים = מוצאי שבת משפטים = מוצאי שבת קודש משפטים = motzei shabbos mishpatim | אחש״פ = אחרון של פסח = acharon shel pesach | שש״פ = שביעי של פסח
חוה״מ סוכות = חוהמ״ס = חול המועד סוכות = חול המועד חג הסוכות | שבת חוה״מ = שבת חול המועד | יו״ד שבט = י׳ שבט = יוד שבט = yud shvat | כ״ף מנחם אב = כ׳ מנ״א = כ׳ אב | ח״י אלול = י״ח אלול = חי אלול | וא״ו תשרי = ו׳ תשרי | שבת מבה״ח אדר = שבת מברכים אדר = שבת מברכים החודש אדר
שמע״צ = שמ״ע = שמיני עצרת | שמחת״ת = ש״ת = שמחת תורה | עשי״ת = עשרת ימי תשובה | יוה״כ = יו״כ = יום הכיפורים = יום כיפור | ר״ה = ראש השנה | ערב ר״ה = ער״ה = ערב ראש השנה | חה״ש = חג השבועות = שבועות | חה״ס = חג הסוכות = סוכות | חה״פ = חג הפסח = פסח | יו״ט = יום טוב | עש״ק = ערב שבת קודש | הו״ר = הושענא רבה
תניא פ׳ ל״ב = תניא פל״ב = תניא פרק ל״ב = תניא פ 32 | אגה״ק סי׳ כ = אגרת הקודש סימן כ | לקו״ש ח״ו = לקוטי שיחות חלק ו | לקו״ת = לקוטי תורה | תו״א = תורה אור | סה״מ = ספר המאמרים | ניגוני הבעש״ט = ניגוני הבעל שם טוב = ניגוני בעל שם טוב | הקב״ה = הקדוש ברוך הוא | הדרן על מס׳ ברכות = הדרן על מסכת ברכות
אדה״ז = אדמוה״ז = אדמו״ר הזקן | רשב״י = שמעון בר יוחאי | אוא״ס = אור אין סוף | ביהמ״ק = בית המקדש | תחה״מ = תחיית המתים | תו״מ = תורה ומצוות | מס״נ = מסירת נפש | קונ׳ ח״י אלול = קונטרס ח״י אלול | גדול יהי׳ כבוד = גדול יהיה כבוד | הללוי׳ = הללויה
מהי חסידות = מהו חסידות = מה היא חסידות = מה זה חסידות | מהו משיח = מה זה משיח = משיח
הפרשה של השבוע = פרשת השבוע = פרשת השבוע הזה = שיעור על הפרשה = הפרשה = מה הפרשה השבוע = השבוע = parsha of the week = this week's parsha = weekly parsha
"""
# Abbreviations that are names in themselves: nobody writes them in full
KNOWN = "אדמור כק חבד רמבם הרמבם ברמבם רשבי ורשבי דרשבי הרשב הרייצ מוהרייצ מהורייצ מהרש המהרש הבעשט השס חתת רשי וגו גו וכו כו מר ר הר ה הוי הקבה"
# A Rebbe by any of his names: his books first, in the order of the library
REBBES = """
אדמו״ר הזקן: אדמו״ר הזקן, אדמוה״ז, בעל התניא, הרבי הזקן, רבינו הזקן, רבי שניאור זלמן מליאדי, alter rebbe, the Alter Rebbe's books, baal hatanya, שיעורים על ספרי אדמו״ר הזקן, מאמרי אדמו״ר הזקן
אדמו״ר הצמח צדק: הצמח צדק, צמח צדק, צ״צ, אדמו״ר הצמח צדק, ספרי הצמח צדק, tzemach tzedek, Tzemach Tzedeck
אדמו״ר הרש״ב: הרבי הרש״ב, אדמו״ר הרש״ב, הרש״ב, אדמו״ר מוהרש״ב, rebbe rashab, the Rebbe Rashab
אדמו״ר הריי״צ: הרבי הקודם, הרבי הריי״צ, הריי״צ, כ״ק אדמו״ר מוהריי״צ, frierdiker rebbe, friediker rebbe, previous rebbe, rebbe rayatz
הרבי: הרבי, כ״ק אדמו״ר, הרבי מליובאוויטש, the rebbe, Lubavitcher Rebbe
"""


def search():
    """Finding things: what a visitor types leads to the right book, volume, parsha or lesson first; old folder links open the folder"""
    first = [  # what is typed, the title of the first result, words that must stand in the line under it
        ("תניא פרק א", "פרק א", "תניא"), ("תניא לב", "פרק ל״ב", "תניא"), ("תניא פל״ב", "פרק ל״ב", "תניא"), ("tanya 32", "פרק ל״ב", "תניא"), ("tanya chapter 5", "פרק ה", "תניא"), ("אגה״ק סימן כ", "סימן כ", "אגרת הקודש"), ("אגה״ת ד", "פרק ד", "אגרת התשובה"),
        ("torah or", "תורה אור", ""), ("likutei torah", "לקוטי תורה", ""), ("likkutei sichot", "לקוטי שיחות", ""), ("shaar hayichud", "שער היחוד והאמונה", ""), ("igeres hateshuva", "אגרת התשובה", ""), ("hemshech samech vov", "המשך תרס״ו", ""), ("ayin beis", "המשך תער״ב", ""), ("tanya", "תניא", ""), ("תניא חלק ב", "שער היחוד והאמונה", ""),
        ("לקו״ש חלק ו", "לקוטי שיחות, חלק ו", ""), ("לקו\"ש ח\"ו", "לקוטי שיחות, חלק ו", ""), ("לקו״ש חט״ו", "לקוטי שיחות, חלק ט״ו", ""), ("likutei sichos 6", "לקוטי שיחות, חלק ו", ""), ("melukat 3", "מלוקט ג׳", "מלוקט"), ("מלוקט ג", "מלוקט ג׳", "מלוקט"), ("חזרות תשמ״ג", "תשמ״ג", "חזרות"), ("המשך תרנ״ט", "המשך תרנ״ט", "הרש״ב"),
        ("פרשת בראשית", "בראשית", "פרשת השבוע"), ("פרשת שמות", "שמות", "פרשת השבוע"), ("פרשת נח", "נח", "פרשת השבוע"), ("parshas noach", "נח", "פרשת השבוע"), ("חקת", "חוקת", "פרשת השבוע"), ("בחקתי", "בחוקותי", "פרשת השבוע"), ("בחוקתי", "בחוקותי", "פרשת השבוע"), ("ניצבים", "נצבים", "פרשת השבוע"), ("ר״ח כסלו", "ר״ח כסלו", "התוועדויות"), ("ר״ח כסלו תש״נ", "ר״ח כסלו תש״נ", "התוועדויות"), ("ר״ח שבט", "ר״ח שבט", "התוועדויות"), ("ש״פ נח", "נח", "פרשת השבוע"), ("פ׳ ויגש", "ויגש", "פרשת השבוע"), ("ד״ה באתי לגני תשיא", "באתי לגני (תשי״א)", "מלוקט"), ("מהי חסידות", "ענינה של תורת החסידות", ""), ("פרשת השבוע", "פרשת השבוע", ""),
        ("אחדות השם", "אחדות ה׳", "דרך מצותיך"), ("אחדות ה׳", "אחדות ה׳", "דרך מצותיך"), ("אמונת השם", "אמונת ה׳", "אמונה ואחדות ה׳"), ("תחית המתים", "תחיית המתים, שכר ועונש", ""), ("באתי לגני", "באתי לגני (תשי״א)", "מלוקט"), ("basi legani", "באתי לגני (תשי״א)", "מלוקט"), ("ניגון ד בבות", "ניגון ד׳ בבות לאדמו״ר הזקן (4 הקלטות)", "ניגונים"),
        ("bati legani", "באתי לגני (תשי״א)", "מלוקט"), ("basi l'gani", "באתי לגני (תשי״א)", "מלוקט"), ("Basi L’Gani", "באתי לגני (תשי״א)", "מלוקט"), ("bati lgani 5712", "באתי לגני (תשי״ב)", "מלוקט"), ("niggun", "ניגונים", ""), ("alter rebbe niggun", "ניגוני אדמו״ר הזקן", "ניגונים"),
        ("הקדמת התניא", "דף השער והקדמה", "תניא"), ("הקדמה לתניא", "דף השער והקדמה", "תניא"), ("תניא הקדמה", "דף השער והקדמה", "תניא"), ("hakdamas hatanya", "דף השער והקדמה", "תניא"), ("introduction to the Tanya", "דף השער והקדמה", "תניא"),
        ("chanukah", "חנוכה", "מועדים"), ("purim", "פורים", "מועדים"), ("אב", "אב", "")]
    first += [("צמצום", "פרק ז", "שער היחוד"), ("השגחה פרטית", "פרק ב", "שער היחוד"), ("מה זה בינוני", "פרק י״ב", "תניא"), ("דירה בתחתונים", "פרק ל״ו", "תניא"), ("עשר ספירות", "פרק ג", "תניא"),
              ("שיחות תשמ״ז", "תשמ״ז", "חזרות"), ("התוועדויות תשמ״ו", "תשמ״ו", "חזרות"), ("שער הייחוד והאמונה", "שער היחוד והאמונה", ""), ("ספר התניא", "תניא", ""), ("חומש בראשית", "ספר בראשית", "")]
    among = [("תפילה", "שרש מצות התפלה"), ("איגרת", "אגרת התשובה"), ("בטחון", "ביטחון בביאת המשיח"), ("geulah", "גאולה"), ("גאולה", "גאולה"), ("emunah", "אמונ"), ("teshuva", "תשובה"), ("yud shvat", "יו״ד שבט"), ("gimmel tammuz", "ג׳ תמוז"), ("י״ט כסלו", "י״ט כסלו"), ("כסלו", "כסלו"), ("hakdama", "דף השער והקדמה"), ("הקדמה", "דף השער והקדמה")]
    with site("phone") as (p, log):
        go(p, "search", 500)

        def ask(q):
            p.evaluate("q => { document.getElementById('q').value = q; document.getElementById('findForm').requestSubmit(); }", q)
            return p.evaluate("[...document.querySelectorAll('#foundList .row-text')].map(x => [x.querySelector('b').textContent, x.querySelector('small').textContent.replaceAll('\u00a0', ' ')])")
        for q, title, under in first:
            got = ask(q)
            check(f"search: {q} -> {title}", bool(got) and got[0][0].startswith(title) and under in got[0][1], got[:3])
        for q, title in among:
            got = ask(q)
            check(f"search: {q} -> {title} (first three)", any(title in t for t, _ in got[:3]), got[:3])
        usual = [tuple(x.strip() for x in one.split(":")) for one in ORDINARY.replace("\n", "|").split("|") if one.strip()]
        lost = [(q, want, got[:1]) for q, want in usual for got in [ask(q)] if not got or want not in got[0][0]]
        check(f"search: {len(usual)} ordinary questions", len(usual) >= 60 and not lost, lost)
        both = lambda q: (ask(q), p.inner_text("#found"))[1]
        new = [(q, p.locator("#found [data-play-id]").count(), p.inner_text("#foundCount")) for q in ("rabbi yoel kahn", "ר׳ יואל כהן", "למתחילים", "beginners", "איפה להתחיל") if ask(q) is not None]
        check("his own name, or 'for beginners', leads to the first lessons", all(n == 6 for _, n, _ in new), new)
        groups = [[q.strip() for q in one.split("=")] for one in ABBREVIATED.strip().replace("\n", "|").split("|")]
        apart = [(group[0], q) for group in groups for want in [both(group[0])] for q in group[1:] if both(q) != want]
        check(f"search: {len(groups)} abbreviations find what the full words find", len(groups) > 50 and not apart, apart)
        tables = p.evaluate("(f => [f.short, f.signed])(OtzarApp.data('find'))")
        signed = lambda w: w + "׳" if w in ("פרש", "סי", "סע", "עמ", "מס", "הל", "קונ", "קונט", "יהי", "תהי", "הי", "והי", "ואהי", "הללוי", "בפומי") else w[:-1] + "״" + w[-1]
        apart = [w for table in tables for w, full in table.items() if both(signed(w)) != both(full)] + [w for w, full in tables[0].items() if both(w) != both(full)]
        check(f"search: all {sum(map(len, tables))} abbreviations of search_words.json", not apart, apart)
        unknown = p.evaluate("""names => { const f = OtzarApp.data('find'), known = [...names, ...Object.keys(f.numbers)], { spell } = OtzarText.speller(f), out = new Set();
          for (const text of [...f.u.flatMap(u => u.slice(3, 6)), ...f.l.flatMap(l => [l[3], l[8] || ''])]) for (const w of text.replace(/עמ׳ [^ ]+/g, "").match(/[א-ת]+(?:״[א-ת](?![א-ת״])|׳)/g) || []) {      // the number of a page is no abbreviation
            const bare = w.replace(/[״׳]/g, ''), rest = bare.replace(/^[ובלמכד]/, '');
            if (spell(w) === w && ![bare, rest].some(x => known.includes(x) || OtzarText.chapterNumber(x) || /^ה?ת[רש]|^ה?(?:תער|עתר|עטר)|^תנש/.test(x))) out.add(w); }
          return [...out]; }""", KNOWN.split())
        check("search: no abbreviation in the names on the site is unknown (add it to short or signed in search_words.json)", not unknown, unknown)
        # this week's parsha, as on the home page
        week = p.evaluate("[...OtzarApp.weekHtml(new Date(), 'parsha').matchAll(/data-play-unit=\"([^\"]+)\"/g)].map(m => m[1])")
        ask("הפרשה של השבוע")
        links = p.evaluate("[...document.querySelectorAll('#foundList a')].map(a => a.getAttribute('href'))")
        check("search: this week's parsha is first, and then the shelf", [x.split("/")[-1] for x in links] == [*week, "parsha"], (week, links))
        # a volume that does not have the rest of the question
        for q, volume, there in [("מלוקט ג באתי לגני תשיא", "מלוקט ג׳", "באתי לגני (תשי״א)"), ("לקו״ש חלק ה וארא", "לקוטי שיחות, חלק ה", "וארא"), ("לקוטי שיחות טו נח", "לקוטי שיחות, חלק ט״ו", "נח"), ("לקו״ש חלק יב נח", "לקוטי שיחות, חלק י״ב", "נח")]:
            got = [t for t, _ in ask(q)]
            check(f"search: {q}: says that it is not in that volume, and shows where it is", volume in p.inner_text("#found") and re.search("לא מצאנו את|אין עדיין", p.inner_text("#found")) and any(t.startswith(there) for t in got[:2]), got[:3])
        got = ask("מלוקט א באתי לגני תשיא")
        check("search: a maamar that is in the volume asked for", got[1][0] == "באתי לגני (תשי״א)" and "לא מצאנו" not in p.inner_text("#found"), got[:3])
        for line in REBBES.strip().splitlines():
            name, asked = [x.strip() for x in line.split(":")]
            books = p.evaluate("name => OTZAR_BOOT.shelves.filter(s => s[5] === OTZAR_BOOT.rebbes.findIndex(r => r[0] === name)).map(s => s[1])", name)
            wrong = [q.strip() for q in asked.split(",") if [t for t, _ in ask(q.strip())[:len(books)]] != books or name not in p.inner_text("#found .hint")]
            check(f"search: {name} by {asked.count(',') + 1} names -> his books", books and not wrong, wrong)
        got = ask("אדמו״ר הזקן")
        check("search: after the books of a Rebbe, what has his name in it", len(got) > 15 and all("הזקן" in t + s for t, s in got[6:9]), got[6:9])
        check("search: his name with other words asks for all the words", ask("הרבי הרש״ב יום הולדת")[0][0].startswith("יום הולדת אדמו״ר הרש״ב"), ask("הרבי הרש״ב יום הולדת")[:2])
        for q in ["רצוא ושוב", "שמע", "רש״י"]:     # other words with nearly the same letters are no answer
            check(f"search: nothing is called {q}, and that is said", not ask(q) and "לא מצאנו" in p.inner_text("#found") and p.locator("#found .chip", has_text="ניגונים").count() == 1, ask(q)[:2])
        got = ask("שמע ישראל")
        check("search: שמע is not the beginning of שמעון", all("ישראל" in t for t, _ in got) and "לא נמצא בשמות השיעורים: שמע" in p.inner_text("#found"), got[:3])
        # every parsha and every day of the year: its page is the first or the second result, however the name is written
        pages = p.evaluate("(f => OTZAR_BOOT.shelves.flatMap((s, i) => (/^(parsha|moadim)$/.test(s[0]) ? f.u.filter(u => u[0] === i).map(u => u[3]) : [])))(OtzarApp.data('find'))")
        far = lambda q, title: title not in [t for t, _ in ask(q)[:2]]
        late = [t for t in pages if far(t, t) or far(re.sub("[״׳]", "", t).replace("-", " "), t)]
        check(f"search: all {len(pages)} parshiyos and days by their Hebrew name", len(pages) >= 93 and not late, late)
        spelled = [tuple(x.strip() for x in line.split(":")) for line in SPELLED.strip().splitlines()]
        late = [q.strip() for title, names in spelled for q in names.split(",") if far(q.strip(), title)]
        check("search: every parsha and day in English and in other Hebrew spellings", not late, late)
        check("search: no parsha or day is without an English spelling", not set(pages) - {t for t, _ in spelled}, set(pages) - {t for t, _ in spelled})
        check("search: two parshiyos together", {t for t, _ in ask("matos masei")[:2]} == {"מטות", "מסעי"} == {t for t, _ in ask("מטות ומסעי")[:2]})
        check("search: a lesson is found by the words the home page uses for it", any(t == "עומק הריקוד" for t, _ in ask("simchas torah")))
        check("search: 19 כסלו is a day and not chapter 19", not any(t.startswith("פרק") for t, _ in ask("19 כסלו")), ask("19 כסלו")[:4])
        for q in ["המאמר הראשון של הרבי", "first maamar"]:
            check(f"search: {q} -> Basi Legani 5711", (ask(q) or [[""]])[0][0] == "באתי לגני (תשי״א)")
        for q, slug in [("ניגונים", "nigunim"), ("התוועדות", "farbrengens"), ("תניא", "tanya")]:
            own = p.evaluate("async slug => { await OtzarApp.load('books/' + slug); const s = OtzarViews.shelfOf(OTZAR_BOOT, slug); return OtzarViews.shelfPage(OTZAR_BOOT, slug, OtzarApp.data('books/' + slug), {}); }", slug)
            size = ask(q)[0][1].split(" · ")[-1]
            check(f"search: {q} is counted as on its own page", size in own, size)
        # the language, in words or with the buttons
        chosen = lambda: p.get_attribute("#findLang [aria-pressed=true]", "data-value")
        for q in ["שיעורים בעברית", "עברית", "hebrew shiurim", "סדרות בעברית"]:
            ask(q)
            rows = p.locator("#found .row")
            check(f"search: {q} leads to the lessons in Hebrew", chosen() == "he" and rows.count() > 8 and p.locator("#found a[href*='/series/']").count() > 2 and p.locator("#found a[href*='lang=he']").count() > 4, p.inner_text("#found")[:150])
        got = ask("תניא בעברית")
        check("search: תניא בעברית lists what Tanya has in Hebrew", chosen() == "he" and got[0][0] == "תניא" and "בעברית" in got[0][1] and sum(t.startswith("פרק") for t, _ in got) > 15, got[:4])
        p.click("#findLang [data-value='']")
        check("search: another language button takes the word out of the question", p.input_value("#q") == "תניא" and chosen() == "", p.input_value("#q"))
        ask("פרשת שמות בעברית")
        check("search: nothing in Hebrew is said, with a way on", "בעברית" in p.inner_text("#found .empty b") and p.locator("#found a[href*='lang=he']").count() == 1 and p.locator("#found [data-act=find-lang]").count() == 1, p.inner_text("#found")[:150])
        p.click("#found [data-act=find-lang]")
        check("search: and one tap finds it in every language", p.text_content("#foundList b") == "שמות", p.inner_text("#found")[:90])
        ask("")
        check("search: the hint in the box has the readable grey", p.evaluate("getComputedStyle(document.getElementById('q'), '::placeholder').color === getComputedStyle(document.querySelector('#found .hint')).color"))
        p.click("#findLang [data-value='he']")
        check("search: the Hebrew button with an empty box shows what there is", p.locator("#found .row").count() > 8 and "lang=he" in p.url, p.url)
        p.click("#found a[href*='lang=he'] >> nth=0")
        p.wait_for_timeout(300)
        check("search: a book there opens its Hebrew lessons", chosen() == "he" and p.locator("#foundList .row").count() > 8, p.url)
        p.evaluate("[...document.querySelectorAll('#foundList [data-play-set]')][0].click()")
        until(p, "OtzarPlayer.current()")
        spoken = p.evaluate("(c => OtzarApp.data('books/' + c.slug).s[c.set][1])(OtzarPlayer.current())")
        check("search: with Hebrew chosen, play starts a Hebrew recording", "he" in spoken, spoken)
        p.evaluate("OtzarPlayer.current() && OtzarPlayer.toggle()")
        go(p, "search", 400)
        for chip in p.evaluate("(document.getElementById('q').value = '', findForm.requestSubmit(), [...document.querySelectorAll('#found .chip')].map(x => x.textContent))"):
            got = ask(chip)
            plain = lambda s: re.sub(r"[״׳]", "", s).replace("השם", "ה").replace("לקוש", "לקוטי שיחות,").replace("תניא פרק", "פרק")
            check(f"the suggestion {chip} opens with its own name", bool(got) and plain(chip) in plain(got[0][0]), got[:2])
        count = lambda q: int(re.sub(r"\D", "", (ask(q), p.inner_text("#foundCount"))[1]) or 0)
        one, many = count("יט כסלו התוועדות"), count("יט כסלו התוועדויות")
        check("singular and plural find the same", one == many > 30, (one, many))
        ask("לקו״ש חלק יב")
        check("a volume without recordings is said plainly", "אין עדיין הקלטות על לקוטי שיחות, חלק י״ב" in p.inner_text("#found") and "חלק י״ב" in p.text_content("#foundCount"), p.inner_text("#found")[:90])
        check("no near results that are only noise", len(ask("קונטרס ומעין")) <= 5 and len(ask("עץ החיים")) <= 5)
        for q in ["קשקשתא", "abcd+++", "a(b[c*\\", "גימטריא"]:
            got = ask(q)
            check(f"nothing found is announced and helps: {q}", not got and p.text_content("#foundCount") == "לא נמצאו תוצאות" and p.locator("#found .empty .chip").count() >= 3, got[:2])
        rows = [tuple(x) for x in ask("ניגון שמחה")]
        check("no two rows look the same", len(rows) == len(set(rows)), [r for r in rows if rows.count(r) > 1][:2])
        row = next(r for r in ask("תניא לב") if r[0] == "פרק ל״ב")
        p.click("#foundList a")
        p.wait_for_timeout(500)
        n = re.search(r"\d+ הקלטות", row[1]).group()
        check("search counts recordings as the page does", n in p.inner_text("main"), (row, p.inner_text("main")[:200]))
        go(p, "search?q=" + urllib.request.quote("לקו״ש חלק ו"), 500)
        p.click("#foundList a >> nth=0")
        p.wait_for_timeout(700)
        check("a volume in the results opens at that volume", "open=5" in p.url and p.evaluate("(d => d && d.querySelector('h2').textContent === 'חלק ו' && Math.abs(d.getBoundingClientRect().top) < 200)(document.querySelector('details.vol[open]'))"), p.url)
        go(p, "search?q=abcd%2B%2B%2B", 400)
        check("signs in a question are no fault", p.locator("#found .empty").count() == 1)
        q = urllib.request.quote
        for old, want, volume in [('cat=פרשיות השבוע&b=ספר בראשית', "/parsha?open=0", "ספר בראשית"), ('cat=פרשיות השבוע&b=ספר בראשית&v=בראשית', "/parsha/", ""), ('cat=ספרים&r=כ"ק אדמו"ר&b=ליקוטי שיחות&v=חלק ו', "/likutei-sichos?open=5", "חלק ו"),
                                  ('cat=ספרים&r=כ"ק אדמו"ר&b=ספר המאמרים מלוקט&v=מלוקט (מהדורת קה"ת) — חלק א\'', "/melukat?open=0", "מלוקט א׳"), ('cat=חזרות על התוועדויות הרבי&v=תשמ"ג', "/chazaros?open=3", "תשמ״ג"), ('cat=התוועדויות חסידים וזיכרונות&v=כסלו', "/farbrengens?open=2", "כסלו"),
                                  ('cat=חזרות על התוועדויות הרבי&v=תשמ"ג&sec=האזינו', "/chazaros/", ""), ('cat=ספרים&r=כ"ק אדמו"ר הזקן&b=תניא — לקוטי אמרים&sec=פרק א', "/tanya/", "")]:
            go(p, "?" + "&".join(k.split("=")[0] + "=" + q(k.split("=", 1)[1]) for k in old.split("&")), 700)
            open_now = p.evaluate("document.querySelector('details.vol[open] h2')?.textContent || ''")
            check(f"old folder link {old[4:60]}", want in p.url and open_now == volume, (p.url, open_now))
        check("old link to a parsha opens that parsha", "בראשית" == (go(p, "?cat=" + q("פרשיות השבוע") + "&v=" + q("בראשית"), 600), p.inner_text("h1"))[1], p.inner_text("h1"))
        go(p, "search", 400)
        bad = []
        for text in ["השגחה פרטית", "מצות מילה", "ניגון שמחה", "לקו״ש חלק יב"]:
            ask(text)
            bad += [f"{text}: {x}" for x in p.evaluate(AUDIT)]
        check("empty, folded and unlikely results are readable and easy to tap", not bad, bad[:5])
        check("no errors", not log["errors"], log["errors"][:3])
        p.route("**/data/find.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body="OTZAR.find({})"))
        go(p, "search?q=tanya", 500)
        check("a fault of the site is not called a missing connection", "אינטרנט" not in p.inner_text("main") and p.locator("[data-act=again]").count() == 1, p.inner_text("main")[:90])
        p.unroute("**/data/find.js*")
        p.route("**/data/find.js*", lambda r: r.abort())
        go(p, "search?q=tanya", 500)
        check("a missing connection is", "אינטרנט" in p.inner_text("main"), p.inner_text("main")[:90])
    check("the search index stays light", os.path.getsize(os.path.join(ROOT, "data", "find.js")) < 450 * 1024, os.path.getsize(os.path.join(ROOT, "data", "find.js")))


# As on an iPhone: an element may make sound only after play() was called on it during a tap
TAP_ONLY = """(() => { let tap = false; const free = new WeakSet(), play = HTMLMediaElement.prototype.play;
  for (const name of ['click', 'keydown']) addEventListener(name, () => { tap = true; setTimeout(() => { tap = false; }); }, true);
  HTMLMediaElement.prototype.play = function () { if (tap) free.add(this); return free.has(this) ? play.call(this) : Promise.reject(new DOMException('tap first', 'NotAllowedError')); }; })()"""
# Answers like YouTube's own frame
TUBE = """<script>let state = -1, t = Number(new URL(location).searchParams.get('start')) || 0, page = null;
  const tell = () => page && page.postMessage(JSON.stringify({ event: 'infoDelivery', info: { playerState: state, currentTime: t, duration: 600 } }), '*');
  const set = s => { state = s; tell(); };
  setInterval(() => { if (state === 1) { t += .25; tell(); } }, 250);
  if (new URL(location).searchParams.get('autoplay') === '1') state = 1;
  addEventListener('message', e => { const m = JSON.parse(e.data); page = e.source; if (m.event === 'listening') tell(); if (m.func === 'pauseVideo') set(2); if (m.func === 'playVideo') set(1); if (m.func === 'seekTo') { t = m.args[0]; tell(); } });</script>"""
ON_TOP = "(() => { const b = document.getElementById('toast'), r = b.getBoundingClientRect(); return b.matches('.on') && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })()"
STORED = "Object.keys(JSON.parse(localStorage.reb_yoel_progress_v1 || '{}'))"


def player():
    """Listening: two tape sides are one lesson, the place is kept, Back never changes the sound, faults are explained"""
    with site("phone") as (p, log):
        go(p, "tanya/1opulek")
        p.click(".play-big")
        playing(p)
        x = lambda act: p.locator(f"#player [data-act={act}]").bounding_box()["x"]
        check("next stands on the right of play, as in the full player", x("next") > x("toggle"), (x("toggle"), x("next")))
        p.evaluate("OtzarPlayer.stop()")
        go(p, "derech-mitzvosecha")
        unit, at_set, at = p.evaluate("(() => { const b = OtzarApp.data('books/derech-mitzvosecha'); for (const u of b.u) for (const s of u[4]) { const at = b.s[s][2].findIndex(l => b.l[l][1].length > 1); if (at >= 0) return [u[0], s, at]; } })()")
        go(p, f"derech-mitzvosecha/{unit}")
        p.evaluate("s => { for (let d = document.querySelector(`li [data-play-set='${s}']`).closest('details'); d; d = d.parentElement.closest('details')) d.open = true; }", at_set)
        p.locator(f"li [data-play-set='{at_set}'][data-at='{at}']").first.click()
        check("one tap plays", playing(p) and p.evaluate(STATE)["parts"] == 2, p.evaluate(STATE))
        p.evaluate("OtzarPlayer.seek(OtzarPlayer.current().parts[0][1] - 1.5)")
        check("the second side follows by itself", until(p, "OtzarPlayer.state.part === 1 && OtzarPlayer.state.status === 'playing'"), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.seek(200)")
        until(p, "OtzarPlayer.state.part === 0 && OtzarPlayer.state.status === 'playing'")
        p.click("#player [data-act=toggle]")
        p.wait_for_timeout(300)
        a = p.evaluate(STATE)
        check("pause", a["s"] == "paused" and 199 <= a["t"] <= 203, a)
        go(p, "", 700)
        p.click(".resume")
        playing(p)
        p.wait_for_timeout(400)
        b = p.evaluate(STATE)
        check("continue from the home page at the same place", b["id"] == a["id"] and b["t"] >= 199, b)
        p.click("[data-tab=library]")
        p.wait_for_timeout(300)
        p.click("main a[data-go='melukat']")
        p.wait_for_timeout(400)
        p.go_back()
        p.wait_for_timeout(400)
        c = p.evaluate(STATE)
        check("Back changes the page and not the sound", c["id"] == a["id"] and c["s"] == "playing" and p.url.endswith("/library"), (c, p.url))
        p.click(".mini-open")
        p.click("#fullSpeed")
        p.click("[data-act=speed][data-value='1.5']")
        p.wait_for_timeout(300)
        check("speed", p.evaluate("audio.playbackRate") == 1.5)
        p.click("#fullSleep")
        p.click("[data-act=sleep][data-value='15']")
        p.wait_for_timeout(300)
        check("sleep timer", "15" in p.inner_text("#fullSleep"))
        p.click("#fullSave")
        p.go_back()
        p.wait_for_timeout(300)
        check("Back closes the player screen first", not p.evaluate("full.open") and p.url.endswith("/library"))
        p.click("[data-tab=my]")
        p.wait_for_timeout(400)
        check("saved and heard lessons are listed", p.locator("#page [data-track]").count() == 2)
        steps = p.evaluate("history.length")
        for tab in ("my", "my", "library", "library", "library"):
            p.click(f"[data-tab={tab}]")
            p.wait_for_timeout(200)
        p.go_back()
        p.wait_for_timeout(300)
        check("tapping the open tab again adds no steps to Back", p.evaluate("history.length") == steps + 1 and p.url.endswith("/my"), (steps, p.evaluate("history.length"), p.url))
        check("the player bar says what is playing", p.get_attribute(".mini-open", "aria-label") == "פתיחת הנגן: " + ", ".join(p.locator(f".mini-open [data-now={x}]").inner_text() for x in ("title", "sub")), p.get_attribute(".mini-open", "aria-label"))
        p.click(".mini-open")
        p.click("#fullSpeed")
        p.reload()
        p.wait_for_timeout(700)
        d = p.evaluate(STATE)
        check("after a refresh the lesson waits in the player where it was", d["id"] == a["id"] and d["s"] == "paused" and d["t"] >= 199 and not p.evaluate("full.open || sheet.open"), d)
        p.click("#player [data-act=toggle]")
        playing(p)
        p.click(".mini-open")
        p.click("#full [data-act=close]")
        check("and one press closes the player", until(p, "!full.open", 2))
        p.go_forward()
        p.wait_for_timeout(300)
        p.click(".mini-open")
        p.go_back()
        check("also after the browser's Forward button", until(p, "!full.open", 2) and p.url.endswith("/my"), p.url)
        p.click(".mini-open")
        p.evaluate("(() => { fullSeek.value = 400; fullSeek.dispatchEvent(new Event('input')); fullSeek.dispatchEvent(new Event('touchcancel')); })()")
        moved = until(p, "+fullSeek.value === Math.round(OtzarPlayer.time()) && OtzarPlayer.time() < 300", 3)
        p.evaluate("(() => { fullSeek.value = 300; fullSeek.dispatchEvent(new Event('input')); fullSeek.dispatchEvent(new Event('pointerup')); fullSeek.dispatchEvent(new Event('change')); })()")
        check("the slider follows again after a broken drag, and a whole one counts", moved and until(p, "OtzarPlayer.time() >= 300 && +fullSeek.value >= 300", 3), p.evaluate("[fullSeek.value, OtzarPlayer.time()]"))
        p.evaluate("OtzarPlayer.seek(210)")
        p.go_back()
        p.wait_for_timeout(300)
        check("lock screen shows the lesson", p.evaluate("navigator.mediaSession.metadata.title") == a["title"])
        p.click(".mini-open")
        p.click("#full [data-act=clear-sound]")
        check("clear sound keeps playing", playing(p) and "/api/stream" in p.evaluate("OtzarPlayer.audio.src"), p.evaluate("OtzarPlayer.audio.src"))
        check("no errors", not log["errors"], log["errors"][:3])
        other = p.context.new_page()
        other.goto(BASE + "nigunim")
        other.wait_for_timeout(400)
        other.evaluate("new BroadcastChannel('otzar-player').postMessage('playing')")
        check("the site open twice: only one of them is heard", until(p, "OtzarPlayer.state.status === 'paused'"))
        p.go_back()
        p.reload()
        p.wait_for_timeout(500)
        p.evaluate("page.querySelector('[data-track] .row-main').click()")
        check("a half-heard lesson offers to start from the beginning", until(p, "document.querySelector('#toast.on [data-act=from-start]')"))
        p.click("#toast [data-act=from-start]")
        check("from the beginning", until(p, "OtzarPlayer.time() < 5"), p.evaluate(STATE))
    with site("phone") as (p, log):
        go(p, "tanya")
        wrong = p.evaluate("""(() => { const b = OtzarApp.data('books/tanya'), id = l => b.l[l][1][0][2], bad = [];
            for (const c of b.c.slice(0, 6)) c[3].forEach((s, k) => { const own = b.s[s][2].map(id), q = OtzarApp.queue('tanya', b, OtzarApp.V.readUnit(b, c[4][k]), s, 0);
              const got = q[0].map(t => t.id); if (own.some((x, i) => got[q[1] + i] !== x) || new Set(q[0].map(t => t.id + t.parts.length)).size !== got.length) bad.push([c[1], b.u[c[4][k]][1]]); });
            return bad; })()""")
        check("a chapter of a series plays complete and in order, and no lesson twice", wrong == [], wrong[:3])
        wrong = p.evaluate("""(() => { const b = OtzarApp.data('books/tanya'), bad = [];
            for (const c of b.c) c[3].forEach((s, k) => { const u = OtzarApp.V.readUnit(b, c[4][k]), whole = new Set(c[3].flatMap(x => b.s[x][2])).size, [own, at] = OtzarApp.queue('tanya', b, u, s, 0), [all, i] = OtzarApp.queue('tanya', b, u, s, 0, c[0]);
              const last = own.findLastIndex(t => t.unit === u.id && t.set === s), after = own.slice(last + 1).map(t => t.n);
              if (all.length !== whole || all.some((t, x) => t.n !== x + 1 || !t.line.includes(`שיעור ${x + 1} מתוך ${whole} בסדרה`)) || all[i].lesson !== b.s[s][2][0]) bad.push(['series', c[1], u.title]);
              if (b.c.find(x => x[3].includes(s)) === c && (after.some((n, x) => n !== last + 2 + x) || own.slice(at, last + 1).some(t => t.n || t.name !== t.title))) bad.push(['chapter', c[1], u.title, after.slice(0, 5)]); });
            return bad; })()""")
        check("in a series the lessons are numbered by the series, and no number is missing after the chapter that was opened", wrong == [], wrong[:3])
        go(p, "tanya/series/13oxbuy", 400)
        rows = p.evaluate("[...document.querySelectorAll('main [data-track]')].map(r => [r.dataset.track, r.querySelector('b').textContent])")
        check("the page of a series lists every lesson once", len(rows) == len({x[0] for x in rows}) and [x[1] for x in rows] == [f"שיעור {i + 1}" for i in range(len(rows))] and f"{len(rows)} שיעורים" in p.inner_text(".unit-head"), (len(rows), rows[:3]))
        check("and says where a lesson goes on, and which lesson a chapter shares", "ממשיך לפרק ד" in p.inner_text("main") and re.search(r"פרק ד\s+נלמד גם בשיעור \d+", p.inner_text("main")))
        p.locator("main [data-track] .row-main").nth(7).click()
        playing(p)
        says = [p.evaluate(f"document.querySelector('{x}').textContent") for x in ("#fullTitle", "#fullTopic", ".mini-open small", "#fullNext")]
        check("one row lights up, and the player says its number in the series", p.locator("main .now").count() == 1 and says[0] == "פרק ג" and says[1].startswith(f"שיעור 8 מתוך {len(rows)} בסדרה · אידיש") and says[2].startswith("שיעור 8 מתוך") and "שיעור 9 בסדרה" in says[3], says)
        p.locator("main .hint [data-play-set]", has_text="שיעור 5").first.click()
        check("the number of a shared lesson plays it", until(p, "document.querySelector('main .now b')?.textContent === 'שיעור 5' && OtzarPlayer.state.status === 'playing'"), p.evaluate(STATE))
        p.reload()
        p.wait_for_timeout(700)
        check("and after a refresh it keeps its number", p.evaluate("OtzarPlayer.current()?.n") == 5, p.evaluate(STATE))
        long = p.evaluate("""async () => { const out = []; for (const s of OtzarApp.BOOT.shelves) { const b = await OtzarApp.book(s[0]), V = OtzarApp.V, shelf = V.shelfOf(OtzarApp.BOOT, s[0]);
            for (let i = 0; i < b.u.length; i++) { const u = V.readUnit(b, i); for (const x of [...u.sets, ...u.wide]) { const t = V.track(shelf, b, u, x, 0); if (/מפרק|מסימן|\\d+ (?:פרקים|סימנים)/.test(t.line)) out.push([t.title, t.line]); } } } return out; }""")
        check("the line under the title is not a range of chapters", long == [], long[:3])
        p.evaluate("OtzarPlayer.stop()")
        go(p, "tanya", 300)
        first = p.locator(".chapter").first
        first.click()
        p.wait_for_timeout(300)
        p.context.set_offline(True)
        p.click(".play-big")
        check("without a connection the player says so", until(p, "OtzarPlayer.state.status === 'error'"))
        p.context.set_offline(False)
        check("and continues when it returns", playing(p), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.seek(599)")
        check("the next lesson follows", until(p, "OtzarPlayer.state.queue[OtzarPlayer.state.index].title.endsWith('2') && OtzarPlayer.state.status === 'playing'"), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.queue.length - 1, { at: 0 })")
        for _ in range(p.evaluate("OtzarPlayer.current().parts.length")):
            playing(p)
            p.wait_for_timeout(300)
            p.evaluate("OtzarPlayer.seek(OtzarPlayer.current().parts.slice(0, OtzarPlayer.state.part + 1).reduce((n, x) => n + x[1], 0) - 1.2)")
            p.wait_for_timeout(1800)
        check("after the last lesson the visitor is offered where to go on", until(p, "document.querySelector('#toast.on button')"), p.evaluate(STATE))
        go(p, "melukat/jg2lekw", 500)
        unfold(p)
        p.locator("[data-play-set]").first.click()
        p.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.queue.length - 1)")
        first, second = p.evaluate(TWO_CHAPTERS)["units"]
        two = p.evaluate(TWO_CHAPTERS)
        go(p, f"tanya/{second[0]}", 500)
        p.evaluate("([s, at]) => document.querySelector(`li [data-play-set='${s}'][data-at='${at}']`).click()", [two["set"], two["at"]])
        playing(p)
        p.evaluate("OtzarPlayer.seek(100)")
        p.wait_for_timeout(1200)
        go(p, f"tanya/{first[0]}", 500)
        p.click("#player [data-act=toggle]")
        playing(p)
        check("the big button of another chapter with the same recording is a pause button", p.inner_text(".play-big").strip() == "השהיה", p.inner_text(".play-big"))
        p.click(".play-big")
        check("and does what it says", until(p, "OtzarPlayer.state.status === 'paused'", 3) and p.inner_text(".play-big").strip() != "השהיה")
        p.click(".mini-open")
        p.click("#fullSave")
        p.go_back()
        name = lambda: p.evaluate("[OtzarPlayer.current().title, OtzarPlayer.current().unit]")
        p.evaluate("OtzarPlayer.stop()")
        go(p, "", 900)
        seen = p.inner_text(".resume .row-text b")
        p.click(".resume")
        playing(p)
        check("continue from the home page keeps the chapter it was heard in", seen == second[1] and name() == second[::-1], (seen, name(), second))
        go(p, f"s/{two['id']}?in=tanya/{first[0]}", 600)
        p.click("#full [data-act=toggle]")
        playing(p)
        p.wait_for_timeout(1300)
        p.evaluate("OtzarPlayer.stop()")
        go(p, "my", 500)
        seen = p.locator("#page .row b").all_inner_texts()
        check("a saved lesson keeps the chapter it was saved from, also when it is heard in another", seen[:2] == [second[1], first[1]], seen)
        p.locator("#page [data-play-id]").first.click()
        playing(p)
        check("and plays there", name() == second[::-1] and p.locator("#page .row b").first.inner_text() == second[1], name())
        for path, title, want in [("s/ha_3336", "שיעור 16", ["אחדות ה׳ לפי תורת הבעל שם טוב", "21 שיעורים"]), ("s/ha_2740", "", ["פרשת וישלח"]), ("s/ha_2520", "", ["ג׳ תמוז"]), ("s/ha_3205", "", ["מהותו של עם ישראל", "שיעור 8 מתוך 9"])]:
            go(p, path, 600)
            line, mini = p.inner_text("#fullTopic"), p.evaluate("document.querySelector('.mini-open small').textContent")
            check(f"the player says what {path} is about", all(x in line for x in want) and mini.startswith(want[0]) and title in p.inner_text("#fullTitle") and not re.search(r"(^| )שיעור$", line), (line, mini))
        for device_tap in (30, 150, 280):
            go(p, "library", 300)
            if not p.evaluate("full.open"):
                p.click(".mini-open")
            p.wait_for_timeout(200)
            box = p.locator("#full [data-act=close]").bounding_box()
            for wait in (device_tap, 700):
                p.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                p.wait_for_timeout(wait)
            check(f"a double tap ({device_tap} ms) on the arrow only closes the player", p.url.endswith("/library") and not p.evaluate("full.open"), p.url)
        go(p, "melukat/jg2lekw", 500)
        unfold(p)
        p.locator("[data-play-set]").first.click()
        p.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.queue.length - 1)")
        check("and in the full player the next one waits under the buttons", p.evaluate("document.getElementById('fullNext').dataset.playUnit") is not None and "להמשיך אל" in p.evaluate("document.getElementById('fullNext').textContent"))


def taps():
    """Listening on an iPhone's rules: the first tap plays, messages are seen, two tabs do not harm each other"""
    with site("phone") as (p, log):
        p.add_init_script(TAP_ONLY)
        p.add_init_script("window.lock = {}; { const real = MediaSession.prototype.setActionHandler; MediaSession.prototype.setActionHandler = function (name, act) { lock[name] = act; return real.call(this, name, act); }; }")
        go(p, "s/ha_3592?t=120", 700)
        p.click("#full [data-act=toggle]")
        check("a shared link plays at the first tap on the big button", playing(p) and p.evaluate(STATE)["t"] >= 120, p.evaluate(STATE))
        go(p, "s/ha_3592?t=120", 700)
        p.go_back()
        p.wait_for_timeout(300)
        p.click("#player [data-act=toggle]")
        check("and on the small one", playing(p) and p.evaluate(STATE)["t"] >= 120, p.evaluate(STATE))
        p.click(".mini-open")
        p.click("#fullSave")
        check("messages are seen above the open player", until(p, ON_TOP, 2))
        p.click("#fullSleep")
        p.click("[data-act=sleep][data-value='30']")
        p.wait_for_timeout(400)
        check("also after a sheet closed", until(p, ON_TOP, 2))
        p.click("#fullSleep")
        check("the timer sheet shows what was chosen and what is left", p.get_attribute("[data-act=sleep][data-value='30']", "aria-pressed") == "true" and "30 דקות" in p.inner_text("#sheet .hint"), p.inner_text("#sheet"))
        p.click("[data-act=sleep][data-value='0']")
        p.wait_for_timeout(300)
        p.go_back()
        does = p.evaluate("""async () => { const P = OtzarPlayer, at = () => [P.state.status, P.state.index], out = {}, wait = ms => new Promise(r => setTimeout(r, ms));
            if (P.state.status !== 'playing') P.toggle();
            await wait(500);
            for (const name of ['play', 'pause', 'play']) { lock[name]({}); await wait(400); lock[name]({}); await wait(400); out[name + (name in out ? 2 : '')] = at()[0]; }
            return out; }""")
        check("play and pause of the lock screen may come twice", does == {"play": "playing", "pause": "paused", "play2": "playing"}, does)
        p.evaluate("(() => { Storage.prototype.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; })()")
        p.click(".mini-open")
        was = p.get_attribute("#fullSave", "aria-pressed")
        p.click("#fullSave")
        check("a phone that refuses to store is not told that the lesson was saved", until(p, "toast.classList.contains('on') && toast.textContent.includes('לא מאפשר')", 3) and p.get_attribute("#fullSave", "aria-pressed") == was, p.inner_text("#toast"))
        p.evaluate("(() => { Storage.prototype.setItem = Storage.prototype.realSet; })()")
        p.go_back()
        go(p, "tanya", 500)
        units = p.evaluate("(() => { const b = OtzarApp.data('books/tanya'); return b.u.filter(u => u[4].length > 1 && b.s[u[4][0]][2].length > 3).map(u => [u[0], u[4][0], u[4][1]]) })()")
        unit, main, second = units[0]
        go(p, f"tanya/{unit}", 500)
        check("the big button of a new chapter only plays", "להמשיך" not in p.inner_text(".play-big"))
        unfold(p)
        p.locator(f"li [data-play-set='{main}'][data-at='1']").click()
        playing(p)
        p.evaluate("OtzarPlayer.seek(200)")
        p.wait_for_timeout(600)
        p.click("#player [data-act=toggle]")
        kept = p.evaluate(STATE)["id"]
        go(p, f"tanya/{unit}", 500)
        check("the big button says where it goes on, and that row is marked", p.inner_text(".play-big").strip() == "להמשיך משיעור 2" and p.locator(".row.here, .row.now").count() == 1, p.inner_text(".play-big"))
        p.click(".play-big")
        check("and goes on there", playing(p) and p.evaluate(STATE)["id"] == kept and p.evaluate(STATE)["t"] >= 199, p.evaluate(STATE))
        fold = p.locator(f".fold > [data-play-set='{main}']")
        says = fold.get_attribute("aria-label")
        fold.click()
        check("the button of the series that plays is a pause button", says.startswith("השהיה: ") and until(p, "OtzarPlayer.state.status === 'paused'", 3) and fold.get_attribute("aria-label").startswith("השמעה: "), (says, p.evaluate(STATE)))
        fold.click()
        check("and goes on in the same lesson", playing(p) and p.evaluate(STATE)["id"] == kept and "i-pause" in fold.inner_html(), p.evaluate(STATE))
        p.evaluate("(OtzarPlayer.sleep(-1), OtzarPlayer.seek(OtzarPlayer.total() - 2))")
        until(p, "OtzarPlayer.state.status === 'ended'")
        unfold(p)
        p.locator(f"li [data-play-set='{main}'][data-at='1']").click()
        check("a lesson that ended starts over when it is tapped", playing(p) and p.evaluate(STATE)["id"] == kept and p.evaluate(STATE)["t"] < 10, p.evaluate(STATE))
        p.evaluate("OtzarPlayer.seek(200)")
        other = p.context.new_page()
        other.add_init_script(TAP_ONLY)
        other.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE) and "/api/stream" not in route.request.url else route.fulfill(status=302, headers={"location": BASE + "fake.wav?d=600"}))
        other.goto(BASE + f"tanya/{unit}")
        other.wait_for_timeout(500)
        unfold(other)
        other.locator(f"li [data-play-set='{main}'][data-at='2']").click()
        playing(other)
        other.evaluate("OtzarPlayer.seek(300)")
        other.wait_for_timeout(500)
        other.click("#player [data-act=toggle]")
        other.click(".mini-open")
        other.click("#fullSave")
        third = other.evaluate(STATE)["id"]
        p.bring_to_front()
        p.evaluate("OtzarPlayer.seek(230)")
        p.click("#player [data-act=toggle]")
        playing(p)
        p.click(".mini-open")
        p.click("#fullSave")
        p.evaluate("OtzarPlayer.pause()")
        p.wait_for_timeout(400)
        check("two open tabs keep each other's places and hearts", {kept, third} <= set(p.evaluate(STORED)) and p.evaluate("['ha_3592'].concat(%s).every(id => JSON.parse(localStorage.reb_yoel_bookmarks_v1).includes(id))" % json.dumps([kept, third])), p.evaluate("localStorage.reb_yoel_bookmarks_v1 + localStorage.reb_yoel_progress_v1"))
        other.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.index - 1, { paused: true })")
        check("and see each other's hearts", until(other, "document.getElementById('fullSave').ariaPressed === 'true' && JSON.parse(localStorage.reb_yoel_bookmarks_v1).length === 3", 2))
        other.close()
        p.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.queue.findIndex((t, i) => i > OtzarPlayer.state.index + 1 && t.parts.length === 1))")
        playing(p)
        p.evaluate("(OtzarPlayer.sleep(-1), OtzarPlayer.seek(OtzarPlayer.total() - 3))")
        until(p, "OtzarPlayer.state.status === 'ended'")
        done = p.evaluate(STATE)
        go(p, "", 900)
        check("after a finished lesson home offers the next one", "השיעור הבא" in p.inner_text("#homeResume") and p.get_attribute(".resume", "data-play-id") != done["id"], p.inner_text("#homeResume"))
        go(p, "my", 500)
        rows, places = p.locator("#page [data-track]").count(), p.evaluate(STORED)
        p.click("[data-act=clear]")
        p.wait_for_timeout(300)
        check("clearing the list keeps the places", p.locator("#page [data-track]").count() == 3 and p.evaluate(STORED) == places)
        p.click("[data-act=undo-clear]")
        p.wait_for_timeout(300)
        check("and can be undone", p.locator("#page [data-track]").count() == rows)
        check("no errors", not log["errors"], log["errors"][:3])
    with site("phone") as (p, log):                       # lists of the old site: a second side, a copy, the lesson itself, and an id nobody knows
        go(p, "", 300)
        side = "gd_0B0mZErZUkpIRR0tMY3JQX3JhUDg"
        p.evaluate("ids => { localStorage.reb_yoel_bookmarks_v1 = JSON.stringify(ids); localStorage.reb_yoel_history_v1 = JSON.stringify(ids.slice(0, 2)); }", [side, "ha_2520", "ha_2240", "ha_999999"])
        go(p, "my", 900)
        kept = p.evaluate("JSON.parse(localStorage.reb_yoel_bookmarks_v1)")
        check("lessons saved on the old site stand once, and none is lost", len(kept) == 3 and side not in kept and kept[1:] == ["ha_2240", "ha_999999"] and "שיעור שמור אחד" in p.inner_text("#page") and p.locator("#page .row").count() == 4, kept)
        p.locator("#page [data-act=lesson-id]").first.click()
        until(p, "sheet.open")
        says = p.inner_text("#sheet [data-act=keep]")
        p.click("#sheet [data-act=keep]")
        p.wait_for_timeout(500)
        check("and can be taken off the list", "הסרה" in says and p.evaluate("JSON.parse(localStorage.reb_yoel_bookmarks_v1)") == kept[1:], (says, p.evaluate("localStorage.reb_yoel_bookmarks_v1")))
        p.evaluate("localStorage.reb_yoel_bookmarks_v1 = JSON.stringify(['gd_0B-oyQVqnK6voSHRKUFpxV0pET1E'])")
        go(p, "s/ha_1620", 700)
        p.click("#fullSave")
        check("saving a lesson that was there as a copy adds no second row", until(p, "localStorage.reb_yoel_bookmarks_v1 === '[\"ha_1620\"]'", 5) and p.get_attribute("#fullSave", "aria-pressed") == "true", p.evaluate("localStorage.reb_yoel_bookmarks_v1"))
    with site("desktop") as (p, log):
        go(p, "melukat", 400)
        p.evaluate("document.querySelector('.row .disc').click()")
        playing(p)
        p.focus("#player [data-act=stop]")
        p.keyboard.press("Enter")
        p.wait_for_timeout(400)
        check("closing the player leaves the keyboard on the page", p.evaluate("page.contains(document.activeElement)"))


def faults():
    """Listening when something breaks: a dead server, a missing file, a connection that hangs, filters that sleep"""
    with site("phone") as (p, log):
        p.add_init_script(TAP_ONLY)
        answer = {"to": "fake.wav?d=600", "server": 502}

        def sound(route):
            if "/api/stream" in route.request.url and answer["server"]:
                return route.fulfill(status=answer["server"], body="")
            return route.fulfill(status=302, headers={"location": BASE + answer["to"], "access-control-allow-origin": "*"}) if answer["to"] else route.fulfill(status=404, body="")
        p.route(lambda url: "/api/stream" in url or (not url.startswith(BASE) and url.startswith("http")), sound)
        go(p, "ayin-beis", 400)               # its first lessons have an address of their own; those of Drive always pass through the server
        p.evaluate("localStorage.reb_yoel_audio_boost_v1 = 'true'")
        p.reload()
        p.wait_for_timeout(500)
        p.locator(".row .disc").first.click()
        check("when clear sound fails the regular sound takes over and says so", playing(p) and "/api/" not in p.evaluate("OtzarPlayer.audio.src") and until(p, "document.getElementById('toast').textContent.includes('בקול הרגיל')", 3), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.next()")
        check("and the next lesson is not harmed", playing(p) and not p.evaluate("OtzarPlayer.state.boost"), p.evaluate(STATE))
        p.click("#player [data-act=toggle]")
        until(p, "OtzarPlayer.state.status === 'paused'")
        p.evaluate("OtzarPlayer.audio.dispatchEvent(new Event('error'))")
        p.evaluate("dispatchEvent(new Event('online'))")
        p.wait_for_timeout(900)
        check("a fault never starts a paused lesson", p.evaluate(STATE)["s"] == "paused", p.evaluate(STATE))
        p.click("#player [data-act=toggle]")
        check("and the next tap does", playing(p))
        p.evaluate("(OtzarPlayer.autoNext(false), OtzarPlayer.seek(599))")
        until(p, "OtzarPlayer.state.status === 'ended'")
        p.evaluate("OtzarPlayer.skip(-60)")
        p.click("#player [data-act=toggle]")
        check("going back after the end plays from there", playing(p) and 535 < p.evaluate(STATE)["t"] < 550, p.evaluate(STATE))
        answer["to"] = ""
        p.evaluate("OtzarPlayer.next()")
        check("a lesson that does not load says so on the page, with a way to try again", until(p, "OtzarPlayer.state.status === 'error'") and until(p, ON_TOP, 3) and p.locator("#toast [data-act=retry]").count() == 1 and p.get_attribute("#player [data-act=toggle]", "aria-label") == "לנסות שוב", p.evaluate(STATE))
        answer["to"] = "fake.wav?d=600&stop=40"
        p.click("#toast [data-act=retry]")
        playing(p)
        p.evaluate("OtzarPlayer.seek(30)")
        check("a connection that hangs is noticed", until(p, "OtzarPlayer.state.status === 'loading' && OtzarPlayer.time() > 31", 14), p.evaluate(STATE))
        at = p.evaluate(STATE)["t"]
        answer["to"] = "fake.wav?d=600"
        check("and opened again at the same place", until(p, f"OtzarPlayer.state.status === 'playing' && OtzarPlayer.time() > {at} + 1", 22) and p.evaluate(STATE)["t"] < at + 6, p.evaluate(STATE))
    with site("phone") as (p, log):
        p.add_init_script(TAP_ONLY)
        dead, health = {"files": []}, {"status": 200}

        def gaps(route):
            if "/api/health" in route.request.url:
                return route.fulfill(status=health["status"], body="{}")
            if any(x in route.request.url for x in dead["files"]):
                return route.fulfill(status=404, body="")
            return route.fulfill(status=302, headers={"location": BASE + "fake.wav?d=600", "access-control-allow-origin": "*"})
        p.route(lambda url: "/api/" in url or (not url.startswith(BASE) and url.startswith("http")), gaps)
        go(p, "nigunim", 500)
        p.locator(".row-main").first.click()
        playing(p)
        files = p.evaluate("OtzarPlayer.state.queue.map(t => OtzarPlayer.fileUrl(t.parts[0][0]))")
        dead["files"] = [files[1]]
        p.evaluate("OtzarPlayer.seek(OtzarPlayer.total() - 2)")
        check("a dead recording does not stop the listening", until(p, "OtzarPlayer.state.index === 2 && OtzarPlayer.state.status === 'playing'", 15) and "ממשיכים להקלטה הבאה" in p.inner_text("#toast"), (p.evaluate(STATE), p.inner_text("#toast")))
        dead["files"] = files[3:]
        p.evaluate("OtzarPlayer.seek(OtzarPlayer.total() - 2)")
        until(p, "OtzarPlayer.state.index === 5 && document.querySelector('#toast [data-act=retry]')", 25)
        p.wait_for_timeout(2500)
        check("after three in a row it stops and says so", p.evaluate(STATE)["i"] == 5 and p.evaluate(STATE)["s"] == "error", p.evaluate(STATE))
        one = p.evaluate("OtzarPlayer.state.queue.findIndex((t, i) => i > 5 && t.parts.length === 1)")
        dead["files"], health["status"] = [files[one + 1]], 503
        p.evaluate("n => OtzarPlayer.play(OtzarPlayer.state.queue, n, { at: 0 })", one)
        playing(p)
        p.evaluate("OtzarPlayer.seek(OtzarPlayer.total() - 2)")
        until(p, "OtzarPlayer.state.status === 'error'", 15)
        p.wait_for_timeout(2500)
        check("when it is the connection and not the file, the place in the list is kept", p.evaluate(STATE)["i"] == one + 1 and p.locator("#toast [data-act=retry]").count() == 1, p.evaluate(STATE))
        health["status"], dead["files"] = 200, []
        go(p, "derech-mitzvosecha", 400)                   # the sleep timer against a file that is missing and a connection that comes back
        p.locator(".row .disc").first.click()
        two = p.evaluate("(() => { const b = OtzarApp.data('books/derech-mitzvosecha'); for (const u of b.u) for (const s of u[4]) { const at = b.s[s][2].findIndex(l => b.l[l][1].length > 1 && b.l[l][1].every(p => p[0][0] !== 'd')); if (at >= 0) return [u[0], s, at]; } })()")
        p.evaluate("([u, s, at]) => { const b = OtzarApp.data('books/derech-mitzvosecha'); OtzarPlayer.play(...OtzarApp.queue('derech-mitzvosecha', b, OtzarApp.V.unitOf(b, u), s, at), { at: 0 }); }", two)
        playing(p)
        at = p.evaluate(STATE)["i"]
        dead["files"] = [p.evaluate("OtzarPlayer.fileUrl(OtzarPlayer.current().parts[1][0])")]
        p.evaluate("(OtzarPlayer.sleep(-1), OtzarPlayer.seek(OtzarPlayer.current().parts[0][1] - 2))")
        until(p, "OtzarPlayer.state.status === 'error'", 15)
        p.wait_for_timeout(2600)
        check("until the end of the lesson: a missing second side does not start the next lesson", p.evaluate(STATE)["i"] == at and p.evaluate(STATE)["s"] == "error", p.evaluate(STATE))
        check("the message stands once", until(p, "document.querySelector('#toast.on [data-act=retry]')", 3))
        p.click(".mini-open")
        p.wait_for_timeout(300)
        check("in the full player only in its own box", p.is_visible("#fullError") and "ההקלטה לא נטענה" in p.inner_text("#fullError") and not p.locator("#toast.on [data-act=retry]").count(), p.inner_text("#toast"))
        p.go_back()
        dead["files"] = []
        p.evaluate("(OtzarPlayer.sleep(15), OtzarPlayer.state.sleepAt = Date.now() - 1)")
        for _ in range(2):
            p.evaluate("dispatchEvent(new Event('online'))")
            p.wait_for_timeout(800)
        check("a connection that returns after the sleep timer ran out starts nothing", p.evaluate(STATE)["s"] == "error" and p.evaluate("OtzarPlayer.audio.paused"), p.evaluate(STATE))
        p.click("#player [data-act=toggle]")
        check("and a tap does", playing(p), p.evaluate(STATE))
        p.evaluate("OtzarApp.go('library')")
        p.wait_for_timeout(300)
        p.context.set_offline(True)
        p.click("main a[data-go='melukat']")
        failed = until(p, "document.querySelector('main [data-act=again]')", 5)
        p.context.set_offline(False)
        check("a page that failed without a connection opens by itself when it returns", failed and until(p, "document.querySelector('main .shelf-head')", 5), p.inner_text("main")[:80])
    with site("phone") as (p, log):                       # a book that arrives late
        p.add_init_script(TAP_ONLY)
        held = []
        p.route("**/data/books/moadim.js*", lambda route: held.append(route))
        go(p, "", 500)
        p.locator("#page [data-play-id][data-slug=moadim]").first.click()
        until(p, "document.querySelector('.busy')", 2)
        p.evaluate("OtzarApp.go('tanya')")
        until(p, "document.querySelector('.chapter')")
        p.locator(".chapter").nth(3).click()
        p.wait_for_timeout(300)
        p.click(".play-big")
        playing(p)
        chosen = p.evaluate(STATE)["id"]
        for route in held:
            route.continue_()
        until(p, "OtzarApp.data('books/moadim')", 5)
        p.wait_for_timeout(500)
        check("an earlier tap does not take over from a later one", len(held) == 1 and p.evaluate(STATE)["id"] == chosen and p.evaluate(STATE)["s"] == "playing", (len(held), p.evaluate(STATE)))
        held.clear()
        p.route("**/data/books/parsha.js*", lambda route: held.append(route))
        p.evaluate("(() => { const b = document.createElement('button'); b.id = 'late'; b.dataset.playShelf = 'parsha'; document.getElementById('page').append(b); b.click(); })()")
        until(p, "document.querySelector('#late.busy')", 2)
        p.click("#player [data-act=next]")
        check("nor from the next lesson", not p.locator("#late.busy").count())
        for route in held:
            route.continue_()
        until(p, "OtzarApp.data('books/parsha')", 5)
        p.wait_for_timeout(300)
        check("and the lesson chosen last goes on", p.evaluate("OtzarPlayer.current().slug") == "tanya" and p.evaluate(STATE)["title"].endswith("2"), p.evaluate(STATE))
    with site("phone") as (p, log):
        p.add_init_script("""{ const Real = AudioContext; window.AudioContext = class extends Real { get state() { return 'interrupted'; } }; }""")
        go(p, "ayin-beis", 400)
        p.locator(".row .disc").first.click()
        playing(p)
        p.click(".mini-open")
        p.click("#full [data-act=clear-sound]")
        check("clear sound that stays asleep (a call on an iPhone) does not end in silence", until(p, "!OtzarPlayer.audio.src.includes('/api/') && OtzarPlayer.state.status === 'playing' && !OtzarPlayer.state.boost", 6), p.evaluate(STATE))


def video():
    """Lessons with a picture: the video of a lesson, and lessons from YouTube (a stand-in for its frame)"""
    with site("desktop") as (p, log):
        p.route("https://www.youtube-nocookie.com/**", lambda route: route.fulfill(status=200, content_type="text/html", body=TUBE))
        go(p, "s/ha_3592?t=60", 700)
        p.click("#fullWatch")
        until(p, "sheet.querySelector('video').currentTime > 60")
        p.evaluate("sheet.querySelector('video').currentTime = 400")
        until(p, "sheet.querySelector('video').currentTime > 400.5")
        p.focus("#sheet h2")
        p.keyboard.press("Space")
        p.wait_for_timeout(300)
        check("space belongs to the open video", p.evaluate("sheet.querySelector('video').paused") and p.evaluate(STATE)["s"] == "paused", p.evaluate(STATE))
        p.keyboard.press("Escape")
        check("the lesson goes on from where the video stopped", until(p, "OtzarPlayer.time() >= 400 && OtzarPlayer.time() < 410", 3) and p.evaluate("JSON.parse(localStorage.reb_yoel_progress_v1).ha_3592.t") >= 399, p.evaluate(STATE))
        p.evaluate("(OtzarPlayer.speed(1.5), OtzarPlayer.sleep(15))")
        p.click("#fullWatch")
        until(p, "sheet.querySelector('video').currentTime > 401")
        speed = p.evaluate("sheet.querySelector('video').playbackRate")
        p.evaluate("OtzarPlayer.state.sleepAt = Date.now() - 1")
        check("a video keeps the chosen speed, and the sleep timer stops it", speed == 1.5 and until(p, "sheet.querySelector('video').paused && !OtzarPlayer.state.sleepAt && toast.textContent.includes('טיימר')", 3), speed)
        p.evaluate("OtzarPlayer.speed(1)")
        go(p, "s/yt_3pu_0mzhIPw", 900)
        a = p.evaluate(STATE)
        p.click("#full [data-act=toggle]")
        check("a YouTube lesson plays with the player's button", a["s"] == "paused" and until(p, "OtzarPlayer.state.status === 'playing' && OtzarPlayer.time() > 0"), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.seek(100)")
        until(p, "OtzarPlayer.time() > 106")
        p.keyboard.press("Escape")
        check("it stops when the player closes, and its place is kept", until(p, "OtzarPlayer.state.status === 'paused'", 3) and p.evaluate("JSON.parse(localStorage.reb_yoel_progress_v1).yt_3pu_0mzhIPw.t") >= 105 and p.evaluate("JSON.parse(localStorage.reb_yoel_history_v1)[0]") == "yt_3pu_0mzhIPw", p.evaluate(STATE))
        p.click("#player [data-act=toggle]")
        check("and goes on when it opens again", until(p, "full.open && OtzarPlayer.state.status === 'playing' && OtzarPlayer.time() > 107", 4), p.evaluate(STATE))
        check("no errors", not log["errors"], log["errors"][:3])
    with site("phone") as (p, log):
        p.route("https://www.youtube-nocookie.com/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html></html>"))
        go(p, "s/yt_3pu_0mzhIPw", 700)
        p.locator("#full [data-act=toggle]").first.tap()
        check("where YouTube is blocked the player says so", until(p, "document.getElementById('fullErrorText').textContent.includes('חסום') && OtzarPlayer.state.status === 'error'", 14), p.evaluate(STATE))
        check("once, with one way to try again", p.locator("#full [role=alert]:visible").count() == 1 and p.locator("#full .player-error :is(a, button):visible").count() == 1 and not p.locator("#fullVideo .hint").count() and not p.locator("#toast.on").count(), p.inner_text("#full"))
        p.click("#fullError [data-act=retry]")
        check("which shows that it is trying", until(p, "OtzarPlayer.state.status === 'loading' && document.getElementById('fullError').hidden", 2), p.evaluate(STATE))
        p.evaluate("OtzarPlayer.stop()")
        go(p, "moadim/13ibwkd", 400)
        p.locator("[data-track='mon_60'] .row-main").first.click()
        check("a lesson from YouTube shows from the first tap that it is trying", until(p, "OtzarPlayer.isVideoOnly() && OtzarPlayer.state.status === 'loading'", 2), p.evaluate(STATE))


AUDIT = r"""() => {
  const out = [], lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = s => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const bgOf = e => { const st = []; for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n); if (c.backgroundImage !== 'none' && !n.matches('body,html,.resume,.row')) return null; const b = rgba(c.backgroundColor); if (b[3] > 0) { st.push(b); if (b[3] >= 1) break; } } let r = [255, 255, 255]; for (const b of st.reverse()) r = r.map((v, i) => v * (1 - b[3]) + b[i] * b[3]); return r; };
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true }) && !e.closest('[hidden],.sr,.skip'); };
  const top = document.querySelector('dialog[open]') || document.body, seen = new Set(), w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || !e || e.closest('script,style,svg,.cover,noscript') || !vis(e)) continue; const c = getComputedStyle(e), bg = bgOf(e), px = parseFloat(c.fontSize); if (px < 13) out.push('small text ' + px + ' ' + n.data.trim().slice(0, 20)); if (!bg) continue;
    const a = lum(rgba(c.color)), b = lum(bg), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (k < (px >= 24 || (px >= 18.6 && +c.fontWeight >= 700) ? 3 : 4.5) && !seen.has(e.className)) { seen.add(e.className); out.push('contrast ' + k.toFixed(1) + ' ' + n.data.trim().slice(0, 25)); } }
  for (const e of top.querySelectorAll('a,button,input,textarea,summary')) { if (!vis(e)) continue; const r = e.getBoundingClientRect(); if ((r.height < 43.5 || r.width < 43.5) && !e.closest('p,dd') && e.type !== 'checkbox') out.push('small target ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + (e.innerText || e.ariaLabel || '').slice(0, 20)); if (!((e.ariaLabel || e.innerText || '').trim() || e.labels?.[0]?.innerText)) out.push('no name ' + e.outerHTML.slice(0, 80)); }
  const ids = [...document.querySelectorAll('[id]')].map(e => e.id); if (new Set(ids).size !== ids.length) out.push('duplicate id');
  const W = Math.min(innerWidth, screen.width); if (document.documentElement.scrollWidth > W) out.push('sideways scrolling ' + document.documentElement.scrollWidth + '>' + W);
  if (document.querySelectorAll('main h1').length !== 1) out.push('not exactly one h1'); return [...new Set(out)].slice(0); }"""


ROWS = """() => { const mid = e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, out = [];
  for (const row of document.querySelectorAll('main .row, main .fold, main .wide, main .resume')) { if (!row.checkVisibility()) continue;
    const text = row.querySelector('.row-text'), disc = row.querySelector('.disc'), dots = row.querySelector('.dots');
    const first = matchMedia('(min-width: 900px) and (min-height: 461px)').matches && !row.matches('.wide, .resume');      // on a computer beside the name, on a phone under the thumb
    if (text && disc && mid(disc)[0] > mid(text)[0] !== first) out.push('play sign on the wrong side of the text: ' + text.innerText.slice(0, 25));
    if (row.matches('.row') && disc && dots && Math.abs(mid(disc)[1] - mid(dots)[1]) > 2) out.push('dots off centre: ' + text.innerText.slice(0, 25)); }
  for (const e of document.querySelectorAll('.cover b, .cover i, .cover em')) if (e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 13) out.push('tiny text on a cover: ' + e.textContent);
  return out.slice(0, 3); }"""


BOX = "(() => { const r = sheet.getBoundingClientRect(); return { open: sheet.open, menu: sheet.classList.contains('menu'), left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, dark: getComputedStyle(sheet, '::backdrop').backgroundColor !== 'rgba(0, 0, 0, 0)' } })()"


def desktop():
    """A computer: menus open at the button or the mouse, and the bar is a whole player"""
    def near(b, r, gap=12):                                # the box touches the button, or nearly
        return b["open"] and b["inside"] and not b["dark"] and b["left"] - gap <= r["x"] + r["width"] and b["right"] + gap >= r["x"] and b["top"] - gap <= r["y"] + r["height"] and b["bottom"] + gap >= r["y"]

    def shut(p):
        p.keyboard.press("Escape")
        return until(p, "!sheet.open", 2)
    with site("desktop") as (p, log):
        p.set_default_timeout(6000)
        p.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
        go(p, "tanya/2lqzyqo", 500)
        p.click(".play-big")
        playing(p)
        dots = p.locator("[data-track] .dots:visible")
        for i in (0, 1):
            dots.nth(i).click()
            b, r = p.evaluate(BOX), dots.nth(i).bounding_box()
            check("the menu of a lesson opens at its three dots, over a bright page", near(b, r), (b, r))
            check("Escape closes it and the keyboard is back on the dots", shut(p) and until(p, "document.activeElement.matches('.dots')", 2))
        row = p.locator(".fold.one .row-main:visible").first.bounding_box()
        x, y = row["x"] + 400, row["y"] + 20
        p.mouse.click(x, y, button="right")
        b = p.evaluate(BOX)
        check("the right button of the mouse opens it where the mouse is", b["open"] and b["inside"] and min(abs(b["right"] - x), abs(b["left"] - x)) < 3 and min(abs(b["top"] - y), abs(b["bottom"] - y)) < 9, (x, y, b))
        p.mouse.click(900, 60)
        check("a press beside it closes it", until(p, "!sheet.open", 2))
        p.wait_for_timeout(600)
        dots.nth(1).focus()
        p.keyboard.press("Enter")
        first = until(p, "document.activeElement.closest('.option')?.dataset.act === 'keep'", 2)
        p.keyboard.press("ArrowDown")
        second = p.evaluate("document.activeElement.dataset.act")
        p.keyboard.press("End")
        check("by keyboard: the first line is ready and the arrows walk", first and second == "share-track" and p.evaluate("document.activeElement.dataset.act") == "report", (first, second))
        p.click("#sheet [data-act=details]")
        check("the details open in the same place", until(p, "sheet.innerText.includes('מקור ההקלטה')", 4) and near(p.evaluate(BOX), dots.nth(1).bounding_box()), p.evaluate(BOX))
        shut(p)
        p.wait_for_timeout(600)
        dots.nth(1).click()
        p.mouse.wheel(0, 200)
        check("it closes when the page moves away under it", until(p, "!sheet.open", 2))
        p.evaluate("scrollTo(0, 0)")
        p.wait_for_timeout(600)
        dots.nth(1).click()
        p.click("#sheet [data-act=share-track]")
        check("a link is copied, without a window of Windows", until(p, "toast.classList.contains('on') && toast.textContent.includes('הקישור הועתק')", 3) and "/s/" in p.evaluate("navigator.clipboard.readText()"), p.inner_text("#toast"))
        for act in ("speed-menu", "sleep-menu", "queue", "lesson-now"):
            button = p.locator(f"#player [data-act={act}]")
            button.click()
            b = p.evaluate(BOX)
            check(f"{act}: opens above the bar, at its button", near(b, button.bounding_box(), 40) and b["bottom"] <= p.locator("#player").bounding_box()["y"], b)
            shut(p)
            p.wait_for_timeout(600)
        bar = p.locator("#player .seek input").bounding_box()
        p.mouse.move(bar["x"] + bar["width"] / 2, bar["y"] + bar["height"] / 2)
        said = p.get_attribute("#player .seek input", "title")
        p.mouse.click(bar["x"] + bar["width"] / 2, bar["y"] + bar["height"] / 2)
        check("the time line in the bar moves inside the lesson and says the minute", ":" in (said or "") and until(p, "Math.abs(OtzarPlayer.time() / OtzarPlayer.total() - .5) < .03", 4), (said, p.evaluate(STATE)))
        p.click("#player [data-act=mute]")
        quiet = p.evaluate("OtzarPlayer.audio.volume")
        p.click("#player [data-act=mute]")
        check("the loudness is in the bar", quiet == 0 and p.evaluate("OtzarPlayer.audio.volume") == 1 and p.locator("#volume").is_visible(), quiet)
        silent = p.evaluate("[...document.querySelectorAll('#player button')].filter(b => b.checkVisibility() && !b.innerText.trim() && !b.getAttribute('aria-label')).length")
        p.hover("#player [data-act=back15]")
        check("a button without words says what it does", not silent and "15 שניות אחורה" in p.get_attribute("#player [data-act=back15]", "title"))
        name = p.evaluate("OtzarPlayer.current().slug + '/' + OtzarPlayer.current().unit")
        p.evaluate("OtzarApp.go('melukat')")
        p.wait_for_timeout(500)
        p.click(".mini-open")
        check("the name in the bar leads to the lesson on its page", until(p, f"location.pathname.endsWith('{name}') && document.activeElement.closest('.now') && !full.open", 5), p.url)
        for size in ({"width": 1000, "height": 520}, {"width": 1920, "height": 1000}):
            p.set_viewport_size(size)
            p.wait_for_timeout(200)
            p.click("#player [data-act=lesson-now]")
            check(f"the menu stays inside a window of {size['width']}×{size['height']}", p.evaluate(BOX)["inside"], p.evaluate(BOX))
            shut(p)
            p.wait_for_timeout(600)
            check("and the bar has room for everything it shows", p.evaluate("[...document.querySelectorAll('#player button, #player .seek')].filter(b => b.checkVisibility()).every((b, i, all) => { const r = b.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && all.slice(i + 1).every(o => { const q = o.getBoundingClientRect(); return q.left >= r.right - 2 || q.right <= r.left + 2 || q.top >= r.bottom - 2 || q.bottom <= r.top + 2 }) })"))
        p.set_viewport_size({"width": 1440, "height": 900})
        p.evaluate("document.documentElement.style.fontSize = '200%'")
        p.wait_for_timeout(300)
        p.locator("[data-track] .dots:visible").first.click()
        check("with letters of double size it is still inside, and can be scrolled", p.evaluate(BOX)["inside"] and p.evaluate(BOX)["menu"], p.evaluate(BOX))
        shut(p)
        p.wait_for_timeout(600)
        p.click(".mini-open")
        check("where the bar has no room for the tools, its name opens the large player", until(p, "full.open", 3))
        check("no errors", not log["errors"], log["errors"][:3])
    with site("desktop") as (p, log):
        go(p, "library", 300)
        for w, h in ((1024, 768), (1366, 650)):
            p.set_viewport_size({"width": w, "height": h})
            p.evaluate("document.documentElement.style.fontSize = '200%'")
            check(f"{w}×{h}, letters of double size: the name of the site does not lie on the menu, and all of it can be reached", p.evaluate("(() => { const b = document.querySelector('.brand').getBoundingClientRect(), t = tabs.getBoundingClientRect(), bar = document.getElementById('top'); return b.bottom <= t.top + 1 && (bar.scrollHeight <= bar.clientHeight + 1 || getComputedStyle(bar).overflowY === 'auto') })()"))
        p.evaluate("document.documentElement.style.fontSize = ''")
        p.set_viewport_size({"width": 1440, "height": 900})
        go(p, "s/ha_3592", 700)
        p.click("#fullWatch")
        check("a video is large on a computer", until(p, "sheet.querySelector('.video').getBoundingClientRect().width > 800", 3) and p.evaluate(BOX)["dark"] and p.evaluate(BOX)["inside"], p.evaluate(BOX))
    with site("phone") as (p, log):
        go(p, "tanya/2lqzyqo", 500)
        p.locator("[data-track] .dots:visible").first.tap()
        b = p.evaluate(BOX)
        check("on a phone the menu still comes from the bottom", b["open"] and not b["menu"] and abs(b["bottom"] - p.viewport_size["height"]) < 2 and b["left"] == 0, b)
        check("and the tools of the computer are not there", not p.locator("#player .desk:visible").count())


def unfold(p):
    p.evaluate("document.querySelectorAll('main details').forEach(d => { d.open = true; })")


def found():
    """Findings of the sixth inspection: the language goes along, no broken numbers, evenings of different nights"""
    with site("phone") as (p, log):
        for q in ("סימן ב אגרת הקודש בעברית", "אגרת הקודש סימן ד בעברית", "אגרת התשובה פרק ג בעברית", "תורה אור פתח אליהו בעברית", "חזרות מהתוועדויות בעברית"):
            go(p, "search?q=" + urllib.parse.quote(q), 300)
            until(p, "!!page.querySelector('.row, .hint')", 6)
            p.wait_for_timeout(250)
            check(f"{q}: no broken number", "NaN" not in p.inner_text("#page"), p.inner_text("#page")[:200])
        for q, want in (("גן עדן", "פרק ל״ט"), ("ניגונים שמחים", "שמחה"), ("יצר הרע", "פרק י״ג"), ("איך להתפלל", "שרש מצות התפלה"), ("קונטרס אחרון", "אגרת הקודש"), ("פארברענגען", "התוועדויות"), ("bosi legani", "באתי לגני"), ("בשעה שהקדימו תער״ב", "המשך תער״ב"), ("התבוננות", "פרק ג"), ("mesirus nefesh", "פרק י״ח")):
            go(p, "search?q=" + urllib.parse.quote(q), 300)
            check(f"{q} finds {want}", until(p, f"page.querySelector('.rows')?.innerText.includes('{want}')", 5), p.inner_text("#page")[:200])
        go(p, "search?q=" + urllib.parse.quote("קונטרס אחרון"), 400)
        check("a part of the book without a recording is not answered with another part", "אין עדיין הקלטות על אגרת הקודש, קונטרס אחרון" in p.inner_text("#page"), p.inner_text("#page")[:200])
        go(p, "search?q=" + urllib.parse.quote("תניא פרק יב בעברית"), 300)
        until(p, "!!page.querySelector('.row a')", 6)
        p.locator(".row a").first.click()
        p.wait_for_selector(".play-big")
        p.wait_for_timeout(400)
        p.click(".play-big")
        playing(p)
        check("whoever searched in Hebrew gets the Hebrew lesson of the chapter", "עברית" in p.evaluate("OtzarPlayer.current().small + OtzarPlayer.current().line + OtzarPlayer.current().sub") and p.locator("[data-act=lang][data-value=he][aria-pressed=true]").count() == 1, p.evaluate(STATE))
        p.click("[data-act=lang][data-value='']")
        check("and may still choose all languages there", until(p, "!location.search && !!page.querySelector('[data-act=lang][data-value=\"\"][aria-pressed=true]')", 3), p.url)
        go(p, "chazaros/1ko5qn6", 400)
        text = p.inner_text("#page")
        check("two nights are not called one event", "של אותה התוועדות" not in text and text.index("ליל א׳ דסוכות") < text.index("ליל ב׳ דסוכות"), text[:200])
        go(p, "chazaros/24cdjdz", 400)
        text = p.inner_text("#page")
        check("the beginning of an evening stands before its end", text.index("תחילת ההתוועדות") < text.index("סוף ההתוועדות"), text[:200])
        go(p, "likutei-sichos", 500)
        check("no volume is empty", p.evaluate("(v => v.length > 5 && v.every(x => x.querySelector('.row')))([...document.querySelectorAll('.contents .vol')])"), p.inner_text(".contents")[:200])
        go(p, "ayin-beis", 500)
        check("no abbreviations of the printed indexes", not re.search("ש״פ|מטו״מ|דחה״ש|לש״ש", p.text_content(".contents")))
        check("no errors", not log["errors"], log["errors"][:3])


def slips():
    """Small faults of listening found by the sixth inspection"""
    with site("small") as (p, log):
        go(p, "", 400)
        wide = p.evaluate("""(async () => { const names = Object.values(OtzarApp.BOOT.shelves).map(s => s[1]).concat('י״ט כסלו תשס״ט, מלוה מלכה עם אורחים מארץ הקודש ומחוץ לארץ');
            const out = []; for (const n of names) { OtzarApp.toast('השיעורים כאן הסתיימו', '<button type="button">הבא: ' + n + '</button>'); const a = toast.getBoundingClientRect(), b = toast.querySelector('button').getBoundingClientRect(); if (b.left < a.left || b.right > a.right || a.left < 0 || a.right > innerWidth) out.push(n); } return out; })()""")
        check("the message at the end of the lessons stays inside a small phone", not wide, wide[:3])
        p.evaluate("localStorage.setItem('reb_yoel_progress_v1', '{}')")
        go(p, "tanya/2lqzyqo", 400)
        first = p.evaluate("[...document.querySelectorAll('[data-track]')].map(x => x.dataset.track)")
        half, short = first[1], first[2]
        p.evaluate(f"(() => {{ const w = Math.floor(Date.now() / 1000); localStorage.setItem('reb_yoel_progress_v1', JSON.stringify({{ '{half}': {{ t: 300, d: 600, w }}, '{short}': {{ t: 3, d: 600, w }} }})); localStorage.setItem('reb_yoel_history_v1', JSON.stringify(['{short}', '{half}'])); }})()")
        go(p, "", 300)
        check("a tap of three seconds does not hide the lesson that was half heard", until(p, "!!document.querySelector('#homeResume *')", 5) and "נשארו" in p.inner_text("#homeResume") and p.evaluate(f"document.querySelector('#homeResume').innerHTML.includes('{half}')"), p.inner_html("#homeResume")[:300])
    with site("phone") as (p, log):
        held = []
        p.route("**/js/app.js*", lambda route: held.append(route))
        p.goto(BASE + "tanya/2lqzyqo", wait_until="commit")
        p.wait_for_selector(".play-big")
        p.click(".play-big", no_wait_after=True)
        check("a press before the site is ready is answered", until(p, "document.querySelector('.play-big').matches('.busy')", 2))
        p.wait_for_timeout(200)
        for route in held:
            route.continue_()
        check("and is not lost", until(p, "!!window.OtzarPlayer?.current()", 8), p.url)
    with site("desktop") as (p, log):
        go(p, "tanya/2lqzyqo", 400)
        p.click(".play-big")
        playing(p)
        p.click("#player [data-act=next]")
        playing(p)
        at = p.evaluate("OtzarPlayer.state.index")
        p.keyboard.press("Space")
        room = p.evaluate("(() => { const q = s => document.querySelector(s).getBoundingClientRect(), b = q('#player'), t = q('#player [data-act=toggle]'), k = q('.bar-mid .seek'), l = q('.volume input'), n = q('#player [data-act=queue]'); return [t.top - b.top, b.bottom - k.bottom, Math.max(n.left - l.right, l.left - n.right)]; })()")
        check("the bar: the play button does not touch its upper edge, and the loudness does not touch the list button", room[0] >= 8 and abs(room[0] - room[1]) <= 4 and room[2] >= 4, room)
        check("after a press on next with the mouse, space pauses", until(p, "OtzarPlayer.state.status === 'paused'", 3) and p.evaluate("OtzarPlayer.state.index") == at, p.evaluate(STATE))
        check("no errors", not log["errors"], log["errors"][:3])


def large_text():
    """Text at double size: names stay readable and nothing runs out of the screen"""
    for device, size in [("phone", None), ("tablet", None), ("tablet", {"width": 1180, "height": 820})]:
        with site(device) as (p, _):
            if size:
                p.set_viewport_size(size)
            p.add_init_script("new MutationObserver(() => { if (document.documentElement) document.documentElement.style.fontSize = '200%'; }).observe(document, { childList: true })")
            bad = []
            for path in ["", "library", "melukat?open=3", "farbrengens?open=2", "parsha", "moadim", "nigunim", "tanya/series", "tanya"]:
                go(p, path, 250)
                bad += [f"/{path}: {x}" for x in p.evaluate(LARGE)]
            p.locator(".chapter").first.click()
            p.wait_for_timeout(250)
            p.click(".play-big")
            playing(p)
            bad += [f"chapter: {x}" for x in p.evaluate(LARGE)]
            go(p, "search?q=" + urllib.request.quote("באתי לגני"), 400)
            bad += p.evaluate("""() => { const e = document.querySelector('.search-box input'), c = getComputedStyle(e), room = e.offsetWidth - 4 - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), pen = document.createElement('canvas').getContext('2d');
              pen.font = c.font; return pen.measureText(e.value).width > room ? ['the question does not fit in the search box'] : []; }""")
            p.click(".mini-open")
            p.wait_for_timeout(200)
            bad += [f"player: {x}" for x in p.evaluate(LARGE)]
            p.click("#fullNext")
            p.wait_for_timeout(200)
            bad += [f"queue: {x}" for x in p.evaluate(LARGE)] + p.evaluate("[...document.querySelectorAll('#sheet .row')].filter(r => r.offsetHeight > 330).map(r => 'queue: a row ' + r.offsetHeight + ' high').slice(0, 2)")
            check(f"double text size, {p.evaluate('innerWidth')} wide", not bad, bad[:6])


LARGE = """() => { const root = parseFloat(getComputedStyle(document.documentElement).fontSize), out = root === 32 ? [] : ['text is not large'], W = innerWidth, top = document.querySelector('dialog[open]') || document.body;
  if (document.documentElement.scrollWidth > W || top.scrollWidth > top.clientWidth + 1) out.push('sideways ' + document.documentElement.scrollWidth);
  for (const e of top.querySelectorAll('.tile > span:last-child, .row-text, #tabs span, .brand span, .card > b, h1, h2')) { if (!e.checkVisibility() || e.closest('.sr') || !e.innerText.trim()) continue;
    const r = e.getBoundingClientRect(), box = e.closest('.tile, #player')?.getBoundingClientRect() || { left: 0 }, name = e.innerText.slice(0, 20);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') out.push('cut ' + name);
    if (e.matches('.row-text') && r.width < 3.4 * root) out.push('narrow ' + name);
    if (!e.closest('.shelf') && r.left < box.left - 2) out.push('outside ' + name); }
  for (const e of top.querySelectorAll('.cover b, .cover i')) { if (!e.checkVisibility()) continue; const r = e.getBoundingClientRect(), c = e.closest('.cover').getBoundingClientRect(); if (r.top < c.top || r.bottom > c.bottom || r.left < c.left || r.right > c.right) out.push('outside its cover: ' + e.textContent); }
  for (const e of document.querySelectorAll('#tabs span')) if (W < 900 && parseFloat(getComputedStyle(e).fontSize) < 20) out.push('small name in the menu ' + e.textContent);
  return [...new Set(out)]; }"""


def details(p):
    """Small things the examiners found"""
    go(p, "farbrengens")
    gap = p.evaluate("document.querySelector('.contents').getBoundingClientRect().top - document.querySelector('.shelf-head').getBoundingClientRect().bottom")
    check("the list of months stands apart from the header, under a heading", gap >= 20 and "לפי חודש" in p.inner_text(".contents h2 >> nth=0"), gap)
    go(p, "more")
    tab = p.locator("#tabs a.on")
    check("the page עוד is a marked tab with a visible name", tab.inner_text().strip() == "עוד" and tab.locator("span").bounding_box()["height"] > 10)
    check("groups of choices have names", p.evaluate("[...document.querySelectorAll('main [role=group]')].every(g => g.getAttribute('aria-label'))"))
    go(p, "nigunim")
    p.locator(".dots").first.click()
    p.wait_for_timeout(200)
    check("the options sheet has a name", p.evaluate("!!document.getElementById(sheet.getAttribute('aria-labelledby'))?.innerText"))
    p.go_back()
    p.wait_for_timeout(200)
    p.locator(".lessons .row-main").first.click()
    playing(p)
    p.keyboard.press("Tab")
    p.locator(".mini-open").focus()
    check("the focus ring of the player bar is drawn inside it", p.evaluate("(() => { const c = getComputedStyle(document.querySelector('.mini-open')); return c.outlineStyle === 'solid' && parseFloat(c.outlineOffset) < 0; })()"))


def look():
    """Contrast, text size, touch size, names for screen readers and sideways scrolling, on four screens"""
    with site("phone") as (p, _):
        go(p, "more")
        p.evaluate("""page.insertAdjacentHTML('beforeend', '<h1>x</h1><p style="color:#bbb">x</p><button style="width:20px;height:20px"></button><i style="font-size:10px">x</i><div style="width:900px">x</div>')""")
        found = " ".join(p.evaluate(AUDIT))
        details(p)
        check("the audit itself finds planted faults", all(x in found for x in ["contrast", "small text", "small target", "no name", "sideways", "h1"]), found)
    for device, scheme in [("phone", "light"), ("small", "dark"), ("tablet", "light"), ("desktop", "dark")]:
        with site(device, scheme) as (p, _):
            bad = []
            for path in ["", "library", "tanya", "tanya/series", "melukat?open=3", "samech-vov", "topics", "farbrengens?open=0", "nigunim", "search?q=tanya", "more", "feedback", "send", "about"]:
                go(p, path, 250)
                bad += [f"/{path}: {x}" for x in p.evaluate(AUDIT) + p.evaluate(ROWS)]
            go(p, "tanya")
            p.locator(".chapter").first.click()
            p.wait_for_timeout(250)
            p.click(".play-big")
            playing(p)
            p.evaluate("for (const d of document.querySelectorAll('.takes details')) d.open = true")
            bad += [f"chapter: {x}" for x in p.evaluate(AUDIT) + p.evaluate(ROWS)]
            p.click(".mini-open")
            p.wait_for_timeout(200)
            bad += [f"player: {x}" for x in p.evaluate(AUDIT)]
            check(f"{device}, {scheme}", not bad, bad[:6])
    with site("phone") as (p, _):
        go(p, "", 300)
        check("the frame around a card reached by keyboard is not cut off", p.evaluate("Math.min(...[...document.querySelectorAll('.shelf')].map(s => s.querySelector('.card').getBoundingClientRect().top - s.getBoundingClientRect().top))") >= 5)
        go(p, "tanya/1opulek", 250)
        p.evaluate("document.documentElement.style.fontSize = '130%'; document.querySelectorAll('main details').forEach(d => { d.open = true; })")
        broken = p.evaluate("""[...document.querySelectorAll('main small .nb')].filter(e => e.offsetHeight > 1.9 * parseFloat(getComputedStyle(e).fontSize)).map(e => e.innerText)""")
        check("a line never breaks inside a short detail or after its dot", p.locator("main small .nb").count() > 10 and not broken, broken[:5])
    large_text()


class Copy:
    """A copy of the site with a server of its own, where a new version can be published in the middle of a visit"""
    def __init__(self):
        self.root = tempfile.mkdtemp()
        for name in ["api", "assets", "data", "js", "scripts", "config.js", "index.html", "manifest.webmanifest", "styles.css", "sw.js", "vercel.json"]:
            source, target = os.path.join(ROOT, name), os.path.join(self.root, name)
            shutil.copytree(source, target, ignore=shutil.ignore_patterns("chunks", "more")) if os.path.isdir(source) else shutil.copy(source, target)
        os.mkdir(os.path.join(self.root, "data", "more"))
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.base, self.server = f"http://127.0.0.1:{self.port}/", None
        self.start()
    def start(self):
        self.server = subprocess.Popen(["node", os.path.join(self.root, "scripts", "serve.js"), str(self.port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            with contextlib.suppress(OSError):
                return urllib.request.urlopen(self.base + "styles.css").read()
            time.sleep(0.1)
    def stop(self):
        self.server.terminate()
        self.server.wait()
    def edit(self, file, old, new):
        path = os.path.join(self.root, file)
        text = open(path, encoding="utf-8").read()
        assert old in text, (file, old)
        open(path, "w", encoding="utf-8").write(text.replace(old, new, 1))
    def publish(self):
        subprocess.run(["node", "-e", "const f = require('fs').readFileSync('data/boot.js', 'utf8'), { v, files, ...boot } = JSON.parse(f.slice(f.indexOf('{'), -1)); require('./scripts/build_views.js').stamp(boot)"], cwd=self.root, check=True)
        self.stop()
        self.start()
KEPT = "caches.keys().then(names => Promise.all(names.map(n => caches.open(n).then(c => c.keys()).then(k => k.map(r => n + ' ' + r.url.slice(location.origin.length)))))).then(l => l.flat().sort())"
def updates():
    """A new version: only what changed is downloaded, nothing stops playing, the previous site gives way"""
    copy = Copy()
    try:
        with site("phone", workers="allow") as (p, log):
            p.goto(copy.base + "tanya")
            check("the lists of a first visit are kept", until(p, f"{KEPT}.then(k => k.some(x => x.includes('books/tanya')) && k.some(x => x.includes('index.html')))"))
            p.goto(copy.base + "melukat")
            until(p, f"{KEPT}.then(k => k.some(x => x.includes('books/melukat')))")
            before = p.evaluate(KEPT)
            p.route("**/api/stream*", lambda route: route.fulfill(status=302, headers={"location": copy.base + "fake.wav?d=600"}))
            lesson = p.evaluate("OtzarApp.data('books/melukat').l[0][1][0][2]")
            p.evaluate("id => { window.mark = 1; OtzarPlayer.play([{ id, title: 'שיעור', sub: '', cover: 'wine', coverName: 'מלוקט', coverPart: '', slug: 'melukat', d: 600, parts: [['uhttp://x/', 600, id]] }], 0); }", lesson)
            check("a lesson plays", playing(p), p.evaluate(STATE))
            copy.edit("data/books/tanya.js", "דף השער והקדמה", "דף השער המתוקן")
            copy.publish()
            p.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
            fresh = until(p, f"{KEPT}.then(k => k.filter(x => x.includes('data/boot.js')).length === 1 && !k.includes({json.dumps(next(x for x in before if 'data/boot.js' in x))}))")
            after = p.evaluate(KEPT)
            changed = sorted(re.sub(r".*/|\?.*", "", x) for x in after if x not in before and "?v=" in x)
            check("a correction in one book downloads that book and the start file only", fresh and changed == ["boot.js", "tanya.js"] and all(x in after for x in before if not re.search("boot|tanya|index", x)), changed)
            p.click("[data-tab=library]")
            p.wait_for_timeout(500)
            check("while a lesson plays the page is not reloaded", p.evaluate("window.mark === 1 && OtzarPlayer.state.status === 'playing'") and p.url.endswith("/library"), p.evaluate(STATE))
            p.evaluate("OtzarPlayer.pause()")
            until(p, "OtzarPlayer.state.status === 'paused'")
            with p.expect_navigation():
                p.click("main a[data-go='tanya']")
            p.wait_for_timeout(500)
            check("the next move after it opens the new version", "דף השער המתוקן" in p.inner_text("main") and p.evaluate("window.mark") is None and p.url.endswith("/tanya"), p.url)
            check("the lesson waits in the player as before", until(p, f"OtzarPlayer.current()?.id === {json.dumps(lesson)} && OtzarPlayer.state.status === 'paused'"), p.evaluate(STATE))
            p.click("[data-tab=library]")
            p.wait_for_timeout(500)
            p.evaluate("window.mark = 2")
            p.click("main a[data-go='melukat']")
            p.wait_for_timeout(500)
            check("and only once", p.evaluate("window.mark") == 2)
            # a page left open, on a phone whose worker was not updated yet
            copy.edit("data/old.js", '"moved":{', '"moved":{"tanya/renamed":"melukat"},"was":{')
            copy.edit("data/books/nigunim.js", '"s":[[', '"s":[[ ')
            copy.publish()
            p.evaluate("sessionStorage.clear()")
            with p.expect_navigation():
                p.evaluate("void setTimeout(() => OtzarApp.go('nigunim'))")
            for _ in range(50):                               # the page moves first and is loaded anew a moment later
                try:
                    if p.evaluate("window.mark === undefined && !!document.querySelector('h1')?.innerText.includes('ניגונים')"):
                        break
                except Exception as error:
                    if "context was destroyed" not in str(error):
                        raise
                p.wait_for_timeout(100)
            check("a list that is newer than the page brings the new version", p.evaluate("window.mark") is None and "ניגונים" in p.inner_text("h1"), p.url)
            check("an address that moved leads to the new one", urllib.request.urlopen(copy.base + "tanya/renamed").url == copy.base + "melukat")
            # a server that takes the call and never answers
            until(p, f"{KEPT}.then(k => k.some(x => x.includes('books/nigunim')))")
            copy.stop()
            with socket.socket() as silent:
                silent.bind(("127.0.0.1", copy.port))
                silent.listen(50)
                for path, sign in [("", ".tiles"), ("tanya", ".chapter")]:
                    began = time.time()
                    p.goto(copy.base + path, wait_until="commit")
                    check(f"/{path} opens from the phone when the signal hardly works", until(p, f"!!document.querySelector('{sign}')") and time.time() - began < 6 and p.url == copy.base + path, (round(time.time() - began, 1), p.url))
                p.evaluate("OtzarApp.go('samech-vov')")
                check("a list that is not on the phone: an explanation and a button", until(p, "document.querySelector('[data-act=again]')", 20))
            copy.start()
            p.click("[data-act=again]")
            check("and it opens when the signal returns", until(p, "document.querySelector('main h1').textContent.includes('תרס״ו')"), p.inner_text("h1"))
        # a phone that still has the worker and the storage of the previous site
        new = open(os.path.join(copy.root, "sw.js"), encoding="utf-8").read()
        old = subprocess.run(["git", "show", "30e4fe7:sw.js"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout
        with site("phone", workers="allow") as (p, log):
            open(os.path.join(copy.root, "sw.js"), "w", encoding="utf-8").write(old)
            p.goto(copy.base)
            until(p, "navigator.serviceWorker.controller && caches.keys().then(names => names.includes('otzar-rebyoel-2fa60ecff8'))")
            open(os.path.join(copy.root, "sw.js"), "w", encoding="utf-8").write(new)
            p.reload()
            check("a phone with the previous site moves to the new one", bool(old) and until(p, f"{KEPT}.then(k => k.length > 10 && k.every(x => x.startsWith('otzar-files ')))"), p.evaluate(KEPT)[:3])
            p.context.set_offline(True)
            p.reload()
            check("and the new site opens there without a connection", until(p, "!!document.querySelector('.tiles')"))
    finally:
        copy.stop()
        shutil.rmtree(copy.root, ignore_errors=True)
def offline():
    """The offline worker, and a copy opened straight from the computer (file://)"""
    with site("phone", workers="allow") as (p, log):
        go(p, "tanya")
        until(p, f"{KEPT}.then(k => k.some(x => x.includes('books/tanya')))")
        go(p, "", 800)
        p.context.set_offline(True)
        p.reload()
        p.wait_for_timeout(700)
        check("home opens without a connection", p.locator(".tiles").count() == 1, p.url)
        p.goto(BASE + "tanya")
        p.wait_for_timeout(900)
        check("a book that was opened before opens without a connection", p.locator(".chapter").count() > 40, p.url)
    with site("desktop") as (p, log):
        p.goto("file:///" + ROOT.replace("\\", "/") + "/index.html")
        p.wait_for_timeout(500)
        check("file://: one home page, with links that work there", p.locator(".home").count() == 1 and p.get_attribute(".tiles a", "href") == "#/tanya", p.get_attribute(".tiles a", "href"))
        p.click(".tiles a >> nth=0")
        p.wait_for_timeout(500)
        p.locator(".chapter").nth(1).click()
        p.wait_for_timeout(400)
        check("file://: a chapter opens", "פרק ב" in p.inner_text("h1") and "#/tanya/" in p.url, p.url)
        p.reload()
        p.wait_for_timeout(500)
        check("file://: reload stays on the page", "פרק ב" in p.inner_text("h1"))
        p.go_back()
        p.wait_for_timeout(400)
        check("file://: Back works", p.locator(".chapter").count() > 40)


PARTS = {f.__name__: f for f in (data, pages, links, search, player, taps, faults, video, desktop, found, slips, look, offline, updates)}

if __name__ == "__main__":
    chosen, bad = [a for a in sys.argv[1:] if a in PARTS], []
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    BASE = f"http://127.0.0.1:{port}/"
    server = subprocess.Popen(["node", os.path.join(ROOT, "scripts", "serve.js"), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            with contextlib.suppress(OSError):
                urllib.request.urlopen(BASE + "robots.txt")
                break
            time.sleep(0.1)
        with chrome("--autoplay-policy=no-user-gesture-required") as BROWSER:
            for name in chosen or PARTS:
                before, began = failures, time.time()
                print(f"\n== {name}: {PARTS[name].__doc__.strip()}")
                if not BROWSER.is_connected():             # never started a second time
                    print("FAIL  not checked: Chrome closed during the run")
                    bad.append(name)
                    continue
                try:
                    PARTS[name]()
                except Exception:
                    traceback.print_exc(file=sys.stdout)
                    failures += 1
                if failures > before:
                    bad.append(name)
                print(f"({name}: {time.time() - began:.0f} seconds)")
    finally:
        server.terminate()
    print("\n" + (f"FAILED: {', '.join(bad)}" if bad else "ALL CHECKS PASSED"))
    sys.exit(1 if bad else 0)
