"""Automatic checks before every commit. Run:  python scripts/verify_site.py          (all parts, at the same time, about a minute)
                                        python scripts/verify_site.py data player    (only these parts)
Needs Node.js, Google Chrome and `pip install playwright`. Uses no internet: recordings are replaced by silence.
Must end with ALL CHECKS PASSED and exit code 0."""
import contextlib, json, os, re, socket, subprocess, sys, tempfile, time, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("VERIFY_PORT", "0"))
BASE = f"http://127.0.0.1:{PORT}/"
DEVICES = {"phone": (390, 844, True), "small": (360, 640, True), "tablet": (820, 1180, True), "desktop": (1440, 900, False)}
failures = 0


def check(name, ok, detail=""):
    global failures
    failures += not ok
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   -> {detail}"))


# ---------------------------------------------------------------- browser
@contextlib.contextmanager
def site(device="phone", scheme="light", offline_copy=False, workers="block"):
    from playwright.sync_api import sync_playwright
    w, h, touch = DEVICES[device]
    log = {"errors": [], "requests": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, color_scheme=scheme, locale="he-IL", service_workers=workers, timezone_id="America/New_York")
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
            browser.close()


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
    check("25 shelves, all in the library", len(books) == 25 and sorted(books) == sorted(s for g in boot["groups"] for s in g[1]), len(books))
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
    empty = [(s, u[1]) for s, b in books.items() for u in b["u"] if not u[4] and not u[5]]
    check("no empty folders", not empty, empty[:5])
    unnamed = [(s, u[0]) for s, b in books.items() if len(b["u"]) > 1 for u in b["u"] if not u[1].strip()]
    check("every folder has a name", not unnamed, unnamed[:5])
    names = [(s, x) for s, b in books.items() for x in [u[1] for u in b["u"]] + [v[0] for v in b["v"]] + [c[1] for c in b["c"]] if re.search(r"[A-Za-z]{3,}|\.mp3|_|\b5[67]\d\d\b|[Dd]rive|R2|צד [אב]", x)]
    check("folder names are plain Hebrew, without codes or sources", not names, names[:12])
    pdf = [i["id"] for i in items if i.get("f") == ["pdf"]]
    check("PDFs stay hidden", not pdf, pdf[:3])
    local = [f for d, _, fs in os.walk(ROOT) if ".git" not in d and "raw_cache" not in d and "dist" not in d for f in fs if re.search(r"\.(mp3|m4a|wav|mp4|pdf|wma|ogg)$", f, re.I)]
    check("no recordings or PDFs in the project", not local, local[:3])

    def titles(slug, vol=None):
        b = books[slug]
        units = [(b["u"][i][7], v, b["u"][i][1], b["u"][i][3]) for v, (_, l) in enumerate(b["v"]) for i in l] + [(p, v, t, n) for v, rows in b["e"] for p, t, _, n in rows]
        return [(t, n) for _, v, t, n in sorted(units, key=lambda x: (x[1], x[0])) if vol is None or v == vol]

    tan = [t for t, _ in titles("tanya")]
    chapters = [t for t in tan if re.match(r"^פרק [א-ת״׳]+$", t)]
    check("Tanya: chapters 1 to 53 in order", len(chapters) == 53 and chapters[0].startswith("פרק א") and chapters[-1] == "פרק נ״ג", (len(chapters), chapters[:3], chapters[-2:]))
    check("Tanya: title page first, no range folders", tan[0] == "דף השער והקדמה" and not [t for t in tan if re.match(r"^פרקים [א-ת]", t) and t != "פרקים שונים"], tan[:3])
    sv = titles("samech-vov")
    num = [t for t, n in sv if n]
    at = lambda s: next((i for i, t in enumerate(num) if t.startswith(s)), -1)
    check("5666: 61 printed maamarim, last is השלמת הדרוש", len(num) == 61 and "השלמת הדרוש" in num[-1], (len(num), num[-1:]))
    check("5666: printed order", 0 <= at("החודש הזה") < at("כי עמך מקור") < at("אז ישיר"), [at("החודש הזה"), at("כי עמך מקור"), at("אז ישיר")])
    ab = [t for t, n in titles("ayin-beis") if n]
    check("5672: 56 printed maamarim, first is בשעה שהקדימו", len(ab) == 56 and ab[0].startswith("בשעה שהקדימו"), (len(ab), ab[:1]))
    vols = [v[0] for v in books["melukat"]["v"]]
    check("Melukat: volumes 1 to 6 in order", vols[:6] == [f"מלוקט {c}׳" for c in "אבגדהו"], vols)
    check("Melukat: at least 125 maamarim with recordings", sum(len(v[1]) for v in books["melukat"]["v"][:6]) >= 125)
    check("Kuntres Inyana has its 21 sections", len(titles("inyana")) >= 21 or len(books["inyana"]["u"]) == 1, len(titles("inyana")))
    size = lambda f: os.path.getsize(os.path.join(ROOT, f)) // 1024
    check("the first visit stays light", size("data/boot.js") < 20 and size("js/app.js") + size("js/views.js") + size("js/player.js") + size("styles.css") < 160, [size("data/boot.js"), size("js/app.js")])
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
        go(p, "samech-vov")
        before = p.locator(".row").count()
        p.click("[data-act=gaps]")
        p.wait_for_timeout(300)
        check("maamarim without a recording appear only when asked for", p.locator(".row.none").count() > 5 and p.locator(".row").count() > before)
        for q, want in [("תניא לב", "פרק ל״ב"), ("basi legani", "באתי לגני"), ('לקו"ש חלק ו', "חלק ו"), ('י"ט כסלו', "י״ט כסלו"), (",bht", "תניא"), ("ניגון", "ניגונים"), ("שיעור של ר' יואל כהן על גאולה", "גאול")]:
            go(p, "search?q=" + urllib.request.quote(q), 500)
            check(f"search: {q}", want in p.inner_text("#found .rows"), p.inner_text("#found")[:80])
        go(p, "search?q=" + urllib.request.quote("קשקשתא בלבלתא"), 400)
        check("a search without results helps", p.locator("#found .empty").count() == 1)
        print("Console/Page errors:", len(log["errors"]))
        check("no errors", not log["errors"], log["errors"][:3])


