"""The only place in this project that starts Chrome. Every script that needs a browser uses it:

    from browser import chrome
    with chrome() as browser:                      # once in a run, for all its pages
        page = browser.new_context().new_page()    # a clean visitor: a new context, never a new browser

Chrome 153 and later tries a blank Windows password whenever it starts with a new profile, and Playwright makes a new
profile at every start. A few of those lock the owner's Windows account (Playwright issue #43036). Two features of
Chrome do it, and they are switched off here. So: one start in a run, and never two runs at the same time."""
import contextlib, os, re, socket

NO_BLANK_PASSWORD = ["AutofillAiWalletPrivatePasses", "AutofillAmbientAutofill"]


def switches(args=()):
    """Chrome obeys only the last --disable-features, and ours comes after Playwright's own: one list holds them all."""
    import playwright
    source = os.path.join(os.path.dirname(playwright.__file__), "driver", "package", "lib", "server", "chromium", "chromiumSwitches.js")
    with open(source, encoding="utf-8") as f:
        own = re.search(r"disabledFeatures = [^\[]*\[(.*?)\]\.filter", f.read(), re.S)
    if not own:
        raise SystemExit("scripts/browser.py: the features that Playwright switches off were not found. Chrome was not started.")
    off = re.findall(r'^\s*"(\w+)"', own[1], re.M)
    for a in args:
        if a.startswith("--disable-features="):
            off += a.split("=", 1)[1].split(",")
    return [a for a in args if not a.startswith("--disable-features=")] + ["--disable-features=" + ",".join(dict.fromkeys(off + NO_BLANK_PASSWORD))]


@contextlib.contextmanager
def chrome(*args):
    from playwright.sync_api import sync_playwright
    with socket.socket() as alone:                 # held as long as the browser is open
        try:
            alone.bind(("127.0.0.1", 47153))
        except OSError:
            raise SystemExit("Another script has Chrome open now. Wait until it ends: two at once may lock the Windows account.")
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome", args=switches(args))
            try:
                yield browser
            finally:
                browser.close()
