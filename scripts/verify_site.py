import os
import re
import sys
import shutil
import tempfile
import threading
import glob
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from urllib.parse import parse_qs, urlencode, urlsplit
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
        if self.path.split("?")[0] == "/basi5727":  # same rewrite as vercel.json
            self.path = "/index.html"
        if self.path.startswith("/api/stream"):
            frame = b"\xff\xfb\x90\x00" + (b"\x00" * 413)
            self.send_response(206 if self.headers.get("Range") else 200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(len(frame)))
            if self.headers.get("Range"):
                self.send_header("Content-Range", f"bytes 0-{len(frame) - 1}/{len(frame)}")
            self.end_headers()
            self.wfile.write(frame)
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
        page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
        page.route("**/*.mp3*", lambda route: route.abort())
        page.route("**/*.mp4*", lambda route: route.abort())
        page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
        page.route("https://fonts.gstatic.com/**", lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""))
        page.route("**/_vercel/**", lambda route: route.fulfill(status=200, content_type="application/javascript", body="/* vercel analytics stub */"))
        page.route("https://drive.google.com/file/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html><body>Drive Preview OK</body></html>"))
        page.route("https://docs.google.com/forms/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<html><body>Google Form Stub</body></html>"))
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("response", lambda res: errors.append(f"HTTP {res.status}: {res.url}") if res.status >= 400 and ".mp3" not in res.url and ".mp4" not in res.url and "/api/stream" not in res.url else None)
        page.on("console", lambda msg: errors.append(f"CONSOLE {msg.type}: {msg.text}") if msg.type == "error" and "ERR_FAILED" not in msg.text else None)

        url = f"http://127.0.0.1:{port}/index.html"
        requested_urls = []
        page.on("request", lambda req: requested_urls.append(req.url))
        page.goto(url, wait_until="networkidle", timeout=30000)

        boot_chunk_reqs = [u for u in requested_urls if "/data/chunks/" in u]
        print(f"Boot chunk requests (must be 0!): {len(boot_chunk_reqs)}")
        assert len(boot_chunk_reqs) == 0

        cat_cards = page.locator("#browseStageContent .step-card").count()
        assert cat_cards >= 7
        assert page.locator("[data-step-action='pick-cat'][data-step-val='חזרות על התוועדויות הרבי']").is_visible()
        assert page.locator("[data-step-action='pick-cat'][data-step-val='התוועדויות חסידים וזיכרונות']").is_visible()
        assert page.locator("[data-step-action='pick-cat'][data-step-val='חזרות והתוועדויות']").count() == 0
        assert not page.locator("#browseStepHeader").is_visible()
        assert not page.locator("#browseTopbar").is_visible()

        # Step 1 -> 2 -> 3 -> 4 (Likutei Sichos lazy chunk)
        page.locator("[data-step-action='pick-cat'][data-step-val='ספרים']").click()
        page.wait_for_timeout(120)
        assert page.locator("#browseStepHeader").is_visible() and page.locator("#browseTopbar").is_visible()
        assert "cat=" in page.url and len([u for u in requested_urls if "/data/chunks/" in u]) == 0
        rebbe_stage_txt = page.locator("#browseStageContent").inner_text()
        assert "בעל התניא" not in rebbe_stage_txt and "בעל הדרך מצותיך" not in rebbe_stage_txt
        assert "תניא — " not in rebbe_stage_txt
        tanya_group = page.locator("#browseStageContent .rebbe-book-group")
        assert tanya_group.count() == 1 and tanya_group.locator(".rebbe-book-group-title").inner_text().strip() == "תניא"
        assert tanya_group.locator(".rebbe-book-btn[data-step-val='תניא — לקוטי אמרים'] .rebbe-book-name").inner_text().strip() == "לקוטי אמרים"
        first_rebbe = page.locator("#browseStageContent .rebbe-card").first
        first_rebbe_txt = first_rebbe.inner_text()
        assert "3 ספרים" in first_rebbe_txt and "6 ספרים" not in first_rebbe_txt
        head_box = first_rebbe.locator(".rebbe-card-head").bounding_box()
        links_box = first_rebbe.locator(".rebbe-book-links").bounding_box()
        assert head_box and links_box and links_box["y"] >= head_box["y"] + head_box["height"] - 2
        b0 = first_rebbe.locator(".rebbe-book-btn").nth(0).bounding_box()
        b1 = first_rebbe.locator(".rebbe-book-btn").nth(1).bounding_box()
        assert b0 and b1 and b1["y"] > b0["y"]
        assert page.locator("#browseStageContent .rebbe-book-btn[data-step-val='תורה אור']").is_visible()

        assert page.locator("[data-step-action='pick-rebbe']").count() == 0

        # Direct book link inside Rebbe card enters the book directly with no intermediate Rebbe page.
        page.locator("#browseStageContent .rebbe-book-btn[data-step-action='pick-book'][data-step-val='ליקוטי שיחות']").click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        ls_chunks = [u.split("/")[-1].split("?")[0] for u in requested_urls if "/data/chunks/" in u]
        assert ls_chunks == ["likutei_sichos.js"] and "b=" in page.url
        assert [c.strip() for c in page.locator(".crumb-btn").all_inner_texts()] == ["ראשי", "ספרים", "ליקוטי שיחות"]

        saved_ls_url = page.url
        page.reload(wait_until="networkidle", timeout=20000)
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        assert page.url == saved_ls_url
        empty_volume = page.locator('[data-step-action="pick-vol"]').filter(has_text='חלק י"א')
        assert empty_volume.is_disabled() and not empty_volume.is_visible()
        page.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        assert empty_volume.is_visible() and empty_volume.is_disabled()
        empty_cards = page.locator('#bookContentsGrid .step-card').filter(has=page.locator('.step-card-foot').get_by_text('0 שיעורים', exact=True))
        assert empty_cards.count() > 1 and all(card.is_disabled() for card in empty_cards.all())
        assert "0 שיעורים" in empty_volume.inner_text()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        assert not empty_volume.is_visible()
        assert page.locator('[data-step-action="pick-vol"][data-step-val="חלק ה"] .step-card-count').get_by_text("סדרות", exact=False).count() == 1
        page.locator('[data-step-action="pick-vol"][data-step-val="חלק ה"]').click()
        sicha = page.locator('[data-step-action="pick-sec"][data-step-val="לך לך — שיחה ב"]')
        assert sicha.is_enabled() and "עמ׳ 68" in sicha.inner_text()
        no_sicha = page.locator('[data-step-action="pick-sec"][data-step-val="לך לך — שיחה א"]')
        assert no_sicha.is_disabled() and not no_sicha.is_visible()
        page.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        assert no_sicha.is_visible()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        sicha.click()
        assert page.locator('#browseStageContent [data-action="play-audio"]').count() >= 1
        page.locator(".crumb-btn[data-crumb='book']").click()
        page.locator('[data-step-action="pick-vol"]').filter(has_text='חלק ל"ט').click()
        late_sicha = page.locator('[data-step-action="pick-sec"][data-step-val="הוספות — ביאורים לאגרת התשובה (ב)"]')
        assert late_sicha.is_enabled() and "עמ׳ 128" in late_sicha.inner_text()

        # Legacy ?cat=ספרים&r=... URLs and Back from any book return straight to Stage 2 (Rebbe cards, no per-Rebbe page).
        page.goto(f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר'))}", wait_until="domcontentloaded")
        page.locator("#browseStageContent .rebbe-card").first.wait_for(timeout=8000)
        assert page.locator("[data-step-action='pick-rebbe']").count() == 0

        for rb_name, direct_book in (('כ"ק אדמו"ר מוהריי"צ', "ספרי המאמרים וקונטרסים"), ('כ"ק אדמו"ר הצמח צדק', "דרך מצותיך")):
            page.locator(f"#browseStageContent .rebbe-book-btn[data-step-action='pick-book'][data-step-rebbe='{rb_name}'][data-step-val='{direct_book}']").click()
            page.locator("[data-step-action='pick-vol']:not([disabled])").first.wait_for(timeout=8000)
            assert [c.strip() for c in page.locator(".crumb-btn").all_inner_texts()] == ["ראשי", "ספרים", direct_book]
            page.locator("#browseBackBtn").click()
            page.locator("#browseStageContent .rebbe-card").first.wait_for(timeout=5000)

        # Direct book link inside Rebbe card jumps straight into the selected book in 1 click.
        page.locator("#browseStageContent .rebbe-book-btn[data-step-action='pick-book'][data-step-val='תורה אור']").click()
        page.locator("[data-step-action='pick-vol'][data-step-val='ספר בראשית']").wait_for(timeout=8000)
        assert "תורה אור" in page.url or "b=" in page.url

        # Split Chazaros and Farbrengens categories skip redundant Stage 2 and return cleanly to Home.
        for cat_name in ("חזרות על התוועדויות הרבי", "התוועדויות חסידים וזיכרונות"):
            page.goto(url, wait_until="domcontentloaded")
            page.locator(f"[data-step-action='pick-cat'][data-step-val='{cat_name}']").click()
            page.locator("[data-step-action='pick-vol']").first.wait_for(timeout=8000)
            assert page.locator("[data-step-action='pick-book']").count() == 0
            crumbs = [c.strip() for c in page.locator(".crumb-btn").all_inner_texts()]
            assert crumbs == ["ראשי", cat_name], f"Unexpected crumbs for {cat_name}: {crumbs}"
            page.locator("#browseBackBtn").click()
            page.locator("#browseHeroDock").wait_for(state="visible", timeout=5000)
            assert page.locator(f"[data-step-action='pick-cat'][data-step-val='{cat_name}']").is_visible()

        # Legacy combined URL (?cat=חזרות והתוועדויות) normalizes cleanly.
        page.goto(f"{url}?{urlencode(dict(cat='חזרות והתוועדויות', b='התוועדויות חסידים וזיכרונות'))}", wait_until="domcontentloaded")
        page.locator("[data-step-action='pick-vol']").first.wait_for(timeout=8000)
        assert page.locator(".crumb-btn[data-crumb='cat']").inner_text().strip() == "התוועדויות חסידים וזיכרונות"
        page.goto(f"{url}?{urlencode(dict(cat='חזרות והתוועדויות'))}", wait_until="domcontentloaded")
        page.locator("[data-step-action='pick-vol']").first.wait_for(timeout=8000)
        assert page.locator(".crumb-btn[data-crumb='cat']").inner_text().strip() == "חזרות על התוועדויות הרבי"

        # Annual maamarim use the printed index while preserving source recordings.
        rayatz_toc = dict(cat="ספרים", r='כ"ק אדמו"ר מוהריי"צ', b="ספרי המאמרים וקונטרסים", bm="toc", v='ספר המאמרים תש"ח')
        page.goto(f"{url}?{urlencode(rayatz_toc)}", wait_until="domcontentloaded")
        oloh = page.locator('#bookContentsGrid [data-step-val="עלה אלקים בתרועה"]')
        oloh.wait_for()
        assert "עמ׳ 3" in oloh.inner_text() and oloh.is_enabled()
        print_only = page.locator('#bookContentsGrid [data-step-val="תודיעני אורח חיים"]')
        assert print_only.is_disabled() and not print_only.is_visible()
        oloh.click()
        assert page.locator('#browseStageContent [data-action="play-audio"]').count() >= 1
        page.locator('#browseStageContent [data-action="play-audio"]').first.click()
        page.locator("#audioPlayerBar").wait_for(state="visible", timeout=5000)
        audio_src = page.locator("#nativeAudio").get_attribute("src") or ""
        assert "/api/stream?dr=" in audio_src, f"Expected proxied Drive stream, got {audio_src!r}"
        page.locator("#playerOptionsMenu summary").click()
        page.locator("#playerBoostBtn").click()
        assert page.locator("#playerBoostBtn").get_attribute("aria-pressed") == "true"
        page.locator("#playerSleepBtn").click()
        assert "15" in page.locator("#playerSleepBtn").inner_text()
        page.locator("#playerBoostBtn").click()
        for _ in range(4):
            page.locator("#playerSleepBtn").click()
        assert page.locator("#playerSleepBtn").get_attribute("aria-pressed") == "false"
        page.locator("#playerCloseBtn").click()

        rashab_toc = dict(rayatz_toc, r='כ"ק אדמו"ר הרש"ב', v='ספר המאמרים תרנ"ט')
        page.goto(f"{url}?{urlencode(rashab_toc)}", wait_until="domcontentloaded")
        first_hamshach = page.locator('#bookContentsGrid [data-step-val="א. יו״ט של ר״ה"]')
        first_hamshach.wait_for(timeout=8000)
        assert first_hamshach.is_enabled() and "עמ׳ 1" in first_hamshach.inner_text()
        tash_toc = dict(rayatz_toc, v='ספר המאמרים ת"ש')
        page.goto(f"{url}?{urlencode(tash_toc)}", wait_until="domcontentloaded")
        summer_maamar = page.locator('#bookContentsGrid [data-step-val="אשרינו מה טוב חלקנו"]')
        summer_maamar.wait_for(timeout=8000)
        assert summer_maamar.is_enabled() and "עמ׳ 30" in summer_maamar.inner_text()

        adar_toc = dict(rayatz_toc, v='ספר המאמרים תש"י')
        page.goto(f"{url}?{urlencode(adar_toc)}", wait_until="domcontentloaded")
        purim_maamar = page.locator('#bookContentsGrid [data-step-val="ג. ולבאר בעומק יותר"]')
        purim_maamar.wait_for(timeout=8000)
        assert purim_maamar.is_enabled() and "עמ׳ 131" in purim_maamar.inner_text()
        tarand_toc = dict(rashab_toc, v='ספר המאמרים תרנ"ד')
        page.goto(f"{url}?{urlencode(tarand_toc)}", wait_until="domcontentloaded")
        hachodesh = page.locator('#bookContentsGrid [data-step-val="החדש הזה לכם"]')
        hachodesh.wait_for(timeout=8000)
        assert hachodesh.is_enabled() and "עמ׳ 131" in hachodesh.inner_text()

        ateret_toc = dict(rashab_toc, v='ספר המאמרים עטר"ת')
        page.goto(f"{url}?{urlencode(ateret_toc)}", wait_until="domcontentloaded")
        vayarech = page.locator('#bookContentsGrid [data-step-val="וירח הוי׳ את ריח"]')
        vayarech.wait_for(timeout=8000)
        assert vayarech.is_enabled() and "עמ׳ 46" in vayarech.inner_text()

        tarashei_toc = dict(rashab_toc, v='המשך חג השבועות תרס"ה')
        page.goto(f"{url}?{urlencode(tarashei_toc)}", wait_until="domcontentloaded")
        vekhol = page.locator('#bookContentsGrid [data-step-val="וכל העם רואים"]')
        vekhol.wait_for(timeout=8000)
        assert vekhol.is_enabled() and "עמ׳ 235" in vekhol.inner_text()
        assert "סדרות" in vekhol.inner_text()

        # A hemshech inside a larger book has its own "by series" view: only its own series, never the whole book
        for volume, n_series in (('המשך חג השבועות תרס"ה', 8), ('המשך תרנ"ט', 3)):
            page.goto(f"{url}?{urlencode(dict(rashab_toc, v=volume))}", wait_until="domcontentloaded")
            page.locator("#bookContentsGrid button").first.wait_for(timeout=8000)
            page.locator("[data-bmode='vol']").click()
            series = page.locator("#browseStageContent .is-series-dir-card")
            series.first.wait_for(timeout=8000)
            assert series.count() == n_series, (volume, series.count())
            assert volume in page.locator("#browseStepTitle").inner_text()
            query = parse_qs(urlsplit(page.url).query)
            assert query["v"] == [volume] and query["bm"] == ["vol"], query
            page.reload(wait_until="domcontentloaded")
            series.first.wait_for(timeout=8000)
            assert series.count() == n_series
            series.first.locator(".series-dir-open").click()
            page.locator("#browseStageContent .series-card").first.wait_for(timeout=8000)
            assert page.locator("#browseBreadcrumbs [data-crumb='vol']").inner_text() == volume
            page.locator("#browseBreadcrumbs [data-crumb='vol']").click()
            series.first.wait_for(timeout=8000)
            assert series.count() == n_series
            page.locator("[data-bmode='toc']").click()
            page.locator("#bookContentsGrid button").first.wait_for(timeout=8000)
            assert parse_qs(urlsplit(page.url).query)["v"] == [volume]
            page.locator("[data-bmode='vol']").click()
            series.first.wait_for(timeout=8000)
            page.locator("#browseBackBtn").click()
            page.locator(f"#bookContentsGrid [data-step-val='{volume}']").wait_for(timeout=8000)

        for volume, title, printed_page in (
            ('ספר המאמרים תרפ"ו', 'שובה ישראל', '27'),
            ('ספר המאמרים תש"ג', 'אדון עולם', '10'),
            ('ספר המאמרים קונטרסים ב', 'למרבה המשרה', 'תלד'),
        ):
            page.goto(f"{url}?{urlencode(dict(rayatz_toc, v=volume))}", wait_until="domcontentloaded")
            matching_entry = page.locator('#bookContentsGrid .step-card-title').get_by_text(title, exact=True)
            matching_entry.wait_for(timeout=8000)
            card = matching_entry.locator("xpath=ancestor::button")
            assert card.is_enabled() and f"עמ׳ {printed_page}" in card.inner_text()
            assert "סדרה" in card.inner_text() or "סדרות" in card.inner_text()

        hadranim = dict(cat="ספרים", r='כ"ק אדמו"ר', b="הדרנים", bm="toc", v='הדרנים על הש"ס')
        page.goto(f"{url}?{urlencode(hadranim)}", wait_until="domcontentloaded")
        yahrzeit = page.locator("#bookContentsGrid button").filter(has_text="הדרן על סדר הלימוד ליארצייט")
        yahrzeit.wait_for(timeout=8000)
        assert yahrzeit.is_enabled() and ("סדרה" in yahrzeit.inner_text() or "סדרות" in yahrzeit.inner_text())
        uncovered_hadran = page.locator("#bookContentsGrid button").filter(has_text='הדרן על מסכתות בני"ך')
        assert uncovered_hadran.is_disabled() and not uncovered_hadran.is_visible()

        sichos_5749 = dict(hadranim, b="ספר השיחות", v='ספר השיחות תשמ"ט')
        page.goto(f"{url}?{urlencode(sichos_5749)}", wait_until="domcontentloaded")
        nitzavim = page.locator("#bookContentsGrid button").filter(has_text="ש״פ נצו״י, כ״ג אלול")
        nitzavim.wait_for(timeout=8000)
        assert nitzavim.is_enabled() and "עמ׳ 703" in nitzavim.inner_text() and "2 סדרות" in nitzavim.inner_text()
        beracha = page.locator("#bookContentsGrid button").filter(has_text="ברכה, ערב ראש השנה")
        assert beracha.is_disabled() and not beracha.is_visible()

        hagadol = page.locator("#bookContentsGrid button").filter(has_text="שבת הגדול, ערב י״א ניסן")
        assert hagadol.is_enabled() and "עמ׳ 384" in hagadol.inner_text()
        hagadol.click()
        assert page.locator("#browseStageContent [data-id='oz_8384']").count()
        page.goto(f"{url}?{urlencode(sichos_5749)}", wait_until="domcontentloaded")
        nitzavim.click()
        assert page.locator("#browseStageContent [data-id='oz_8385']").count()

        reshimot = dict(sichos_5749, b="רשימות", v="רשימות")
        page.goto(f"{url}?{urlencode(reshimot)}", wait_until="domcontentloaded")
        titles = page.locator("#bookContentsGrid .step-card-title")
        titles.get_by_text("חוברת ג", exact=True).wait_for(timeout=8000)
        legacy_reshimot = dict(reshimot, b="ספר השיחות ורשימות")
        page.goto(f"{url}?{urlencode(legacy_reshimot)}", wait_until="domcontentloaded")
        titles.get_by_text("חוברת ג", exact=True).wait_for(timeout=8000)
        for title in ("חוברת ב", "חוברת ג", 'חוברת ל"ו'):
            card = titles.get_by_text(title, exact=True).locator("xpath=ancestor::button")
            assert card.is_enabled() and ("סדרה" in card.inner_text() or "סדרות" in card.inner_text()), card.inner_text()
        published = titles.all_text_contents()
        assert published[:3] == ["חוברת א", "חוברת ב", "חוברת ג"]
        assert "שמחת בית השואבה" in published[7] and "חנוכה" in published
        missing = titles.get_by_text("חוברת א", exact=True).locator("xpath=ancestor::button")
        assert missing.is_disabled() and not missing.is_visible()

        sichos_5752 = dict(sichos_5749, b="קונטרסים", v='ספר השיחות תשנ"ב')
        page.goto(f"{url}?{urlencode(sichos_5752)}", wait_until="domcontentloaded")
        grid = page.locator("#bookContentsGrid")
        halachos = grid.locator("button").filter(has_text="שאינן בטלין לעולם")
        halachos.wait_for(timeout=8000)
        assert halachos.is_enabled() and "עמ׳ 27" in halachos.inner_text() and "סדר" in halachos.inner_text()
        rabbeinu = grid.locator("button").filter(has_text="מקדש מעט זה בית רבינו שבבבל")
        assert rabbeinu.is_enabled() and "עמ׳ 465" in rabbeinu.inner_text() and "סדר" in rabbeinu.inner_text(), rabbeinu.inner_text()
        other = grid.locator("button").filter(has_text="חמשה עשר בשבט")
        assert other.is_disabled() and not other.is_visible()

        # Unedited maamarim: one Basi Legani folder and one general folder; old links still arrive there
        bilti_muga = dict(sichos_5749, b="מאמרים (בלתי מוגה ותורת מנחם)")
        for old_volume, expected in (('ספר המאמרים תשי"ג', 'בשעה שהקדימו - תשי"ג'), ('ספר המאמרים תשל"ט', 'אני לדודי - תשל"ט'),
                                     ("ספר המאמרים באתי לגני — חלק א", 'באתי לגני - תשכ"ד'), ("ספר המאמרים באתי לגני — חלק ב", 'באתי לגני - תשמ"ה')):
            page.goto(f"{url}?{urlencode(dict(bilti_muga, v=old_volume))}", wait_until="domcontentloaded")
            card = page.locator("#bookContentsGrid button").filter(has_text=expected).first
            card.wait_for(timeout=8000)
            assert card.is_enabled()

        page.goto(f"{url}?{urlencode(dict(rashab_toc, v='המשך תרנ' + chr(34) + 'ט'))}", wait_until="domcontentloaded")
        first_hamshach.wait_for(timeout=8000)

        # Hemshech Samech Vov order & By-Maamar check
        page.locator(".crumb-btn[data-crumb='cat']").click()
        page.locator("#browseStageContent .rebbe-book-btn[data-step-action='pick-book'][data-step-val='המשך תרס\"ו']").click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-vol']", timeout=8000)
        assert page.locator("[data-bmode='toc']").get_attribute("aria-pressed") == "true"
        toc_vols = page.locator("#browseStageContent .step-card-title").all_text_contents()
        assert toc_vols.index("החודש הזה") < toc_vols.index("כי עמך מקור חיים") < toc_vols.index("אז ישיר ישראל")
        assert 'המשך החודש הזה (י"ט–כ"ד)' not in toc_vols
        assert toc_vols[60] == "השלמת הדרוש"
        printed_numbers = page.locator("#browseStageContent .contents-number").all_text_contents()
        assert len(printed_numbers) == 61
        assert printed_numbers[:2] == ["א.", "ב."] and printed_numbers[-1] == "סא."
        assert toc_vols.index("תחילת ההמשך — שיעורים ללא ציון מאמר") > 60
        missing_maamar = page.locator("[data-step-action='pick-vol'][data-step-val='לולב וערבה']")
        assert not missing_maamar.is_visible()
        availability = page.get_by_role("button", name="הצג פריטים ללא שיעורים")
        availability.click()
        assert missing_maamar.is_visible()
        assert missing_maamar.is_disabled() and "0 שיעורים" in missing_maamar.inner_text()
        assert "0 סדרות" in missing_maamar.inner_text()
        assert "אין שיעור מקושר" in missing_maamar.inner_text()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        assert not missing_maamar.is_visible()
        # Filter mismatch in Samech Vov distinguishes Hebrew filter mismatch from unmapped entries
        page.locator("#browseFiltersToggleBtn").click()
        assert page.locator("#browseLangPills [data-blang='he']").inner_text().strip() == "עברית"
        assert "לשו\"ק" not in page.locator("#browseFilters").inner_text()
        page.locator("#browseLangPills [data-blang='he']").click()
        assert page.locator("[data-action='reset-browse-lang']").count() >= 1
        page.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        zeh_mismatch = page.locator("[data-step-action='pick-vol'][data-step-val='זה היום']")
        assert zeh_mismatch.is_visible() and zeh_mismatch.is_disabled()
        assert "אין שיעור בעברית" in zeh_mismatch.inner_text()
        page.locator("[data-action='reset-browse-lang']").first.click()
        assert page.locator("[data-step-action='pick-vol'][data-step-val='זה היום']").is_enabled()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        # Flattened single lesson row for זה היום
        page.locator("[data-step-action='pick-vol'][data-step-val='זה היום']").click()
        zeh_card = page.locator("#browseStageContent .series-card.is-single-lesson").first
        zeh_card.wait_for()
        assert zeh_card.locator(".series-play-all-btn").count() == 1
        page.locator(".crumb-btn[data-crumb='book']").click()
        assert page.locator("[data-step-action='pick-vol'][data-step-val='החודש הזה']").is_enabled()
        torah_or_params = dict(cat="ספרים", r='כ"ק אדמו"ר הזקן', b="תורה אור", bm="toc")
        torah_or_url = f"{url}?{urlencode(torah_or_params)}"
        torah_or = browser.new_page()
        torah_or.route("**/_vercel/**", lambda route: route.fulfill(status=200, body=""))
        torah_or.goto(torah_or_url, wait_until="domcontentloaded")
        torah_or.locator("[data-step-action='pick-vol'][data-step-val='ספר בראשית']").click()
        zero = torah_or.locator("[data-step-action='pick-sec']").filter(has_text="השמים כסאי")
        assert not zero.is_visible()
        torah_or.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        assert zero.is_visible()
        assert zero.is_disabled() and "0 סדרות" in zero.inner_text()
        matched = torah_or.locator("[data-step-action='pick-sec']").filter(has_text="פתח אליהו")
        assert matched.is_enabled() and "יג, ג" in matched.inner_text()
        matched.click()
        torah_or.locator("#browseStageContent .series-card").first.wait_for()
        legacy = f"{torah_or_url}&{urlencode(dict(v='ספר בראשית', sec='פתח אליהו'))}"
        torah_or.goto(legacy, wait_until="domcontentloaded")
        torah_or.locator("#browseStageContent .series-card").first.wait_for()
        likutei_params = dict(torah_or_params, b="לקוטי תורה", v="ספר ויקרא")
        torah_or.goto(f"{url}?{urlencode(likutei_params)}", wait_until="domcontentloaded")
        ikra = torah_or.locator("[data-step-action='pick-sec']").filter(has_text="אדם כי יקריב")
        ikra.wait_for()
        assert ikra.is_enabled() and "סדרה" in ikra.inner_text()
        assert torah_or.locator("[data-step-action='pick-sec']").count() >= 51
        ikra.click()
        torah_or.locator("#browseStageContent .series-card").first.wait_for()
        torah_or.close()
        assert page.locator("#browseViewMenuPanel button").all_inner_texts() == ["לפי מאמרים", "לפי סדרת שיעורים"]
        page.locator("[data-bmode='vol']").click()
        page.locator("#browseStageContent .is-series-dir-card").first.wait_for(timeout=8000)
        dir_cards = page.locator("#browseStageContent .is-series-dir-card")
        assert dir_cards.count() >= 50
        first_dir_card = dir_cards.first
        assert first_dir_card.locator(".series-site-num").inner_text().strip() == "#1"
        first_dir_title = first_dir_card.locator(".series-dir-title").inner_text().strip()
        assert first_dir_title.startswith("מאמרים:") and "—" in first_dir_title
        first_dir_sum = first_dir_card.locator(".series-dir-summary").inner_text()
        assert "·" in first_dir_sum and "שיעור" in first_dir_sum
        assert "היכל מנחם" not in page.locator("#browseStageContent").inner_text()
        first_dir_card.locator("[data-action='toggle-details']").click()
        assert first_dir_card.locator(".series-details-panel .details-source-btn").is_visible()
        first_dir_card.locator(".series-dir-open").click()
        page.locator("#browseStageContent .series-track-row").first.wait_for(timeout=8000)
        assert "sgid=" in page.url
        page.locator("#browseBackBtn").click()
        page.locator("#browseStageContent .is-series-dir-card").first.wait_for(timeout=8000)
        # Legacy bm=maamar URL (including old (ס"ו) param alias) still works while the UI exposes clean name
        page.goto(f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תרס\"ו (ס\"ו)', bm='maamar'))}", wait_until="domcontentloaded")
        page.wait_for_timeout(150)
        assert page.locator("#browseStageContent [data-step-action='pick-ma']").count() >= 25
        assert "(ס\"ו)" not in page.locator("#browseBreadcrumbs").inner_text()

        # Open the printed Melukat index independently of preceding navigation.
        melukat = dict(cat="ספרים", r='כ"ק אדמו"ר', b="ספר המאמרים מלוקט", bm="toc")
        page.goto(f"{url}?{urlencode(melukat)}", wait_until="domcontentloaded")
        page.wait_for_function(
            """() => document.querySelectorAll("#bookContentsGrid [data-step-action='pick-vol']").length === 6""",
            polling=200, timeout=25000,
        )
        mlk_vols = [el.inner_text() for el in page.locator("#browseStageContent .step-card-title").all()]
        assert mlk_vols == [f"מלוקט {letter}׳" for letter in "אבגדהו"]
        page.get_by_role("button", name="מלוקט א׳", exact=False).click()
        page.wait_for_selector("#browseStageContent [data-step-action='pick-sec']", timeout=8000)
        melukat_initial = page.locator('#bookContentsGrid [data-step-action="pick-sec"]').first
        assert 'באתי לגני' in melukat_initial.inner_text() and 'תשי"א' in melukat_initial.inner_text()
        assert melukat_initial.is_enabled()
        no_melukat_lesson = page.locator('#bookContentsGrid [data-step-action="pick-sec"]').filter(has_text="אך בגורל").first
        assert no_melukat_lesson.is_disabled() and not no_melukat_lesson.is_visible()
        page.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        assert no_melukat_lesson.is_visible()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        page.locator(".crumb-btn[data-crumb='book']").click()
        page.get_by_role("button", name="מלוקט ה׳", exact=False).click()
        printed_pekudei = page.locator('#bookContentsGrid [data-step-action="pick-sec"]').filter(has_text="אלה פקודי")
        assert printed_pekudei.count() == 1 and printed_pekudei.is_enabled()
        assert 'תש"ל' in printed_pekudei.inner_text()
        assert "קונטרס כ״ה אדר שנת תנש״א" in printed_pekudei.inner_text()
        printed_pekudei.click()
        assert "קונטרס כ״ה אדר שנת תנש״א" in page.locator("#browseStepSub").inner_text()
        assert page.locator('#browseStageContent [data-action="toggle-dups"]').count() == 0
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        while page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").first.click()
        assert page.locator('#browseStageContent [data-action="play-audio"]').count() == 1
        assert "כפילויות זהות (3)" in page.locator('#browseStageContent [data-action="toggle-dups"]').first.inner_text()
        assert page.locator('#browseStageContent [data-action="play-drive"]').count() == 0
        page.locator(".crumb-btn[data-crumb='book']").click()
        assert page.locator("#browseViewMenuPanel button").all_text_contents() == ["לפי מאמרים", "לפי סדרת שיעורים"]
        page.goto(f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר', b='ספר המאמרים מלוקט', bm='maamar'))}", wait_until="domcontentloaded")
        page.wait_for_timeout(150)
        assert page.locator("#browseStageContent [data-step-action='pick-ma']").count() >= 125 and "bm=maamar" in page.url

        # A single recording spanning Tanya chapters is discoverable from each chapter.
        tanya = dict(cat="ספרים", r='כ"ק אדמו"ר הזקן', b="תניא — לקוטי אמרים")
        page.goto(f"{url}?{urlencode(tanya)}", wait_until="domcontentloaded")
        vols = page.locator("#browseStageContent [data-step-action='pick-vol']")
        vols.first.wait_for(state="attached")
        names = vols.evaluate_all("cards => cards.map(card => card.dataset.stepVal)")
        assert names.index("פרק ד") < names.index("פרק ו") < names.index("פרק ח") < names.index("פרק ט")
        assert "פרקים ד–ח" not in names and "פרקים שונים" in names
        assert "דף השער והקדמה" in names
        page.locator("#stageFilterInput").fill("פרק 8")
        assert vols.count() == 1 and vols.first.get_attribute("data-step-val") == "פרק ח"
        page.locator("#stageFilterInput").clear()
        recording = "#browseStageContent .series-track-row [data-action='bookmark'][data-id='pod_podcast_tanya_44']"
        for chapter in ("דף השער והקדמה", "פרק ד", "פרק ו", "פרק ח", "פרק ט"):
            card = page.locator(f"[data-step-action=pick-vol][data-step-val={json.dumps(chapter, ensure_ascii=False)}]")
            track_count = int(card.locator(".step-card-foot span").first.inner_text().split()[0])
            card.click()
            assert parse_qs(urlsplit(page.url).query)["bm"] == ["toc"]
            series_cards = page.locator("#browseStageContent .series-card")
            series_cards.first.wait_for()
            if series_cards.count() > 1:
                # Collapsed Browse cards show distinct #N index + plain-text count · duration · lang (moving origin/source into expanded Details)
                # Unknown language ("לא ידוע") is allowed truthfully when the source does not specify language.
                collapsed_txt = page.locator("#browseStageContent").inner_text()
                assert "שיעור בעברית" not in collapsed_txt and "שיעור באידיש" not in collapsed_txt
                assert "מתוך סדרת השיעורים" not in collapsed_txt
                assert "כפילות זהה" not in collapsed_txt and page.locator("#browseStageContent [data-action='toggle-dups']").count() == 0
                assert page.locator("#browseStageContent .origin-path-chip").count() == 0
                assert "#1" in collapsed_txt
                first_summary = series_cards.first.locator(".series-clean-summary").inner_text()
                assert "·" in first_summary and ("שיעור" in first_summary)
                assert sum(int(x) for x in series_cards.evaluate_all("els => els.map(e => e.dataset.lessonCount || '0')")) == track_count
                while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
                    page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
            assert page.locator(recording).count() == (chapter not in ("פרק ט", "דף השער והקדמה"))
            assert page.locator("#browseStageContent .series-track-row").count() == track_count
            if chapter == "פרק ד":
                chapter_url = page.url
                single_card = page.locator("#browseStageContent .series-card.is-single-lesson").first
                assert single_card.locator(".track-actions [data-action='toggle-dups']").count() == 0
                single_card.locator("[data-action='toggle-details']").click()
                assert single_card.locator(".series-details-panel [data-action='toggle-dups']").count() == 1
                single_card.locator(".series-details-panel [data-action='toggle-dups']").click()
                assert single_card.locator(".series-details-panel .track-dups-box").count() == 1
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                page.reload(wait_until="domcontentloaded")
                page.locator("#browseStageContent .series-card").first.wait_for()
                while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
                    page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
                page.locator(recording).wait_for()
            page.go_back(wait_until="domcontentloaded")
            vols.first.wait_for(state="attached")

        # The catalog receives the selected unit, and the old exact and cycle routes still work.
        page.goto(chapter_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-card").first.wait_for()
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        page.locator(recording).wait_for()
        page.locator("#browseFiltersToggleBtn").click()
        page.locator("#browseOpenInCatalogBtn").click()
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert parse_qs(urlsplit(page.url).query)["v"] == ["פרק ד"]
        catalog_summary = page.locator("#resultsSummary").inner_text()
        assert catalog_summary and "לא נמצאו" not in catalog_summary
        page.goto(f"{url}?{urlencode(dict(tanya, v='פרקים ד–ח'))}", wait_until="domcontentloaded")
        page.locator(recording).wait_for()
        assert page.locator("#browseViewMenuPanel button").all_inner_texts() == ["לפי פרקים", "לפי סדרת שיעורים"]
        assert page.locator("[data-tmode='cycle']").get_attribute("aria-pressed") == "true"
        page.locator("[data-tmode='cycle']").click()
        tanya_dirs = page.locator("#browseStageContent [data-step-action='pick-ts']")
        tanya_dirs.first.wait_for(timeout=8000)
        assert tanya_dirs.count() > 0
        tanya_first = page.locator("#browseStageContent .is-series-dir-card").first
        assert tanya_first.locator(".series-site-num").inner_text().strip() == "#1"
        tanya_primary_titles = page.locator("#browseStageContent > .series-stack .series-dir-title").all_inner_texts()
        assert ("פרק" in tanya_primary_titles[0] or "—" in tanya_primary_titles[0]) and any("פרקים:" in t for t in tanya_primary_titles)
        assert len(set(tanya_primary_titles)) == len(tanya_primary_titles)
        assert "Drive [008]" not in " ".join(tanya_primary_titles)
        assert page.locator("#browseStageContent .series-overlap-archive .is-subsumed-dir").count() >= 5
        ov_arch = page.locator("#browseStageContent .series-overlap-archive")
        ov_arch.locator("summary").click()
        ov_arch.locator("[data-action='toggle-details']").first.click()
        assert ov_arch.evaluate("el => el.open")
        assert ov_arch.locator(".badge-overlap").count() >= 1
        assert "פרק נ" not in ov_arch.locator(".badge-overlap").first.inner_text()
        page.locator("[data-bmode='toc']").click()
        vols.first.wait_for(state="attached")
        assert page.locator("#browseStepTitle").inner_text().strip() == "תניא — לקוטי אמרים"
        assert page.locator("#browseViewMenuPanel [data-bmode='toc']").get_attribute("aria-pressed") == "true"

        # Repeated series titles within a book (e.g. Derech Mitzvosecha Tzitzis/Milah) are cleanly disambiguated without provider clutter.
        dm_cycle = dict(cat="ספרים", r='כ"ק אדמו"ר הצמח צדק', b="דרך מצותיך", bm="vol")
        page.goto(f"{url}?{urlencode(dm_cycle)}", wait_until="domcontentloaded")
        page.locator("#browseStageContent .is-series-dir-card").first.wait_for(timeout=8000)
        dm_titles = page.locator("#browseStageContent > .series-stack .series-dir-title").all_inner_texts()
        assert len(dm_titles) == len(set(dm_titles)) and any("סדרה #1" in t for t in dm_titles)
        assert "היכל מנחם" not in page.locator("#browseStageContent").inner_text()

        # Expanding Details reveals parent-series context ("מתוך סדרת השיעורים על...") + Source button and jumps to the full series.
        page.goto(f"{url}?{urlencode(dict(tanya, v='דף השער והקדמה'))}", wait_until="domcontentloaded")
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        while page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").first.click()
        parent_btn = page.locator("#browseStageContent .details-parent-link[data-action='open-origin-series']").first
        parent_btn.wait_for(timeout=8000)
        assert "מתוך סדרת השיעורים על פרקים " in parent_btn.inner_text()
        assert page.locator("#browseStageContent .details-source-btn").first.is_visible()
        parent_btn.click()
        page.locator("#browseStageContent .series-track-row").nth(1).wait_for(timeout=8000)
        assert "tm=cycle" in page.url and "ts=" in page.url

        # Samech Vov cards keep initial view minimal and reveal full parent maamarim range & source link on expand.
        sv_toc = dict(cat="ספרים", r='כ"ק אדמו"ר הרש"ב', b='המשך תרס"ו', bm="toc")
        page.goto(f"{url}?{urlencode(sv_toc)}", wait_until="domcontentloaded")
        hach_btn = page.locator("#browseStageContent [data-step-action]").filter(has_text="החודש").first
        hach_btn.wait_for(timeout=8000)
        hach_btn.click()
        page.locator("#browseStageContent .series-clean-summary").first.wait_for(timeout=8000)
        collapsed_hach = page.locator("#browseStageContent").inner_text()
        assert "מתוך סדרת השיעורים" not in collapsed_hach
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        while page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").first.click()
        expanded_hach = page.locator("#browseStageContent").inner_text()
        assert "מתוך סדרת השיעורים על מאמרים " in expanded_hach
        assert page.locator("#browseStageContent .details-source-btn").count() >= 1
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

        # Explicit simanim in Igeret Hakodesh share one canonical heading across sources.
        ig = dict(tanya, b="תניא — אגרת הקודש וקונטרס אחרון")
        page.goto(f"{url}?{urlencode(ig)}", wait_until="domcontentloaded")
        page.locator("[data-step-action='pick-vol'][data-step-val='סימן א']").click()
        assert page.locator("#browseStageContent [data-action='toggle-dups']").count() == 0
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        while page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-details'][aria-expanded='false']").first.click()
        assert page.locator("#browseStageContent [data-action='bookmark'][data-id='ha_10012']").count() == 1
        ha10012_dups = page.locator("#browseStageContent [data-action='toggle-dups'][data-dup-key='ha_10012']")
        ha10012_dups.click()
        assert page.locator("#browseStageContent [data-action='play-dup'][data-dup-id='oz_4763']").count() == 1

        # Ayen Beis links a source series to each indexed siman, preserving its original scope (plus legacy (ע"ב) URL alias).
        page.goto(f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תער\"ב (ע\"ב)'))}", wait_until="domcontentloaded")
        vols.first.wait_for(state="attached")
        assert "(ע\"ב)" not in page.locator("#browseBreadcrumbs").inner_text()
        ayen = dict(cat="ספרים", r='כ"ק אדמו"ר הרש"ב', b='המשך תער"ב')
        page.goto(f"{url}?{urlencode(ayen)}", wait_until="domcontentloaded")
        vols.first.wait_for(state="attached")
        labels = vols.evaluate_all("cards => cards.map(card => card.dataset.stepVal)")
        assert labels[0].startswith("בשעה שהקדימו ישראל נעשה")
        assert page.locator("#browseStageContent .contents-number").count() == 56
        assert labels.index("מצה זו") < labels.index("המשך בכתב, שלא נאמר")
        assert labels.index("המשך בכתב, שלא נאמר") < labels.index('סימן מ"ט') < labels.index('סימן פ"ח')
        assert 'סימן שפ"ד' in labels and 'סימן שצ"ט' in labels
        assert 'סימנים שפ"ד–שצ"ט' not in labels
        siman49 = json.dumps('סימן מ"ט', ensure_ascii=False)
        siman49_card = page.locator(f"[data-step-action=pick-vol][data-step-val={siman49}]")
        assert "· 1 שיעור" in siman49_card.inner_text() and "2 כלליות" in siman49_card.inner_text()
        siman49_card.click()
        range_cards = page.locator("#browseStageContent .series-card.is-range-series")
        assert range_cards.count() == 2
        assert page.locator("#browseStageContent .series-card").count() == 3
        first_range = range_cards.first
        first_range.locator("[data-action='toggle-series']").click()
        assert first_range.locator(".series-track-row").count() >= 1
        assert "סדרה הכוללת סימן זה" in page.locator("#browseStageContent").inner_text()
        page.locator(".crumb-btn[data-crumb='book']").click()
        siman = json.dumps('סימן שצ"ט', ensure_ascii=False)
        page.locator(f"[data-step-action=pick-vol][data-step-val={siman}]").click()
        assert "סדרה הכוללת סימן זה" in page.locator("#browseStageContent").inner_text()
        page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        assert 'סימנים שפ"ד–שצ"ט' in page.locator("#browseStageContent").inner_text()
        assert 'מתוך סדרת השיעורים על סימנים שפ"ד - שצ"ט' in page.locator("#browseStageContent").inner_text()

        # Disjoint section coverage stays disjoint in Kuntres Inyana Shel Torat HaChasidut.
        kuntres = dict(cat="ספרים", r='כ"ק אדמו"ר', b="קונטרסים", bm="toc", v="קונטרס ענינה של תורת החסידות")
        page.goto(f"{url}?{urlencode(kuntres)}", wait_until="domcontentloaded")
        secs = page.locator("#browseStageContent [data-step-action='pick-sec']")
        secs.first.wait_for()
        labels = secs.evaluate_all("cards => cards.map(card => card.dataset.stepVal)")
        assert 'סעיף י"ד' in labels and 'סעיף י"ט' in labels and 'סעיף ט"ו' in labels
        assert len([label for label in labels if label.startswith("סעיף ")]) == 21
        empty_section = secs.filter(has=page.locator(".step-card-title").get_by_text('סעיף ט"ו', exact=True))
        assert empty_section.is_disabled() and not empty_section.is_visible()
        page.get_by_role("button", name="הצג פריטים ללא שיעורים").click()
        assert empty_section.is_visible()
        page.get_by_role("button", name="הסתר פריטים ללא שיעורים").click()
        section = json.dumps('סעיף י"ט', ensure_ascii=False)
        page.locator(f"[data-step-action=pick-sec][data-step-val={section}]").click()
        while page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            page.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        assert page.locator("#browseStageContent [data-action='bookmark'][data-id='ha_2184']").count() == 1

        # Verify A/B sides of 1 shiur render as 1 lesson row with Side A + Side B buttons
        hc_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תרס\"ו', bm='toc', v='החודש הזה'))}"
        page.goto(hc_url, wait_until="domcontentloaded")
        hachodesh_card = page.locator("#browseStageContent .series-card[data-gid*='019-Hachodesh/(2)']").first
        hachodesh_card.wait_for()
        if hachodesh_card.locator("[data-action='toggle-series'][aria-expanded='false']").count() > 0:
            hachodesh_card.locator("[data-action='toggle-series']").click()
        assert "החודש הזה" in hachodesh_card.inner_text()
        assert "2 שיעורים" in hachodesh_card.inner_text() and "A/B" in hachodesh_card.inner_text()
        assert "תוכן: תרס\"ו" not in page.locator("#browseStageContent").inner_text()
        assert hachodesh_card.locator(".series-track-row").first.locator(".play-chip-btn").count() == 2

        adam_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תרס\"ו', bm='vol', v='המשך החודש הזה (י\"ט–כ\"ד)', sec='אדם כי יהיה בעור'))}"
        page.goto(adam_url, wait_until="domcontentloaded")
        adam_card = page.locator("#browseStageContent .series-card").first
        adam_card.wait_for()
        assert "1 שיעור" in adam_card.inner_text()
        adam_card.locator("[data-action='toggle-details']").click()
        assert "צדדי קלטת (A/B)" in adam_card.inner_text()
        assert adam_card.locator(".series-track-row").count() == 1
        assert adam_card.locator(".series-track-row .play-chip-btn").count() == 2
        sides = adam_card.locator(".series-track-row [data-action='play-audio']")
        assert sides.count() == 2
        first_id, next_id = sides.evaluate_all("buttons => buttons.map(button => button.dataset.id)")
        sides.first.click()
        assert parse_qs(urlsplit(page.url).query)["shiur"] == [first_id]
        next_side = page.locator("#playerNextBtn")
        assert "צד ב" in next_side.get_attribute("aria-label")
        next_side.click()
        assert parse_qs(urlsplit(page.url).query)["shiur"] == [next_id]
        page.locator("#playerCloseBtn").click()

        # Duplicate unification UI check (unified by default, expandable drawer labeled כפילות + playable)
        dup_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תער\"ב (ע\"ב)', bm='vol', v='ועתה ישראל', sec='ועתה ישראל'))}"
        page.goto(dup_url, wait_until="domcontentloaded")
        dup_btn = page.locator("#browseStageContent [data-action='toggle-dups'][data-dup-key='ha_6304']")
        dup_btn.wait_for()
        assert "כפילות" in dup_btn.inner_text() or "כפילויות" in dup_btn.inner_text()
        assert page.locator("#browseStageContent .track-dups-box").count() == 0
        dup_btn.click()
        dup_box = page.locator("#browseStageContent .track-dups-box").first
        dup_box.wait_for()
        assert "כפילות" in dup_box.inner_text() and "אוצר החסידות" in dup_box.inner_text()
        dup_box.locator("[data-action='play-dup'][data-dup-id='oz_6207']").click()
        page.locator("#audioPlayerBar").wait_for(state="visible", timeout=5000)
        assert "כפילות" in page.locator("#playerTitle").inner_text() and "כפילות" in page.locator("#playerSub").inner_text()

        # Catalog search + reload retention + showDuplicates toggle
        page.locator("#globalSearchInput").fill("ועתה ישראל 5672")
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert "0 תוצאות" not in page.locator("#resultsSummary").inner_text()
        for q_test, min_cnt in (("5743 האזינו", 2), ("לקוטי שיחות", 5), ("Ayen Bet", 5)):
            page.locator("#globalSearchInput").fill(q_test)
            page.wait_for_timeout(300)
            assert "0 תוצאות" not in page.locator("#resultsSummary").inner_text(), f"Zero results for cross-script search {q_test!r}"
            assert page.locator("#resultsList .series-card").count() >= min_cnt, f"Too few results for {q_test!r}: {page.locator('#resultsSummary').inner_text()}"
        page.locator("#globalSearchInput").fill("המשך תערב דה ועתה ישראל")
        page.wait_for_timeout(350)
        assert "0 תוצאות" in page.locator("#resultsSummary").inner_text() or page.locator(".badge-dup").count() == 0
        page.locator("#showDuplicatesCheck").check()
        page.wait_for_timeout(200)
        assert page.locator("#resultsList .badge-dup").count() >= 1
        page.locator("#showDuplicatesCheck").uncheck()
        page.wait_for_timeout(200)
        if page.locator("#playerCloseBtn").is_visible():
            page.locator("#playerCloseBtn").click()
        assert page.locator("#browseLangPills [data-blang='en']").count() == 0

        page.locator("#globalSearchInput").fill("כי עמך מקור חיים")
        page.locator("#globalSearchInput").press("Enter")
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert page.locator("#catalogDirectMatches .direct-match-btn").count() >= 2
        assert "החודש הזה - 1" not in page.locator("#resultsList").inner_text()

        page.locator("#globalSearchInput").fill("כי ישאלך")
        page.locator("#globalSearchInput").press("Enter")
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert page.locator("#filterShiurYearList [data-val='__unknown__']").count() == 1
        assert page.locator("#filterLocList [data-val='__unknown__']").count() == 1
        if page.locator("#resultsList [data-action='toggle-track-links']").count() > 0:
            page.locator("#resultsList [data-action='toggle-track-links']").first.click()
        elif page.locator("#resultsList [data-action='toggle-details']").count() > 0:
            page.locator("#resultsList [data-action='toggle-details']").first.click()
        if page.locator("#resultsList .fill-meta-btn").count() == 0 and page.locator("#resultsList [data-action='toggle-series']").count() > 0:
            page.locator("#resultsList [data-action='toggle-series']").first.click()
            if page.locator("#resultsList [data-action='toggle-track-links']").count() > 0:
                page.locator("#resultsList [data-action='toggle-track-links']").first.click()
        assert page.locator("#resultsList .fill-meta-btn").count() >= 1
        assert "view=catalog" in page.url and "q=" in page.url
        page.reload(wait_until="networkidle", timeout=25000)
        page.wait_for_selector("#viewCatalog.active", timeout=8000)
        assert "כי ישאלך" in page.locator("#globalSearchInput").input_value()

        # Quick-jump hero dock & dark theme toggle
        page.goto(url, wait_until="domcontentloaded")
        page.locator("#browseHeroDock [data-quick-jump='tanya']").wait_for()
        assert not page.locator("#browseHeroDock").evaluate("e => e.classList.contains('hidden')")
        page.locator("#browseHeroDock [data-quick-jump='tanya']").click()
        page.locator("#browseStageContent [data-step-action='pick-vol']").first.wait_for()
        assert page.locator("#browseHeroDock").evaluate("e => e.classList.contains('hidden')")
        page.locator("#themeToggleBtn").click()
        assert page.evaluate("document.documentElement.getAttribute('data-theme')") == "dark"
        page.locator("#themeToggleBtn").click()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

        # Tablet layout check
        tab_ctx = browser.new_context(viewport={"width": 820, "height": 1180}, has_touch=True)
        tab_page = tab_ctx.new_page()
        tab_page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
        tab_page.route("https://fonts.gstatic.com/**", lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""))
        tab_page.route("**/_vercel/**", lambda route: route.fulfill(status=200, content_type="application/javascript", body="/* stub */"))
        tab_page.on("pageerror", lambda err: errors.append(f"TABLET PAGEERROR: {err}"))
        tab_page.goto(url, wait_until="networkidle", timeout=30000)
        assert tab_page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        sw_uvc = tab_page.evaluate("async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? r.updateViaCache : ''; }")
        assert sw_uvc == "none", f"Expected updateViaCache='none', got {sw_uvc!r}"
        tab_ctx.close()

        # Touch mobile check
        touch_ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        tpage = touch_ctx.new_page()
        tpage.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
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
        tpage.goto(chapter_url, wait_until="domcontentloaded")
        tpage.locator("#browseStageContent .series-card").first.wait_for()
        assert tpage.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        while tpage.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").count() > 0:
            tpage.locator("#browseStageContent [data-action='toggle-series'][aria-expanded='false']").first.click()
        tpage.locator(recording).wait_for()
        assert tpage.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        tpage.goto(dup_url, wait_until="domcontentloaded")
        tpage.locator("#browseStageContent [data-action='toggle-dups'][data-dup-key='ha_6304']").click()
        tpage.locator("#browseStageContent .track-dups-box").wait_for()
        tpage.locator("#browseStageContent [data-action='play-dup'][data-dup-id='oz_6207']").click()
        tpage.locator("#audioPlayerBar").wait_for(state="visible", timeout=5000)
        assert tpage.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        tpage.locator("#mobileMoreNavBtn").click()
        assert tpage.locator("#mainNav").evaluate("e => e.classList.contains('more-open')")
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
        assert not [x for x in audit_items if x.get("b") == 'המשך תער"ב' and x.get("v") == 'תרע"ב']
        assert not [x for x in audit_items if x.get("cat") == "ספרים וכתבים (PDF)" or "pdf" in (x.get("f") or []) or x.get("pd")], (
            "PDF / text-book items should be excluded while HIDE_PDF_AND_TEXT_BOOKS is enabled"
        )
        assert page.locator("[data-view='seforim'], [data-bfmt='pdf'], [data-filter='format'][data-val='pdf'], [data-action='open-pdf']").count() == 0
        assert len([x for x in audit_items if "1MRszs3i2Yn4IwHt0ipRErv-TZ0k8xXum" in x.get("pg", "")]) == 443
        assert len({x["pk"] for x in audit_items if x.get("pk")}) >= 1480
        weal_items = sorted([x for x in audit_items if "019-024 Hachodesh [1(-old)]/001" in x.get("gid", "") and "weal" in (x.get("ot") or x["t"]).lower()], key=lambda x: (x.get("ord", 0), x.get("t", "")))
        assert len(weal_items) == 20 and weal_items[0]["sd"] == "A" and weal_items[1]["sd"] == "B" and weal_items[1]["pk"] == weal_items[0]["pk"]
        chz1 = sorted([x for x in audit_items if x.get("gid") == "gd_chz_006-chzoroh/5741_1"], key=lambda x: x.get("sd", ""))
        assert len(chz1) == 2 and [x.get("sd") for x in chz1] == ["A", "B"] and chz1[0].get("pk") and chz1[0]["pk"] == chz1[1]["pk"]
        acharei = [x for x in audit_items if x.get("gid") == "gd_dir_005-Rebbe/sichois/Parshas Acharei" and x.get("ot", "").startswith("Parshas Acharei — ")]
        assert len(acharei) == 2 and {x.get("sd") for x in acharei} == {"A", "B"} and len({x.get("pk") for x in acharei}) == 1 and acharei[0].get("pk")
        ig16 = [x for x in audit_items if x.get("src") == "gdrive" and "016b-17" in (x.get("ot") or x["t"])]
        assert len(ig16) == 2 and {x.get("sd") for x in ig16} == {"A", "B"} and len({x.get("pk") for x in ig16}) == 1 and ig16[0].get("pk")
        assert not [x for x in audit_items if x.get("t") == "צור קשר"]
        # Ensure zero same-gid identical track titles & exact dupes stay removed
        audit_ids = {x["id"] for x in audit_items}
        assert len({"ha_47968", "ha_215"} & audit_ids) == 1
        assert len({"vc_10410", "vc_10349"} & audit_ids) == 1
        assert {"vc_8329", "vc_8305"} <= audit_ids  # Hebrew (תשע"ב) & Yiddish (תשע"ג) are distinct languages/years
        by_gid_chk = {}
        for x in audit_items:
            by_gid_chk.setdefault(x["gid"], set())
            kt = (x["src"], x["t"].strip().lower())
            assert kt not in by_gid_chk[x["gid"]], f"Duplicate inside gid {x['gid']}: {kt}"
            by_gid_chk[x["gid"]].add(kt)

        # Names are in Hebrew everywhere a visitor sees them; the source title is kept only for search ("ot")
        import re as _re_lat
        _latin = _re_lat.compile(r"[A-Za-z]{2,}")
        for f in ("t", "sec", "v", "b", "ma", "ts", "p"):
            left = [x["id"] for x in audit_items if _latin.search((x.get(f) or "").replace("Google Drive", "").replace("Drive", ""))]
            assert not left, f"English left in {f}: {left[:5]}"
        assert not [x for x in audit_items if _re_lat.search(r"(?<!\d)5[67]\d\d(?!\d)", x["t"] + (x.get("v") or "") + (x.get("sec") or ""))], "Numeric Hebrew year"
        # One wording for what is not known, and never on a recording whose year is known
        assert not [x["id"] for x in audit_items if any("ללא שם" in (x.get(f) or "") for f in ("t", "sec", "ma", "v", "pt", "ser", "sub", "ts"))]
        assert not [x["id"] for x in audit_items if x.get("yn") and "(שנה לא ידועה)" in (x.get("sec") or "") + (x.get("ma") or "")]
        assert len([x for x in audit_items if (x.get("sec") or "").endswith("(שנה לא ידועה)")]) >= 5
        # Each Rebbe's maamarim by year: up to 5679 the Rebbe Rashab, from 5680 the Rebbe Rayatz
        for x in audit_items:
            if x.get("b") == "ספרי המאמרים וקונטרסים" and (x.get("vo") or 0) > 56000 and not x.get("dupOf"):
                assert ("הרש" in x["r"]) == (x["vo"] < 56800), f"Wrong Rebbe for {x['v']}: {x['id']}"
        # Filing rules: farbrengens and nigunim
        assert not [x["id"] for x in audit_items if x["cat"] == "ענינא דיומא" and "› התוועדויות" in (x.get("sub") or "")]
        assert not [x["id"] for x in audit_items if x["cat"] == "ניגונים" and x.get("l")]
        assert not [x["id"] for x in audit_items if x["cat"].startswith("חזרות") and _re_lat.fullmatch(r"57\d\d", x["v"])]
        assert len([x for x in audit_items if x.get("v") == 'המשך חג השבועות תרס"ה']) >= 150

        assert boot_json["meta"].get("dupCount", 0) >= 500
        dups_marked = [x for x in audit_items if x.get("dupOf")]
        attached_dups = sum(len(x.get("dups", [])) for x in audit_items)
        assert len(dups_marked) == boot_json["meta"]["dupCount"] == attached_dups
        by_id_chk = {x["id"]: x for x in audit_items}
        assert by_id_chk["vc_8329"]["l"] == ["he"] and by_id_chk["vc_8305"]["l"] == ["yi"]
        for d in dups_marked:
            pri = by_id_chk.get(d["dupOf"])
            assert pri and not pri.get("dupOf"), f"Invalid dupOf target for {d['id']}: {d['dupOf']}"
            assert not (d.get("pk") and d["pk"] == pri.get("pk")), f"A/B side merged with itself: {d['id']}"

        # Language & year separation & explicit venue checks (no spoken English shiurim; separated y vs sy)
        assert not [x for x in audit_items if "en" in (x.get("l") or [])], "Spoken shiur should not be tagged 'en'"
        chz_kitesa = by_id_chk.get("ha_47260")
        assert not chz_kitesa or 'תש"א' not in (chz_kitesa.get("y") or [])
        # Clean browse cards show #N + count · duration · lang initially and move origin/source into Details
        zh_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תרס\"ו', bm='toc', v='זאת חוקת'))}"
        page.goto(zh_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-card").first.wait_for()
        zh_collapsed = page.locator("#browseStageContent").inner_text()
        assert "אוצר החסידות" not in zh_collapsed and "Zos Chukas" not in zh_collapsed
        assert "#1" in zh_collapsed and "6 שיעורים · 5:46:22" in zh_collapsed
        page.locator("#browseStageContent .series-card").first.locator(".series-toggle-btn").click()
        zh_expanded = page.locator("#browseStageContent .series-card").first.locator(".series-details-panel").inner_text()
        assert "מתוך סדרת השיעורים על מאמרים החודש הזה - אדם כי יקריב" in zh_expanded
        assert "מקור: היכל מנחם" in zh_expanded
        # Expanding track links drawer must keep action row stationary and never crush .track-main-info
        zh_tl = page.locator("#browseStageContent .series-card").first.locator(".track-links-btn").first
        if zh_tl.count():
            zh_tl.click()
            page.locator("#browseStageContent .series-card").first.locator(".track-links-drawer").first.wait_for(timeout=5000)
            track_widths = page.locator("#browseStageContent .track-main-info").evaluate_all("els => els.map(e => e.getBoundingClientRect().width)")
            assert all(w >= 250 for w in track_widths), f"Crushed track-main-info: {track_widths}"
        # Catalog search + flat mode + origin chips: zero [object Object], zero clipped origin-root
        page.goto(f"{url}?{urlencode(dict(view='catalog', q='Hachodesh'))}", wait_until="domcontentloaded")
        page.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        page.locator("#resultsList .series-card").first.wait_for(timeout=8000)
        for _ in range(min(3, page.locator("#resultsList .track-links-btn[aria-expanded='false']").count())):
            page.locator("#resultsList .track-links-btn[aria-expanded='false']").first.click()
        assert "[object Object]" not in page.locator("#resultsList").inner_text()
        cat_widths = page.locator("#resultsList .track-main-info, #resultsList .series-meta-col").evaluate_all("els => els.map(e => e.getBoundingClientRect().width)")
        assert all(w >= 240 for w in cat_widths), f"Crushed catalog card info: {cat_widths}"
        origin_roots = page.locator("#resultsList .origin-root").evaluate_all("els => els.map(e => [e.scrollWidth, e.clientWidth])")
        assert all(sw <= cw + 2 for sw, cw in origin_roots), f"Clipped origin-root: {origin_roots}"
        page.locator("[data-mode='flat']").click()
        page.locator("#resultsList .track-flat-card").first.wait_for(timeout=8000)
        assert "[object Object]" not in page.locator("#resultsList").inner_text()

        sy_items = [x for x in audit_items if not x.get("dupOf") and x.get("sy")]
        loc_items = [x for x in audit_items if not x.get("dupOf") and x.get("loc")]
        sy_all = [x for x in audit_items if x.get("sy")]
        loc_all = [x for x in audit_items if x.get("loc")]
        assert len(sy_items) >= 1900 and len(loc_items) >= 2000 and len(sy_all) >= 2700 and len(loc_all) >= 2800, (
            f"Unexpected meta: sy={len(sy_items)}/{len(sy_all)}, loc={len(loc_items)}/{len(loc_all)}"
        )
        dur_items = [x for x in audit_items if (x.get("d") or 0) > 0]
        drive_dur_items = [x for x in dur_items if x.get("src") == "gdrive"]
        vc_dur_items = [x for x in dur_items if x.get("src") == "video_chasidut"]
        active_video_dur_items = [x for x in dur_items if not x.get("dupOf") and "video" in (x.get("f") or [])]
        yt_dur_items = [x for x in dur_items if not x.get("dupOf") and x.get("src") == "youtube"]
        assert (
            len(dur_items) >= 9500 and len(drive_dur_items) >= 4800 and len(vc_dur_items) >= 350
            and len(active_video_dur_items) >= 450 and len(yt_dur_items) == 84
        ), (
            f"Unexpected durations: total={len(dur_items)}, gdrive={len(drive_dur_items)}, vc={len(vc_dur_items)}, active_video={len(active_video_dur_items)}, yt={len(yt_dur_items)}"
        )

        # Unified multi-maamar/multi-part series display as single series in bm=vol while preserving bm=toc maamarim
        ab_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תער\"ב', bm='vol'))}"
        page.goto(ab_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-dir-title").first.wait_for()
        ab_txt = page.locator("#browseStageContent").inner_text()
        assert "מאמרים: ועתה ישראל — ביום השמיני עצרת" in ab_txt and "32 שיעורים" in ab_txt
        assert 'מאמרים: ויגש - העת"ר — וידבר אלקים העת"ר' in ab_txt and "17 שיעורים" in ab_txt
        assert "#5" in ab_txt and "סדרות שיעורים" in page.locator("body").inner_text()
        shoftim_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תער\"ב', bm='toc', v='שופטים'))}"
        page.goto(shoftim_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-card").first.wait_for()
        page.locator("#browseStageContent .series-card").first.locator("[data-action='toggle-details']").click()
        shoftim_det = page.locator("#browseStageContent .series-card").first.locator(".series-details-panel").inner_text()
        assert "מתוך סדרת השיעורים על מאמרים ועתה ישראל - ביום השמיני עצרת (32 שיעורים)" in shoftim_det

        sv_vol_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הרש\"ב', b='המשך תרס\"ו', bm='vol'))}"
        page.goto(sv_vol_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-dir-title").first.wait_for()
        sv_vol_txt = page.locator("#browseStageContent").inner_text()
        assert 'מאמרים: בשעה שהקדימו (תרס"ז) — פנים בפנים (תרס"ז)' in sv_vol_txt
        assert 'מאמרים: בשעה שהקדימו (תרס"ז) — אין עומדין (תרס"ז)' in sv_vol_txt
        assert "מאמרים: החודש הזה — כל השונה הלכות" in sv_vol_txt and "30 שיעורים · 45:43:36" in sv_vol_txt
        assert "מאמרים: החודש הזה — אדם כי יקריב" in sv_vol_txt and "29 שיעורים · 28:33:18" in sv_vol_txt
        jem_det_btn = page.locator("#browseStageContent [data-action='toggle-dir-details'], #browseStageContent [data-action='toggle-details']").nth(5)
        jem_det_btn.click()
        assert 'שיעור: תשמ"ד' in page.locator("#browseStageContent").inner_text()

        jem_all = [x for x in audit_items if "Hemshech Hachodesh-JEM" in x.get("gid", "")]
        assert len(jem_all) == 60 and all(not x.get("dupOf") and x.get("sy") == 'תשמ"ד' for x in jem_all)
        assert all(x.get("dupOf") and x.get("sy") == 'תשמ"ד' for x in audit_items if x.get("gid", "").endswith("_rsb037"))

        knt_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר', b='קונטרסים', bm='vol'))}"
        page.goto(knt_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-dir-title").first.wait_for()
        knt_txt = page.locator("#browseStageContent").inner_text()
        assert 'קונטרס ענינה של תורת החסידות (וידאו · תשע"ג)' in knt_txt and "6 שיעורים · 4:45:43" in knt_txt

        # Validate vercel.json
        json.load(open(os.path.join(SITE_DIR, "vercel.json"), encoding="utf-8"))

        # A cold exact reference loads its book first and leaves the full archive optional.
        focused = browser.new_page(service_workers="block")
        search_chunks = []
        focused.on("request", lambda req: search_chunks.append(req.url) if "/data/chunks/" in req.url else None)
        focused.goto(f"{url}?{urlencode(dict(view='catalog', q='תער״ב סימן מ״ט'))}", wait_until="domcontentloaded")
        expand_search = focused.locator("#catalogExpandSearchBtn")
        expand_search.wait_for(timeout=10000)
        assert focused.locator(".direct-match-btn").count() == 1
        assert len(search_chunks) == 1 and "/ayen_bet.js?" in search_chunks[0]
        expand_search.click()
        assert focused.locator("#resultsSummary").evaluate("node => document.activeElement === node")
        focused.locator("#catalogLoadingBar").wait_for(state="hidden", timeout=20000)
        assert len(search_chunks) > 1
        assert 'סימן מ"ט' in focused.locator(".direct-match-btn").first.inner_text()
        focused.close()

        # A cold exact title offers every indexed edition before loading the rest of the archive.
        title_search = browser.new_page(service_workers="block")
        title_chunks = []
        title_search.on("request", lambda req: title_chunks.append(req.url) if "/data/chunks/" in req.url else None)
        title_search.goto(f"{url}?{urlencode(dict(view='catalog', q='כי עמך מקור חיים'))}", wait_until="domcontentloaded")
        title_search.locator("#catalogExpandSearchBtn").wait_for(timeout=10000)
        assert title_search.locator(".direct-match-btn").count() == 2
        assert 2 <= len(title_chunks) < 6
        assert any("/samech_vov.js?" in chunk for chunk in title_chunks)
        assert any("/rayatz.js?" in chunk for chunk in title_chunks)
        title_search.close()

        # Search remains useful when one file fails, and retries without clearing the query.
        recovery = browser.new_page(service_workers="block")
        missing_chunk = "**/data/chunks/samech_vov.js*"
        recovery.route(missing_chunk, lambda route: route.abort())
        recovery.goto(f"{url}?{urlencode(dict(view='catalog', q='כי עמך מקור חיים'))}", wait_until="domcontentloaded")
        retry = recovery.locator("#catalogRetryBtn")
        retry.wait_for(timeout=20000)
        direct_matches = recovery.locator(".direct-match-btn")
        assert "תוצאות חלקיות" in recovery.locator("#catalogLoadingText").inner_text()
        assert "אפשר לנסות שוב" in recovery.locator("#catalogAnnouncement").text_content()
        assert direct_matches.count() == 1
        recovery.unroute(missing_chunk)
        retry.click()
        recovery.locator("#catalogLoadingBar").wait_for(state="hidden")
        assert direct_matches.count() == 2
        search = recovery.locator("#globalSearchInput")
        for query in ('תער"ב סימן מ"ט', 'המשך תער״ב סימן מ״ט'):
            search.fill(query)
            search.press("Enter")
            assert 'סימן מ"ט' in direct_matches.first.inner_text()
            assert "1 שיעור" in direct_matches.first.inner_text()
        direct_matches.first.click()
        assert parse_qs(urlsplit(recovery.url).query)["v"] == ['סימן מ"ט']
        recovery.close()

        # Series directory sort selector (dur_desc, dur_asc, lessons_desc, year_desc, title_asc, URL sync)
        page.goto(sv_vol_url, wait_until="domcontentloaded")
        sort_sel = page.locator("#seriesDirSortSelect")
        sort_sel.wait_for(state="visible")
        assert sort_sel.input_value() == "default"
        default_first = page.locator("#browseStageContent .is-series-dir-card").first.inner_text()
        assert "45:43:36" not in default_first

        sort_sel.select_option("dur_desc")
        assert parse_qs(urlsplit(page.url).query).get("ss") == ["dur_desc"]
        import re as _re_dur
        def _dur_sec(txt):
            m = _re_dur.search(r"(\d+):(\d{2}):(\d{2})", txt)
            return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3)) if m else 0
        dur_vals = [_dur_sec(t) for t in page.locator("#browseStageContent .series-dir-stack").first.locator(".is-series-dir-card").all_inner_texts()]
        assert len(dur_vals) >= 2 and dur_vals[0] >= 45 * 3600 and dur_vals == sorted(dur_vals, reverse=True), dur_vals

        sort_sel.select_option("lessons_desc")
        assert parse_qs(urlsplit(page.url).query).get("ss") == ["lessons_desc"]
        import re as _re
        cnt_matches = [
            int(m.group(1))
            for txt in page.locator("#browseStageContent .series-dir-stack").first.locator(".is-series-dir-card").all_inner_texts()
            if (m := _re.search(r"(\d+)\s+שיעורים", txt))
        ]
        assert len(cnt_matches) >= 3 and cnt_matches == sorted(cnt_matches, reverse=True), cnt_matches

        sort_sel.select_option("year_desc")
        assert parse_qs(urlsplit(page.url).query).get("ss") == ["year_desc"]
        year_first = page.locator("#browseStageContent .is-series-dir-card").first.inner_text()
        page.reload(wait_until="domcontentloaded")
        sort_sel.wait_for(state="visible")
        assert sort_sel.input_value() == "year_desc"
        assert page.locator("#browseStageContent .is-series-dir-card").first.inner_text() == year_first

        for m in ("year_asc", "dur_asc", "lessons_asc", "title_asc"):
            sort_sel.select_option(m)
            assert parse_qs(urlsplit(page.url).query).get("ss") == [m]

        sort_sel.select_option("default")
        assert "ss" not in parse_qs(urlsplit(page.url).query)
        assert page.locator("#browseStageContent .is-series-dir-card").first.inner_text() == default_first

        # Tablet & mobile series directory cards never crush .series-dir-open between 601px and 760px
        for vw in (580, 620, 700, 760, 800):
            page.set_viewport_size({"width": vw, "height": 900})
            geo = page.evaluate("""() => {
                const c = document.querySelector('#browseStageContent .is-series-dir-card');
                const o = document.querySelector('#browseStageContent .series-dir-open');
                return {
                    h: c ? Math.round(c.getBoundingClientRect().height) : 0,
                    w: o ? Math.round(o.getBoundingClientRect().width) : 0,
                    overflow: document.documentElement.scrollWidth > window.innerWidth,
                };
            }""")
            assert not geo["overflow"] and geo["w"] >= 350 and geo["h"] <= 160, (vw, geo)
        page.set_viewport_size({"width": 1280, "height": 800})

        # Sort selector hides when returning to TOC mode and reappears in Tanya full-series mode
        page.locator('#browseStepTools [data-bmode="toc"]').click()
        assert page.locator("#seriesDirSortWrap").is_hidden()
        tanya_cyc_url = f"{url}?{urlencode(dict(cat='ספרים', r='כ\"ק אדמו\"ר הזקן', b='תניא — לקוטי אמרים', tm='cycle'))}"
        page.goto(tanya_cyc_url, wait_until="domcontentloaded")
        sort_sel.wait_for(state="visible")
        sort_sel.select_option("dur_desc")
        assert parse_qs(urlsplit(page.url).query).get("ss") == ["dur_desc"]

        # Chazaros and Fabrengens display specific occasion/parsha titles instead of generic "תש\"מ · התוועדות חסידים"
        chz_5740_url = f"{url}?{urlencode(dict(cat='חזרות על התוועדויות הרבי', v='תש\"מ'))}"
        page.goto(chz_5740_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-title").first.wait_for(state="visible")
        chz_titles = page.locator("#browseStageContent .series-title").all_inner_texts()
        assert len(chz_titles) >= 20 and len(chz_titles) == len(set(chz_titles)), chz_titles
        assert all("התוועדות חסידים" not in t for t in chz_titles), chz_titles
        assert "פרשת קרח" in chz_titles and "פרשת שלח" in chz_titles and "שבועות; פרשת נשא" in chz_titles
        assert "פרשת כי תשא" in chz_titles and not any("תשנ" in t for t in chz_titles)

        fab_tamuz_url = f"{url}?{urlencode(dict(cat='התוועדויות חסידים וזיכרונות', v='תמוז'))}"
        page.goto(fab_tamuz_url, wait_until="domcontentloaded")
        page.locator("#browseStageContent .series-title").first.wait_for(state="visible")
        fab_titles = page.locator("#browseStageContent .series-title").all_inner_texts()
        assert any('י"ב-י"ג תמוז' in t for t in fab_titles), fab_titles
        assert not any('תשע”ד · תשע"ד' in t for t in fab_titles), fab_titles
        assert any("(חלק 1)" in t for t in fab_titles) and any("(חלק 4)" in t for t in fab_titles), fab_titles

        # --- Final-exam regressions (Dec 2026) ---
        def exam_page(storage=None, **options):
            ctx = browser.new_context(service_workers="block", **options)
            ctx.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
            ctx.route("**/*.mp3*", lambda route: route.abort())
            for key, value in (storage or {}).items():
                ctx.add_init_script(f"localStorage.setItem({json.dumps(key)}, {json.dumps(value)})")
            pg = ctx.new_page()
            pg.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
            return pg

        base = f"http://127.0.0.1:{port}"
        # The advertised short link opens the shiur, not the home page
        ex = exam_page()
        ex.goto(f"{base}/basi5727")
        ex.wait_for_function("!document.body.classList.contains('at-home') && document.title.startsWith('באתי לגני')")
        ex.context.close()

        # A saved "off" is remembered; a recording that left the catalog must not freeze the page
        ex = exam_page({"reb_yoel_autonext_v1": "false", "reb_yoel_history_v1": '["gone_1"]', "reb_yoel_bookmarks_v1": '["gone_2"]'})
        ex.goto(f"{base}/index.html")
        assert not ex.locator("#playerAutoNext").is_checked()
        ex.evaluate("setTimeout(() => document.querySelector('[data-view=saved]').click(), 0)")
        ex.wait_for_function("document.querySelector('#bookmarksList .empty-state')", timeout=8000)
        assert ex.title().startswith("הלימוד שלי")
        ex.context.close()

        # A link to a missing shiur says so; the dark theme is set before the app runs
        ex = exam_page(color_scheme="dark")
        ex.route("**/app.js*", lambda route: route.abort())
        ex.goto(f"{base}/index.html")
        assert ex.evaluate("document.documentElement.dataset.theme") == "dark"
        ex.unroute("**/app.js*")
        ex.goto(f"{base}/index.html?shiur=no_such_id")
        ex.locator("#appToast", has_text="אינו נמצא באוצר").wait_for(state="visible")
        ex.context.close()

        # Keyboard focus stays on the control after the list is redrawn; one h1 per page
        ex = exam_page()
        ex.goto(f"{base}/index.html?{urlencode(dict(view='catalog', q='באתי לגני'))}")
        toggle = ex.locator("#resultsList [aria-expanded]").first
        toggle.wait_for(state="visible")
        ex.wait_for_timeout(600)
        toggle.focus()
        ex.keyboard.press("Enter")
        ex.wait_for_timeout(150)
        assert ex.evaluate("document.activeElement.tagName") == "BUTTON"
        assert ex.locator("h1:visible").count() == 1
        ex.context.close()

        # Cards say what sets a recording apart, and phone search shows results near the top
        ex = exam_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        ex.goto(f"{base}/index.html?{urlencode(dict(tanya, bm='toc', v='פרק א'))}")
        ex.locator(".series-identity").first.wait_for()
        identities = ex.locator(".series-identity").all_inner_texts()
        assert len(identities) == ex.locator(".series-card").count() and any(x.startswith("סדרה 10") for x in identities), identities
        assert not any("Drive" in x for x in identities), identities
        ex.goto(f"{base}/index.html?{urlencode(dict(view='catalog', q='חנוכה'))}")
        ex.locator("#resultsList .series-title-note", has_text="שיעור משנת").first.wait_for()
        assert ex.locator("#resultsList .series-card").first.bounding_box()["y"] < 300
        assert ex.evaluate("document.documentElement.scrollWidth <= innerWidth")
        ex.context.close()

        # Every audio host in the catalog must be allowed by the streaming proxy ("clear audio" mode uses it)
        proxy_src = open(os.path.join(SITE_DIR, "api", "stream.js"), encoding="utf-8").read()
        audio_hosts = set()
        for chunk_path in glob.glob(os.path.join(SITE_DIR, "data", "chunks", "*.js")):
            audio_hosts |= set(re.findall(r'"au":"https?://([^/"]+)', open(chunk_path, encoding="utf-8").read()))
        assert audio_hosts and all(f'"{host}"' in proxy_src for host in audio_hosts), audio_hosts

        browser.close()
finally:
    server.shutdown()

print("Console/Page errors:", len(errors))
for e in errors:
    print(" ", e)
if errors:
    sys.exit(1)
print("ALL CHECKS PASSED")