def links():
    """Old addresses, shared links and link previews"""
    with site("phone") as (p, log):
        old = '?cat=ספרים&r=כ"ק אדמו"ר&b=ספר המאמרים מלוקט'
        for path, want in [("?shiur=ha_3205&t=30", "/topics/"), ("share?shiur=ha_3205", "/topics/"), ("s/ha_3205?t=60", "/topics/"), ("basi5727", "/maamarim/"), ("?go=tanya", "/tanya"), ("?view=catalog&q=tanya&lang=yi", "/search?q=tanya&lang=yi"),
                           ("?view=saved", "/my"), ("?view=feedback", "/feedback"), ("?view=submitArchive", "/send"), ("?view=portals", "/more"), (old, "/melukat"), ("tanya/old-name", "/tanya")]:
            go(p, path, 500)
            check(f"old link {path[:34]}", want in p.url, p.url)
        go(p, "s/ha_3205?t=60", 600)
        a = p.evaluate(STATE)
        check("a shared lesson opens ready at its minute, silent until tapped", a["id"] == "ha_3205" and a["t"] == 60 and a["s"] == "paused" and p.evaluate("full.open"), a)
        p.go_back()
        check("no errors", not log["errors"], log["errors"][:3])
    html = urllib.request.urlopen(BASE + "s/ha_3205").read().decode()
    check("a shared link shows the lesson's name", 'og:title" content="יהודי' in html and "<main" in html and "יהודי" in html.split("<main")[1], re.findall(r'og:title" content="[^"]*', html))
    html = urllib.request.urlopen(BASE + "tanya").read().decode()
    check("search engines get the chapter list", html.count('href="/tanya/') > 50 and 'canonical" href="https://otzar-reb-yoel.vercel.app/tanya"' in html)
    for path, code in [("nothing-here", 404), ("data/none.js", 404)]:
        try:
            got = urllib.request.urlopen(BASE + path).status
        except urllib.error.HTTPError as e:
            got = e.code
        check(f"/{path} answers {code}", got == code, got)

    def post(body, origin):
        r = urllib.request.Request(BASE + "api/feedback", json.dumps(body).encode(), {"Content-Type": "application/json", **({"Origin": origin} if origin else {})})
        try:
            return urllib.request.urlopen(r).status
        except urllib.error.HTTPError as e:
            return e.code
    me = BASE.rstrip("/")
    check("the form refuses other sites, empty messages and robots", [post({"kind": "feedback", "text": "שלום"}, "https://example.com"), post({"kind": "feedback", "text": " "}, me), post({"kind": "feedback", "text": "x" * 9, "website": "x"}, me)] == [403, 400, 200])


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
        go(p, "derech-mitzvosecha")
        unit, at_set, at = p.evaluate("(() => { const b = OtzarApp.data('books/derech-mitzvosecha'); for (const u of b.u) for (const s of u[4]) { const at = b.s[s][2].findIndex(l => b.l[l][1].length > 1); if (at >= 0) return [u[0], s, at]; } })()")
        go(p, f"derech-mitzvosecha/{unit}")
        p.evaluate("s => { const d = document.querySelector(`li [data-play-set='${s}']`).closest('details'); if (d) d.open = true; }", at_set)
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
        check("lock screen shows the lesson", p.evaluate("navigator.mediaSession.metadata.title") == a["title"])
        p.click(".mini-open")
        p.click("[data-act=clear-sound]")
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
        p.locator("[data-play-set]").first.click()
        p.evaluate("OtzarPlayer.play(OtzarPlayer.state.queue, OtzarPlayer.state.queue.length - 1)")
        check("and in the full player the next one waits under the buttons", p.evaluate("document.getElementById('fullNext').dataset.playUnit") is not None and "להמשיך אל" in p.evaluate("document.getElementById('fullNext').textContent"))


