"""Automatic checks before every commit. Run:  python scripts/verify_site.py          (all parts, at the same time, about a minute)
                                        python scripts/verify_site.py data player    (only these parts)
Needs Node.js, Google Chrome and `pip install playwright`. Uses no internet: recordings are replaced by silence.
Must end with ALL CHECKS PASSED and exit code 0."""
import contextlib, json, os, re, shutil, socket, subprocess, sys, tempfile, time, urllib.request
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
        p.go_back()
        check("no errors", not log["errors"], log["errors"][:3])
    with site("phone") as (p, log):
        go(p, "", 900)
        fonts = [u.split("/")[-1] for u in log["requests"] if "woff2" in u]
        check("a Hebrew page does not download the Latin letters", len(fonts) >= 3 and not [f for f in fonts if "latin" in f], fonts)
    html = urllib.request.urlopen(BASE + "s/ha_3205").read().decode()
    check("a shared link shows the lesson's name", 'og:title" content="מושגים בחסידות, יהודי' in html and "<main" in html and "יהודי" in html.split("<main")[1], re.findall(r'og:title" content="[^"]*', html))
    check("its preview has the book, a picture and an address of its own", "/assets/covers/topics.png" in html and 'og:url" content="https://otzar-reb-yoel.vercel.app/s/ha_3205"' in html and '"AudioObject"' in html and '"BreadcrumbList"' in html)
    html = urllib.request.urlopen(BASE).read().decode()
    check("home arrives with its content", html.count('class="home"') == 1 and "<h1" in html and 'href="/tanya"' in html and 'href="/library"' in html)
    html = urllib.request.urlopen(BASE + "library").read().decode()
    check("other pages arrive without the home page", 'class="home"' not in html and html.count("<h1") == 1)
    html = urllib.request.urlopen(BASE + "tanya").read().decode()
    check("search engines get the chapter list", html.count('href="/tanya/') > 50 and 'canonical" href="https://otzar-reb-yoel.vercel.app/tanya"' in html)
    for path, code in [("nothing-here", 404), ("data/none.js", 404), ("tanya/zzzz", 404), ("tanya/series/zzzz", 404), ("tanya/series", 200)]:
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
    def node(script):
        r = subprocess.run(["node", "-e", script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        return json.loads(r.stdout) if r.returncode == 0 else r.stderr[-400:]
    got = node("""let forwarded = 0; global.fetch = async () => { forwarded++; return { ok: true }; };
        const form = require('./api/feedback.js'), post = async (text, seconds, ip) => { const res = { setHeader() {}, end() {} };
          await form({ method: 'POST', headers: { host: 'x', origin: 'https://x', 'x-forwarded-for': ip }, body: { kind: 'feedback', text, seconds } }, res); return res.statusCode; };
        (async () => { const out = [await post('quick message', 1, '1'), await post('no time at all', undefined, '1'), await post('the same text', 9, '1'), await post('the same text', 9, '2')];
          for (let i = 0; i < 200; i++) await post('message ' + i, 9, '3'); out.push(await post('one more', 9, '3'), await post('from another phone', 9, '4'), forwarded); console.log(JSON.stringify(out)); })();""")
    check("the form cannot be flooded, and one flood does not stop others", got == [429, 429, 200, 200, 429, 200, 7], got)
    got = node("""const { readFileSync } = require('fs'), page = require('./api/page.js'), titles = {}, about = {}; let bad = 0;
        const rows = [...readFileSync('sitemap.xml', 'utf8').matchAll(/<loc>https:\\/\\/[^/]+\\/([^<]*)<\\/loc><lastmod>\\d{4}-\\d\\d-\\d\\d</g)].map(m => m[1]);
        for (const path of rows.filter(Boolean)) { const res = { setHeader() {}, end(b) { this.body = b; } }; page({ url: '/' + path, query: { path } }, res); bad += res.statusCode !== 200;
          for (const [list, pattern] of [[titles, /<title>([^<]*)/], [about, /name="description" content="([^"]*)/]]) { const t = pattern.exec(res.body)[1]; list[t] = (list[t] || 0) + 1; } }
        const twice = o => Object.keys(o).filter(k => o[k] > 1); console.log(JSON.stringify([rows.length, bad, rows.includes('library'), twice(titles), twice(about).length]));""")
    check("every page in the sitemap opens and has a name of its own", got[0] > 1000 and got[1:4] == [0, True, []] and got[4] < 10, got)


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
        check("clear sound keeps playing", playing(p) and "/api/stream" in p.evaluate("audio.src"), p.evaluate("audio.src"))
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
                p.evaluate("OtzarApp.go('nigunim')")
            p.wait_for_timeout(500)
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


PARTS = {f.__name__: f for f in (data, pages, links, player, look, offline, updates)}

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
