"""The checks of the page /upload, with a storage server on this computer (rclone serve s3) in place of the real one.
   python scripts/verify_upload.py     needs rclone; starts Chrome once; nothing leaves this computer. About a minute."""
import contextlib, hashlib, json, os, shutil, socket, subprocess, sys, tempfile, time, urllib.error, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(__file__))
from browser import chrome

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RCLONE = shutil.which("rclone") or os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "rclone", "rclone.exe")
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
bad = []
def check(name, ok, seen=""):
    print("PASS " if ok else "FAIL ", name, "" if ok else f"  -> {str(seen)[:400]}", flush=True)
    bad.extend([] if ok else [name])
def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]
def up(url):
    for _ in range(80):
        try: return urllib.request.urlopen(url, timeout=2).status
        except urllib.error.HTTPError: return True
        except OSError: time.sleep(0.1)
    raise SystemExit(url + " did not start")

work = tempfile.mkdtemp(prefix="otzar_upload_")
def until(page, script, seconds=15):           # the rules of the page do not let wait_for_function in
    for _ in range(seconds * 10):
        if page.evaluate(script): return True
        page.wait_for_timeout(100)
    raise SystemExit(f"waited for {script}\n{page.inner_text('main')}")
store, disk, web, s3 = os.path.join(work, "store"), os.path.join(work, "disk", "הקלטות של ר' יואל"), port(), port()
os.makedirs(os.path.join(store, "incoming"))
os.makedirs(os.path.join(disk, "תרס''ה + עוד"))
FILES = {"תרס''ה + עוד/01 וכל העם (א) & 50%.mp3": 20_500_000, "תרס''ה + עוד/02.WAV": 9_000_000, "03 שלום.m4a": 70_000, "סרט.mp4": 5000, "ריק.mp3": 0, "Thumbs.db": 100}
for name, n in FILES.items():
    with open(os.path.join(disk, name), "wb") as f: f.write(os.urandom(n))
SITE, PASSWORD = f"http://127.0.0.1:{web}", "a test password " + os.urandom(6).hex()
env = {**os.environ, "UPLOAD_USER": "Moshe", "UPLOAD_PASSWORD": PASSWORD, "UPLOAD_LIMIT_GB": "0.03", "UPLOAD_ENDPOINT": f"http://127.0.0.1:{s3}", "UPLOAD_BUCKET": "incoming", "UPLOAD_KEY_ID": "testkey", "UPLOAD_SECRET": "testsecret"}
def ask(data, origin=SITE, cookie="", site=SITE):
    r = urllib.request.Request(site + "/api/upload", json.dumps(data).encode(), {"Content-Type": "application/json", **({"Origin": origin} if origin else {}), **({"Cookie": cookie} if cookie else {})})
    try: res = urllib.request.urlopen(r, timeout=30)
    except urllib.error.HTTPError as e: res = e
    return res.status, json.loads(res.read()), res.headers
digest = lambda f: hashlib.sha256(open(f, "rb").read()).hexdigest()
here = lambda name: os.path.join(store, "incoming", "Moshe", os.path.basename(disk), name)

