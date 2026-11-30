import os
import sys
import shutil
import tempfile
import threading
import glob
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

SITE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = os.environ.get("VERIFY_SHOT_DIR") or os.path.join(tempfile.gettempdir(), "otzar_reb_yoel_verify")
os.makedirs(SHOT_DIR, exist_ok=True)


def find_browser_executable():
    for candidate in (
        os.environ.get("CHROME_BIN", ""),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        shutil.which("google-chrome") or "",
        shutil.which("chromium") or "",
    ):
        if candidate and os.path.exists(candidate):
            return candidate
    return None


class QuietHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/_vercel/"):
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.end_headers()
            self.wfile.write(b"/* local vercel analytics stub */")
            return
        super().do_GET()

    def log_message(self, format, *args):
        pass


handler = partial(QuietHandler, directory=SITE_DIR)
server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
port = server.server_address[1]
t = threading.Thread(target=server.serve_forever, daemon=True)
t.start()

errors = []
try:
    with sync_playwright() as p:
        launch_kwargs = {"headless": True}
        exe = find_browser_executable()
        if exe:
            launch_kwargs["executable_path"] = exe
        browser = p.chromium.launch(**launch_kwargs)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.route("**/*.mp3*", lambda route: route.abort())
        page.route("**/*.mp4*", lambda route: route.abort())
        page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
        page.route("https://fonts.gstatic.com/**", lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""))
        page.route("**/_vercel/**", lambda route: route.fulfill(status=200, content_type="application/javascript", body="/* vercel analytics stub */"))
        page.route("https://drive.google.com/file/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html><body>Drive Preview OK</body></html>"))
        page.route("https://docs.google.com/forms/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html><body>Google Form Stub</body></html>"))
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("response", lambda res: errors.append(f"HTTP {res.status}: {res.url}") if res.status >= 400 and ".mp3" not in res.url and ".mp4" not in res.url else None)
        page.on("console", lambda msg: errors.append(f"CONSOLE {msg.type}: {msg.text}") if msg.type == "error" and "ERR_FAILED" not in msg.text else None)

        url = f"http://127.0.0.1:{port}/index.html"
        requested_urls = []
        page.on("request", lambda req: requested_urls.append(req.url))
        page.goto(url, wait_until="networkidle", timeout=30000)

        boot_chunk_reqs = [u for u in requested_urls if "/data/chunks/" in u]
        print(f"Boot chunk requests (must be 0!): {len(boot_chunk_reqs)}")
        assert len(boot_chunk_reqs) == 0

        cat_cards = page.locator("#browseStageContent .step-card").count()
        assert cat_cards >= 6

        # Step 1 -> 2 -> 3 -> 4 (Likutei Sichos lazy chunk)
        page.locator("[data-step-action='pick-cat'][data-step-val='ספרים']").click()
        page.wait_for_timeout(120)
        assert "cat=" in page.url and len([u for u in requested_urls if "/data/chunks/" in u]) == 0

        page.locator("[data-step-action='pick-rebbe'][data-step-val='כ\"ק אדמו\"ר']").click()
        page.wait_for_timeout(120)
        assert "r=" in page.url and len([u for u in requested_urls if "/data/chunks/" in u]) == 0

        page.locator("[data-step-action='pick-book'][data-step-val='ליקוטי שיחות']").click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        ls_chunks = [u.split("/")[-1].split("?")[0] for u in requested_urls if "/data/chunks/" in u]
        assert ls_chunks == ["likutei_sichos.js"] and "b=" in page.url

        saved_ls_url = page.url
        page.reload(wait_until="networkidle", timeout=20000)
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        assert page.url == saved_ls_url

        # Hemshech Samech Vov order & By-Maamar check
        page.locator(".crumb-btn[data-crumb='cat']").click()
        page.locator("[data-step-action='pick-rebbe'][data-step-val='כ\"ק אדמו\"ר הרש\"ב']").click()
        page.locator("[data-step-action='pick-book'][data-step-val='המשך תרס\"ו (ס\"ו)']").click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        sv_vols = [el.inner_text() for el in page.locator("#browseStageContent .step-card-title").all()]
        assert (
            sv_vols[0].startswith('יו"ט של ר"ה')
            and sv_vols.index('החודש הזה')
            < sv_vols.index('אז ישיר ישראל')
            < sv_vols.index('כי המצוה')
            < sv_vols.index('תקעו בחודש - תרס"ז')
            < sv_vols.index('כל השונה הלכות - תרס"ז')
            < sv_vols.index('בשעה שהקדימו (תרס"ז)')
            < sv_vols.index("קדש ישראל לה' - תרס\"ח")
            < sv_vols.index('היושבת בגנים - תרס"ז')
        )
        page.locator("[data-bmode='maamar']").click()
        page.wait_for_timeout(150)
        assert page.locator("#browseStageContent [data-step-action='pick-ma']").count() >= 25

        # Melukat clean vols & By-Maamar check
        page.locator(".crumb-btn[data-crumb='cat']").click()
        page.locator("[data-step-action='pick-rebbe'][data-step-val='כ\"ק אדמו\"ר']").click()
        page.locator("[data-step-action='pick-book'][data-step-val='ספר המאמרים מלוקט']").click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        mlk_vols = [el.inner_text() for el in page.locator("#browseStageContent .step-card-title").all()]
        assert 10 <= len(mlk_vols) <= 14 and not any(v.startswith('תש') or v == 'תרנ"ז' for v in mlk_vols)
        page.locator("[data-bmode='maamar']").click()
        page.wait_for_timeout(150)
        assert page.locator("#browseStageContent [data-step-action='pick-ma']").count() >= 180 and "bm=maamar" in page.url

        # Catalog search + reload retention
        page.locator("#globalSearchInput").fill("כי ישאלך")
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert "view=catalog" in page.url and "q=" in page.url
        page.reload(wait_until="networkidle", timeout=25000)
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        assert "כי ישאלך" in page.locator("#globalSearchInput").input_value()

        # Touch mobile check
        touch_ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        tpage = touch_ctx.new_page()
        tpage.route("**/*.mp3*", lambda route: route.abort())
        tpage.route("**/*.mp4*", lambda route: route.abort())
        tpage.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
        tpage.route("https://fonts.gstatic.com/**", lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""))
        tpage.route("**/_vercel/**", lambda route: route.fulfill(status=200, content_type="application/javascript", body="/* vercel analytics stub */"))
        tpage.route("https://docs.google.com/forms/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html><body>Form OK</body></html>"))
        tpage.on("pageerror", lambda err: errors.append(f"TOUCH PAGEERROR: {err}"))
        tpage.goto(url, wait_until="networkidle", timeout=30000)
        assert tpage.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        assert tpage.locator("#breadcrumbBar").evaluate("e => e.classList.contains('hidden')")
        touch_ctx.close()

        # Data audit assertions across chunks
        audit_items = []
        for cf in glob.glob(os.path.join(SITE_DIR, "data", "chunks", "*.js")):
            if os.path.basename(cf).startswith("_"):
                continue
            txt = open(cf, encoding="utf-8").read()
            audit_items.extend(json.loads(txt.split(",", 1)[1].rsplit(");", 1)[0]))
        boot_json = json.loads(open(os.path.join(SITE_DIR, "data", "boot.js"), encoding="utf-8").read().split("window.SHIURIM_BOOT = ", 1)[1].rstrip(";\n"))
        assert len(audit_items) == boot_json["meta"]["totalCount"]
        assert len({x.get("v") for x in audit_items if x.get("b") == "דרך מצותיך"}) == 12
        assert len({x.get("v") for x in audit_items if x.get("b") == "לקוטי תורה"}) == 5
        assert not [x for x in audit_items if x.get("b") == "תניא — אגרת הקודש וקונטרס אחרון" and (x.get("v") or "").startswith("סימן ")]
        assert not [x for x in audit_items if x.get("b") == 'המשך תער"ב (ע"ב)' and x.get("v") == 'תרע"ב']
        assert len([x for x in audit_items if x.get("b") == "ביאורי ר' יואל על התניא (PDF)"]) == 4
        assert len([x for x in audit_items if "1MRszs3i2Yn4IwHt0ipRErv-TZ0k8xXum" in x.get("pg", "")]) == 443
        assert not [x for x in audit_items if x.get("t") == "צור קשר"]
        # Ensure zero same-gid identical track titles & exact dupes stay removed
        audit_ids = {x["id"] for x in audit_items}
        assert len({"ha_47968", "ha_215"} & audit_ids) == 1
        assert len({"vc_10410", "vc_10349"} & audit_ids) == 1
        assert len({"vc_8329", "vc_8305"} & audit_ids) == 1
        by_gid_chk = {}
        for x in audit_items:
            by_gid_chk.setdefault(x["gid"], set())
            kt = (x["src"], x["t"].strip().lower())
            assert kt not in by_gid_chk[x["gid"]], f"Duplicate inside gid {x['gid']}: {kt}"
            by_gid_chk[x["gid"]].add(kt)

        # Validate vercel.json
        json.load(open(os.path.join(SITE_DIR, "vercel.json"), encoding="utf-8"))

        browser.close()
finally:
    server.shutdown()

print("Console/Page errors:", len(errors))
for e in errors:
    print(" ", e)
if errors:
    sys.exit(1)
print("ALL CHECKS PASSED")