def taps():
    """Listening on an iPhone's rules: the first tap plays, messages are seen, two tabs do not harm each other"""
    with site("phone") as (p, log):
        p.add_init_script(TAP_ONLY)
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
        go(p, "tanya", 500)
        units = p.evaluate("(() => { const b = OtzarApp.data('books/tanya'); return b.u.filter(u => u[4].length > 1 && b.s[u[4][0]][2].length > 3).map(u => [u[0], u[4][0], u[4][1]]) })()")
        unit, main, second = units[0]
        go(p, f"tanya/{unit}", 500)
        check("the big button of a new chapter only plays", "להמשיך" not in p.inner_text(".play-big"))
        p.locator(f"[data-play-set='{main}'][data-at='1']").click()
        playing(p)
        p.evaluate("OtzarPlayer.seek(200)")
        p.wait_for_timeout(600)
        p.click("#player [data-act=toggle]")
        kept = p.evaluate(STATE)["id"]
        go(p, f"tanya/{unit}", 500)
        check("the big button says where it goes on, and that row is marked", p.inner_text(".play-big").strip() == "להמשיך משיעור 2" and p.locator(".row.here").count() == 1, p.inner_text(".play-big"))
        p.click(".play-big")
        check("and goes on there", playing(p) and p.evaluate(STATE)["id"] == kept and p.evaluate(STATE)["t"] >= 199, p.evaluate(STATE))
        other = p.context.new_page()
        other.add_init_script(TAP_ONLY)
        other.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE) and "/api/stream" not in route.request.url else route.fulfill(status=302, headers={"location": BASE + "fake.wav?d=600"}))
        other.goto(BASE + f"tanya/{unit}")
        other.wait_for_timeout(500)
        other.locator(f"[data-play-set='{main}'][data-at='2']").click()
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
        go(p, "derech-mitzvosecha", 400)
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
        p.add_init_script("""{ const Real = AudioContext; window.AudioContext = class extends Real { get state() { return 'interrupted'; } }; }""")
        go(p, "derech-mitzvosecha", 400)
        p.locator(".row .disc").first.click()
        playing(p)
        p.click(".mini-open")
        p.click("[data-act=clear-sound]")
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