started = []
try:
    started.append(subprocess.Popen([RCLONE, "serve", "s3", store, "--addr", f"127.0.0.1:{s3}", "--auth-key", "testkey,testsecret", "--allow-origin", SITE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    started.append(subprocess.Popen(["node", os.path.join(ROOT, "scripts", "serve.js"), str(web)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    up(SITE + "/styles.css"), up(f"http://127.0.0.1:{s3}/")

    closed = port()
    started.append(subprocess.Popen(["node", os.path.join(ROOT, "scripts", "serve.js"), str(closed)], env={k: v for k, v in os.environ.items() if not k.startswith("UPLOAD_")}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    up(f"http://127.0.0.1:{closed}/styles.css")
    check("without settings the page is closed", ask({"do": "list"}, f"http://127.0.0.1:{closed}", site=f"http://127.0.0.1:{closed}")[0] == 503)
    check("another site cannot ask", ask({"do": "list"}, "https://example.com")[0] == 403 and ask({"do": "list"}, "")[0] == 403)
    check("nothing without a password", all(ask({"do": d, "path": "a.mp3", "size": 5})[0] == 401 for d in ("list", "start", "sign", "parts", "finish")))
    check("a made-up cookie is refused", ask({"do": "list"}, cookie=f"otzar_upload={int(time.time() * 1000) + 9 ** 9}.{'0' * 64}")[0] == 401)
    status, _, head = ask({"do": "enter", "user": "moshe ", "password": PASSWORD})
    cookie = head["Set-Cookie"]
    check("the right password opens, and no script can read the key", status == 200 and "HttpOnly" in cookie and "SameSite=Strict" in cookie, head)
    cookie = cookie.split(";")[0]
    check("only recordings", [ask({"do": "start", "path": p, "size": 9}, cookie=cookie)[1].get("error") for p in ("a.exe", "a.mp4", "", "mp3", "x/../..")] == ["kind"] * 5)
    check("a file larger than the limit is refused before it is sent", ask({"do": "start", "path": "a.mp3", "size": 40 * 1024 ** 2}, cookie=cookie)[1] == {"error": "full"})
    got = ask({"do": "start", "path": "../../other/a.mp3", "size": 9}, cookie=cookie)[1]
    check("nobody leaves his own folder", got.get("path") == "other/a.mp3", got)
    check("half a file is never finished", ask({"do": "finish", **got, "size": 9}, cookie=cookie)[1] == {"error": "parts"} and not os.path.exists(os.path.join(store, "incoming", "Moshe", "other", "a.mp3")))
    page = urllib.request.urlopen(SITE + "/upload")
    check("the page is not for search engines", "noindex" in page.headers["X-Robots-Tag"] and "r2.cloudflarestorage.com" in json.dumps(json.load(open(os.path.join(ROOT, "vercel.json"), encoding="utf-8"))))
    check("no page of the site leads there", not any("/upload\"" in open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ("index.html", "sitemap.xml", "js/views.js", "js/app.js")))

    with chrome() as b:
        c = b.new_context(viewport={"width": 1280, "height": 800}, locale="he-IL")
        p, errors, puts = c.new_page(), [], []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("request", lambda r: puts.append(r.url) if r.method == "PUT" else None)
        text = lambda: p.inner_text("main")
        p.goto(SITE + "/upload")
        p.fill("#user", "Moshe"); p.fill("#password", "wrong"); p.click("#enter button")
        until(p, "document.querySelector('#enterError').textContent")
        check("a wrong password is told", "אינם נכונים" in text(), text())
        if SHOTS: p.screenshot(path=os.path.join(SHOTS, "enter.png"))
        p.fill("#password", PASSWORD); p.click("#enter button")
        p.wait_for_selector("#desk:not([hidden])")
        check("nothing was sent yet", "עוד לא עלה כלום" in text(), text())

        broken = {"n": 0}
        def breaks(route):                      # the connection falls after two pieces
            if route.request.method != "PUT": return route.continue_()
            broken["n"] += 1
            route.continue_() if broken["n"] <= 2 else route.abort()
        p.route(f"http://127.0.0.1:{s3}/**", breaks)
        p.set_input_files("#folder", disk)
        until(p, "document.querySelector('#trouble').textContent", 40)
        check("a connection that is blocked says what to do", "r2.cloudflarestorage.com" in text(), text())
        check("what is not a recording is listed, and the files of Windows are not", "סרט.mp4: אינו קובץ שמע" in text() and "ריק.mp3: ריק" in text() and "Thumbs" not in text(), text())
        if SHOTS: p.screenshot(path=os.path.join(SHOTS, "trouble.png"), full_page=True)
        p.click("#pause")
        until(p, "document.querySelector('#state').textContent.includes('בהפסקה')")
        check("nothing half sent looks like a file", not os.path.exists(here("תרס''ה + עוד/01 וכל העם (א) & 50%.mp3")))
        p.close()                               # he closes the page in the middle, and comes back

        p = c.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        again = []
        p.on("request", lambda r: again.append(r.url) if r.method == "PUT" else None)
        p.goto(SITE + "/upload")
        p.wait_for_selector("#desk:not([hidden])")
        p.set_input_files("#folder", disk)
        until(p, "document.querySelector('#state').textContent.includes('תודה רבה')", 60)
        check("after coming back only what is missing is sent", len(again) == 6 - 2, len(again))
        check("every byte arrived", all(os.path.exists(here(n)) and digest(here(n)) == digest(os.path.join(disk, n)) for n in FILES if n.split(".")[-1] in ("mp3", "WAV", "m4a") and FILES[n]), os.listdir(os.path.join(store, "incoming", "Moshe")))
        check("the amount is shown", "3 קבצים, 28 מגה" in text(), text()[:300])
        if SHOTS: p.screenshot(path=os.path.join(SHOTS, "done.png"), full_page=True)
        again.clear()
        p.set_input_files("#folder", disk)
        p.wait_for_timeout(1200)
        check("the same folder again sends nothing", not again and "3 קבצים כבר כאן ולא יעלו שוב" in text(), (len(again), text()))
        with open(os.path.join(work, "גדול.mp3"), "wb") as f: f.write(os.urandom(4_000_000))
        p.set_input_files("#files", os.path.join(work, "גדול.mp3"))
        p.wait_for_selector("#left li:has-text('גדול')")
        check("beyond the limit nothing is sent, and it is told", not again and "גדול.mp3: אין עוד מקום" in text() and "אין מקום לכולם" in text(), text())
        try: status = urllib.request.urlopen(f"http://127.0.0.1:{s3}/incoming/Moshe/{urllib.request.quote(os.path.basename(disk))}/03%20%D7%A9%D7%9C%D7%95%D7%9D.m4a").status
        except urllib.error.HTTPError as e: status = e.code
        check("nobody can fetch a file without a key", status == 403, status)
        phone = b.new_context(viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True, locale="he-IL", user_agent="Mozilla/5.0 (Linux; Android 14) Chrome/150 Mobile", storage_state=c.storage_state()).new_page()
        phone.goto(SITE + "/upload")
        phone.wait_for_selector("#desk:not([hidden])")
        check("on a phone: choosing files, and nothing wider than the screen", not phone.is_visible("#pickFolder") and phone.is_visible("#pickFiles") and phone.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        if SHOTS: phone.screenshot(path=os.path.join(SHOTS, "phone.png"), full_page=True)
        check("no errors", not errors, errors)
    for _ in range(8): ask({"do": "enter", "user": "Moshe", "password": "guess"})
    check("guessing is stopped", ask({"do": "enter", "user": "Moshe", "password": PASSWORD})[0] == 429)
finally:
    for s in started: s.terminate(); s.wait()
    shutil.rmtree(work, ignore_errors=True)
print("\nALL CHECKS PASSED" if not bad else "\nFAILED: " + ", ".join(bad))
sys.exit(1 if bad else 0)
