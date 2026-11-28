"""Smoke test for the app shell.

Serves the repo under /gc-pocket-brain/ (like GitHub Pages) and checks, in a
phone-sized and a desktop-sized browser, that the app starts without errors,
navigation works, settings are kept, and the app still loads offline.

Run:  python3 tests/smoke_test.py   (needs: pip install playwright, and Chrome or `playwright install chromium`)
Screenshots are written to tests/output/ (ignored by git).
"""
import functools, http.server, os, re, shutil, socketserver, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parent.parent
OUT = REPO / "tests" / "output"
SKIP = {".git", "tests", "docs", "node_modules"}


def serve():
    root = Path(tempfile.mkdtemp())
    shutil.copytree(REPO, root / "gc-pocket-brain", ignore=lambda d, names: [n for n in names if n in SKIP])
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(Quiet, directory=str(root))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/gc-pocket-brain/"


def launch(p):
    for kwargs in ({"channel": "chrome"}, {}):
        try:
            return p.chromium.launch(**kwargs)
        except Exception:
            continue
    sys.exit("No Chromium/Chrome available for Playwright")


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


def check_release_files():
    """The service worker must list every shipped file, and versions must match."""
    print("Release files")
    sw = (REPO / "sw.js").read_text()
    app = (REPO / "js" / "app.js").read_text()
    cache_version = re.search(r"CACHE_VERSION = `\$\{CACHE_PREFIX\}v([^`]+)`", sw).group(1)
    app_version = re.search(r"APP_VERSION = '([^']+)'", app).group(1)
    check(cache_version == app_version, f"APP_VERSION ({app_version}) matches CACHE_VERSION ({cache_version})")
    listed = set(re.findall(r"'\./([^']*)'", sw.split("APP_FILES = [")[1].split("];")[0]))
    shipped = set()
    for path in REPO.rglob("*"):
        rel = path.relative_to(REPO).as_posix()
        if path.is_file() and rel.split("/")[0] not in SKIP and not rel.startswith(".") \
                and rel not in {"sw.js", "README.md", "AGENTS.md", "HANDOFF.md", "BACKLOG.md"}:
            shipped.add(rel)
    missing = sorted(shipped - listed)
    check(not missing, "every shipped file is listed in sw.js" + (f" – missing: {missing}" if missing else ""))


def run():
    OUT.mkdir(parents=True, exist_ok=True)
    check_release_files()
    httpd, url = serve()
    errors = []
    state = {"offline": False}  # network errors are expected while offline (e.g. the update check)
    with sync_playwright() as p:
        browser = launch(p)

        print("Phone (390x844)")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and not state["offline"] and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_load_state("networkidle")
        check(page.locator("#view-solve").is_visible(), "Solve view shows by default")
        check(page.locator(".mainnav").bounding_box()["y"] > 700, "navigation sits at the bottom")
        page.screenshot(path=str(OUT / "phone-solve.png"))

        for route, view in [("tools", "#view-tools"), ("map", "#view-map"), ("caches", "#view-caches"), ("more", "#view-more")]:
            page.click(f'.navlink[data-route="{route}"]')
            page.wait_for_selector(view, state="visible", timeout=3000)
            check(page.locator(view).is_visible(), f"{route} view opens from the menu")
            check(page.locator(f'.navlink[data-route="{route}"]').get_attribute("aria-current") == "page", f"{route} is marked as current")
            page.screenshot(path=str(OUT / f"phone-{route}.png"))

        page.click('.navlink[data-route="tools"]')
        page.fill("#tool-search", "morse")
        check(page.locator('[data-group="symbols"]').is_visible() and not page.locator('[data-group="text"]').is_visible(), "tool search filters groups")
        page.fill("#tool-search", "nato")
        check(page.locator('[data-sheet="NATO"]').is_visible() and not page.locator('[data-sheet="Morse"]').is_visible(), "tool search also filters cheat sheets")
        page.fill("#tool-search", "zzzz")
        check(page.locator("#tools-none").is_visible(), "no-match message shows")

        page.keyboard.press("Tab")
        page.locator(".skip-link").focus()
        page.keyboard.press("Enter")
        check(page.locator("#view-tools").is_visible(), "skip link keeps the current tab")

        page.click('.navlink[data-route="more"]')
        page.click("#set-spoiler")
        page.select_option("#set-theme", "dark")
        page.click("#set-lang-sv")
        check(page.evaluate("document.documentElement.dataset.theme") == "dark", "dark theme applies")
        page.screenshot(path=str(OUT / "phone-more-dark.png"))
        page.reload()
        page.wait_for_load_state("networkidle")
        check(page.evaluate("document.documentElement.dataset.theme") == "dark", "theme is kept after reload")
        check(not page.locator("#set-spoiler").is_checked(), "spoiler setting is kept after reload")
        check(page.locator("#lang-chip").inner_text().strip() == "EN", "language setting is kept after reload")
        page.click("#set-lang-en")
        check(page.locator("#set-lang-en").is_checked(), "the last language cannot be turned off")

        page.evaluate("navigator.serviceWorker.ready.then(() => true)")
        page.reload(); page.wait_for_load_state("networkidle")
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000)
        ctx.set_offline(True); state["offline"] = True
        page.goto(url + "#/caches"); page.wait_for_load_state("domcontentloaded")
        page.wait_for_selector("#view-caches", state="visible", timeout=5000)
        check(page.locator("#view-caches").is_visible(), "app loads offline")
        check(page.evaluate("document.fonts.check('16px Inter')"), "fonts load offline from the app")
        page.goto(url + "fonts/LICENSE-Inter.txt"); page.wait_for_load_state("domcontentloaded")
        check("Open Font License" in page.content(), "licence file opens offline")
        page.goto(url + "?from=home"); page.wait_for_load_state("domcontentloaded")
        page.wait_for_selector("#view-solve", state="visible", timeout=5000)
        check(page.locator("#view-solve").is_visible(), "app still starts offline after opening a licence file")
        ctx.set_offline(False); state["offline"] = False
        ctx.close()

        print("Desktop (1280x800)")
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and not state["offline"] and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url + "#/tools")
        page.wait_for_load_state("networkidle")
        box = page.locator(".mainnav").bounding_box()
        check(box["x"] == 0 and box["height"] >= 790, "navigation is a side menu on desktop")
        check(page.locator("#view-tools").is_visible(), "deep link to a tab works")
        page.screenshot(path=str(OUT / "desktop-tools.png"))
        page.goto(url + "#/solve"); page.wait_for_load_state("networkidle")
        page.screenshot(path=str(OUT / "desktop-solve.png"))
        ctx.close()
        browser.close()

    httpd.shutdown()
    check(not errors, "no errors in the browser console" + (f": {errors}" if errors else ""))
    print("All checks passed")


if __name__ == "__main__":
    run()
