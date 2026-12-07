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


# Map tiles come from OpenStreetMap; the test answers them with a blank tile so
# it runs without network access.
BLANK_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")


def stub_tiles(ctx):
    ctx.route("https://tile.openstreetmap.org/**", lambda route: route.fulfill(status=200, content_type="image/png", body=BLANK_PNG))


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
                and rel not in {"sw.js", "README.md", "AGENTS.md", "HANDOFF.md", "BACKLOG.md", "package.json"}:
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
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True)
        stub_tiles(ctx)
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

        # Solve: the auto-solver with the spoiler guard
        page.click('.navlink[data-route="solve"]')
        page.fill("#clue", "ABEGU SVSGL AVAR")
        page.click("#solve-btn")
        first = page.locator(".result").first
        check("ROT13" in first.locator(".result__name").inner_text(), "solver ranks ROT13 first")
        check(first.locator(".spoiler").is_visible(), "the answer is hidden behind the spoiler guard")
        first.locator("button", has_text="Just a hint").click()
        check(first.locator(".hint-box").is_visible(), "a hint can be shown")
        first.locator(".spoiler").click()
        check(first.locator(".result__output").inner_text() == "NORTH FIFTY NINE", "the answer shows after a tap")
        page.screenshot(path=str(OUT / "phone-solve-result.png"))

        # Tools: search, a tool page, a group and a cheat sheet
        page.click('.navlink[data-route="tools"]')
        page.fill("#tool-search", "morse")
        check(page.locator("#tools-list a", has_text="Morse code").is_visible(), "tool search finds Morse")
        page.locator("#tools-list a", has_text="Morse code").click()
        page.wait_for_selector("#view-tool", state="visible")
        page.fill("#tool-form textarea", "... --- ...")
        page.wait_for_timeout(400)
        check(page.locator("#tool-output").inner_text().strip().startswith("SOS"), "Morse tool decodes")
        page.screenshot(path=str(OUT / "phone-tool-morse.png"))
        page.goto(url + "#/tools/convert?text=N%2059%C2%B0%2051.787%20E%20017%C2%B0%2038.164")
        page.wait_for_selector("#view-tool", state="visible")
        check("6639104" in page.locator("#tool-output").inner_text(), "coordinate converter shows SWEREF 99")
        page.goto(url + "#/tools")
        page.fill("#tool-search", "")
        page.locator('[data-group="text"]').click()
        check(page.locator("#tools-list a", has_text="Vigenère").is_visible(), "a group lists its tools")
        page.locator("#cheat-row a", has_text="NATO").click()
        page.wait_for_selector("#view-tool table", state="visible")
        check("Bravo" in page.locator("#tool-output").inner_text(), "cheat sheet shows a table")

        # Caches: a folder with a formula, kept after reload
        page.click('.navlink[data-route="caches"]')
        page.click("#new-cache")
        page.wait_for_selector("#view-cache", state="visible")
        page.get_by_label("GC code").fill("GC7XQ2")
        page.get_by_label("Name").fill("The Old Mill")
        page.get_by_label("Listed coordinates").fill("N 59° 51.500 E 017° 38.000")
        page.get_by_role("textbox", name="Formula", exact=True).fill("N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)")
        for letter, value in zip("ABCDE", "43891"):
            page.get_by_label(f"Value of {letter}").fill(value)
        check("Missing: F" in page.locator("#final-area").inner_text(), "a missing value is reported")
        page.get_by_label("Value of F").fill("6")
        final_text = page.locator("#final-area").inner_text()
        check("N 59° 51.787" in final_text and "E 017° 38.164" in final_text, "the final is calculated")
        page.locator("#final-area button", has_text="Save as final").click()
        page.screenshot(path=str(OUT / "phone-cache.png"), full_page=True)
        page.wait_for_timeout(500)
        page.reload(); page.wait_for_load_state("networkidle")
        page.wait_for_selector("#view-cache", state="visible")
        check(page.get_by_label("Value of F").input_value() == "6", "the folder is kept after reload")
        page.locator('[data-key="mode-paste"]').click()
        page.get_by_label("Your notes").fill("Final is at N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0\nA = 4\nB: 1, C is 3, D=7 and E är 3")
        check(page.locator(".found-chip").count() == 5, "paste mode finds the values")
        page.locator("button", has_text="Use these").click()
        if page.locator("#final-area").inner_text().find("54.137") == -1:
            page.locator("button", has_text="Use these").click()  # second tap confirms replacing the old formula
        final_text = page.locator("#final-area").inner_text()
        check("N 59° 54.137" in final_text and "E 017° 33.760" in final_text, "pasted formula and values are used")
        page.click('.navlink[data-route="caches"]')
        page.locator(".cache-card", has_text="The Old Mill").wait_for(timeout=5000)
        check(page.locator(".cache-card", has_text="The Old Mill").is_visible(), "the folder is in the list")
        with page.expect_download() as dl:
            page.click("#backup-export")
        check(dl.value.suggested_filename.startswith("pocket-brain-backup-"), "a backup file can be saved")

        # Map: loads the map library and shows a point
        page.goto(url + "#/map?p=59.863117,17.636067")
        page.wait_for_selector("#map.leaflet-container", timeout=10000)
        check("N 59° 51.787" in page.locator("#map-readout").inner_text(), "the map shows a requested point")
        page.wait_for_timeout(800)
        page.screenshot(path=str(OUT / "phone-map.png"))

        page.goto(url + "#/tools"); page.wait_for_selector("#view-tools", state="visible")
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
        stub_tiles(ctx)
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