def look():
    """Contrast, text size, touch size, names for screen readers and sideways scrolling, on four screens"""
    with site("phone") as (p, _):
        go(p, "more")
        p.evaluate("""page.insertAdjacentHTML('beforeend', '<h1>x</h1><p style="color:#bbb">x</p><button style="width:20px;height:20px"></button><i style="font-size:10px">x</i><div style="width:900px">x</div>')""")
        found = " ".join(p.evaluate(AUDIT))
        check("the audit itself finds planted faults", all(x in found for x in ["contrast", "small text", "small target", "no name", "sideways", "h1"]), found)
    for device, scheme in [("phone", "light"), ("small", "dark"), ("tablet", "light"), ("desktop", "dark")]:
        with site(device, scheme) as (p, _):
            bad = []
            for path in ["", "library", "tanya", "melukat?open=3", "samech-vov?all=1", "topics", "farbrengens?open=0", "nigunim", "search?q=tanya", "more", "feedback", "send", "about"]:
                go(p, path, 250)
                bad += [f"/{path}: {x}" for x in p.evaluate(AUDIT)]
            go(p, "tanya")
            p.locator(".chapter").first.click()
            p.wait_for_timeout(250)
            p.click(".play-big")
            playing(p)
            bad += [f"chapter: {x}" for x in p.evaluate(AUDIT)]
            p.click(".mini-open")
            p.wait_for_timeout(200)
            bad += [f"player: {x}" for x in p.evaluate(AUDIT)]
            check(f"{device}, {scheme}", not bad, bad[:6])


def offline():
    """The offline worker, and a copy opened straight from the computer (file://)"""
    with site("phone", workers="allow") as (p, log):
        go(p, "tanya", 1500)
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


PARTS = {f.__name__: f for f in (data, pages, links, player, taps, faults, video, look, offline)}

if __name__ == "__main__":
    chosen = [a for a in sys.argv[1:] if a in PARTS]
    if os.environ.get("VERIFY_PART"):
        PARTS[os.environ["VERIFY_PART"]]()
        sys.exit(1 if failures else 0)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen(["node", os.path.join(ROOT, "scripts", "serve.js"), str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    bad, tmp = [], tempfile.mkdtemp()
    try:
        for _ in range(50):
            with contextlib.suppress(OSError):
                urllib.request.urlopen(f"http://127.0.0.1:{port}/robots.txt")
                break
            time.sleep(0.1)
        waiting, runs = list(chosen or PARTS), {}
        while waiting or any(r.poll() is None for r in runs.values()):
            while waiting and sum(r.poll() is None for r in runs.values()) < 4:
                n = waiting.pop(0)
                runs[n] = subprocess.Popen([sys.executable, os.path.abspath(__file__)], env=dict(os.environ, VERIFY_PART=n, VERIFY_PORT=str(port), PYTHONIOENCODING="utf-8"), stdout=open(os.path.join(tmp, n), "wb"), stderr=subprocess.STDOUT)
            time.sleep(0.2)
        for name, run in runs.items():
            out = open(os.path.join(tmp, name), encoding="utf-8", errors="replace").read()
            print(f"\n== {name}: {PARTS[name].__doc__.strip()}\n{out.rstrip()}")
            if run.returncode:
                bad.append(name)
    finally:
        server.terminate()
    print("\n" + (f"FAILED: {', '.join(bad)}" if bad else "ALL CHECKS PASSED"))
    sys.exit(1 if bad else 0)
