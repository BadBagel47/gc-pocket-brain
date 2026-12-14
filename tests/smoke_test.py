"""Smoke test for the app shell.

Serves the repo under /gc-pocket-brain/ (like GitHub Pages) and checks, in a
phone-sized and a desktop-sized browser, that the app starts without errors,
navigation works, settings are kept, and the app still loads offline.

Run:  python3 tests/smoke_test.py   (needs: pip install playwright, and Chrome or `playwright install chromium`)
Screenshots are written to tests/output/ (ignored by git).
"""
import functools, http.server, io, json, os, re, shutil, socketserver, sys, tempfile, threading, urllib.parse, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from smoke_media import check_media
from smoke_pq import check_pocket_queries

REPO = Path(__file__).resolve().parent.parent
OUT = REPO / "tests" / "output"
SKIP = {".git", "tests", "docs", "node_modules", "worker"}


SERVE_ROOT = {}


def serve():
    root = Path(tempfile.mkdtemp())
    SERVE_ROOT["path"] = root / "gc-pocket-brain"
    shutil.copytree(REPO, root / "gc-pocket-brain", ignore=lambda d, names: [n for n in names if n in SKIP])
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(Quiet, directory=str(root))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/gc-pocket-brain/"


def launch(p, args=None):
    for kwargs in ({"channel": "chrome"}, {}):
        try:
            return p.chromium.launch(args=args or [], **kwargs)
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


# ---------- Synthetic geocaching.com files (same shape as real ones, own text) ----------

def _cache(code, name, typ, desc_html, hint="Look under the bench", sym="Geocache", lat="59.8600", lon="17.6400"):
    return f"""<wpt lat="{lat}" lon="{lon}"><time>2020-05-01T00:00:00</time><name>{code}</name><desc>{name} by Tester, {typ}</desc>
<url>https://coord.info/{code}</url><urlname>{name}</urlname><sym>{sym}</sym><type>Geocache|{typ}</type>
<groundspeak:cache id="1" archived="False" available="True" xmlns:groundspeak="http://www.groundspeak.com/cache/1/0/1">
<groundspeak:name>{name}</groundspeak:name><groundspeak:placed_by>Tester</groundspeak:placed_by><groundspeak:owner id="5">Tester</groundspeak:owner>
<groundspeak:type>{typ}</groundspeak:type><groundspeak:container>Small</groundspeak:container><groundspeak:attributes />
<groundspeak:difficulty>3</groundspeak:difficulty><groundspeak:terrain>1.5</groundspeak:terrain>
<groundspeak:short_description html="True"></groundspeak:short_description>
<groundspeak:long_description html="True">{desc_html}</groundspeak:long_description>
<groundspeak:encoded_hints>{hint}</groundspeak:encoded_hints>
<groundspeak:logs><groundspeak:log id="1"><groundspeak:date>2026-11-01T10:00:00Z</groundspeak:date><groundspeak:type>Found it</groundspeak:type><groundspeak:finder id="77">Someone</groundspeak:finder><groundspeak:text encoded="False">Thanks for the cache</groundspeak:text></groundspeak:log></groundspeak:logs>
</groundspeak:cache></wpt>"""

def _escape(html):
    return html.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

MYSTERY_HTML = _escape(
    '<p>Decode this: <b>TSFVH HPJZC BKNG</b></p>'
    '<p style="color:#FFFFFF">The key is GEOCACHE</p>'
    '<!-- owner note: count the steps -->'
    '<img src="https://example.org/puzzle.jpg" alt="Puzzle picture" onerror="window.__pwned=1">'
    '<script>window.__pwned = 1</script>'
    '<p><a href="javascript:window.__pwned=1">bad link</a> <a href="https://example.org/">good link</a></p>'
    '<p>Final: N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0</p>')

PQ_MAIN = f"""<?xml version="1.0" encoding="utf-8"?>
<gpx version="1.0" creator="Groundspeak Pocket Query" xmlns="http://www.topografix.com/GPX/1/0"><name>Smoke PQ</name>
{_cache("GCTEST1", "Smoke mystery", "Unknown (Mystery) Cache", MYSTERY_HTML)}
{_cache("GCTEST2", "Smoke multi", "Multi-cache", _escape("<p>Walk the stages.</p>"))}
{_cache("GCTEST3", "Smoke event", "Event Cache", _escape("<p>Fika!</p>"), hint="")}
</gpx>"""

PQ_WPTS = """<?xml version="1.0" encoding="utf-8"?>
<gpx version="1.0" creator="Groundspeak, Inc." xmlns="http://www.topografix.com/GPX/1/0"><name>Waypoints for Cache Listings Generated from Geocaching.com</name>
<wpt lat="59.861" lon="17.641"><name>S2TEST2</name><desc>Second stage</desc><type>Waypoint|Virtual Stage</type><cmt>Count the windows</cmt></wpt>
<wpt lat="59.862" lon="17.642"><name>S1TEST2</name><desc>First stage</desc><type>Waypoint|Physical Stage</type><cmt></cmt></wpt>
</gpx>"""

SOLVED_LIST = f"""<?xml version="1.0" encoding="utf-8"?><gpx xmlns:groundspeak="http://www.groundspeak.com/cache/1/0/1" version="1.0" creator="Groundspeak, Inc." xmlns="http://www.topografix.com/GPX/1/0"><name>Cache Listing Generated from Geocaching.com</name>{_cache("GCTEST1", "Smoke mystery", "Unknown Cache", MYSTERY_HTML, lat="59.8526", lon="17.6499")}</gpx>"""


def pq_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("99_Smoke PQ.gpx", PQ_MAIN)
        z.writestr("99_Smoke PQ-wpts.gpx", PQ_WPTS)
    return buf.getvalue()


# A made-up Claude answer for the Ask Claude test (no real API call).
CLAUDE_ANSWER = {
    "id": "msg_test", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": "end_turn",
    "content": [{"type": "text", "text": json.dumps({
        "nudge": "Look at the text the owner hid.", "method_hint": "A cipher with a key word.",
        "how_to": "Use the hidden word as the key.", "solution": "NORTH FIFTY NINE",
        "explanation": "Vigenère with the key GEOCACHE.", "method": "vigenere",
        "params": {"shift": 0, "key": "GEOCACHE", "alphabet": "en"}, "ciphertext": "TSFVH HPJZC BKNG", "confidence": "high"})}],
    "usage": {"input_tokens": 900, "output_tokens": 300},
}


def wait_until(fn, seconds=3):
    """Poll a condition (the app's Content Security Policy blocks wait_for_function with text)."""
    import time
    end = time.time() + seconds
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(0.1)
    return False


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("  ok -", msg)


# UI-01: an empty spot must never be written out as the word "null" or "undefined".
STRAY_TEXT = re.compile(r"\b(null|undefined|NaN)\b")


def check_no_stray_text(page, where):
    text = page.evaluate("document.body.innerText")
    found = sorted(set(STRAY_TEXT.findall(text)))
    check(not found, f"no stray 'null' or 'undefined' on {where}" + (f": {found}" if found else ""))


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
                and rel not in {"sw.js", "README.md", "AGENTS.md", "HANDOFF.md", "BACKLOG.md", "package.json",
                                "vendor/geo-kit/README.md", "vendor/geo-kit/VERSION", "CNAME"}:
            shipped.add(rel)
    missing = sorted(shipped - listed)
    check(not missing, "every shipped file is listed in sw.js" + (f" – missing: {missing}" if missing else ""))


SUDOKU = "8..........36......7..9.2...5...7.......457.....1...3...1....68..85...1..9....4.."
SUDOKU_SOLVED = "812753649943682175675491283154237896369845721287169534521974368438526917796318452"


def check_extras(browser, url, errors):
    """F-017: QR code generator, log sheet (incl. printing), sudoku solver and RD conversion."""
    print("Extras (phone, light and dark, Swedish)")
    for scheme in ("light", "dark"):
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                  accept_downloads=True, color_scheme=scheme)
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        suffix = "" if scheme == "light" else "-dark"

        # QR code generator
        page.goto(url + "#/tools/qrcode?text=https%3A%2F%2Fcoord.info%2FGC1A2B3")
        page.wait_for_selector(".qr-svg")
        rows = page.locator("#tool-output .rows").inner_text()
        check("2 (25 × 25 modules)" in rows and "26 bytes" in rows, f"a QR code is drawn ({scheme})")
        check(page.locator(".qr-svg").get_attribute("aria-label").startswith("QR code for: https://coord.info/GC1A2B3"), "the QR code has a name for screen readers")
        page.screenshot(path=str(OUT / f"phone-tool-qrcode{suffix}.png"), full_page=True)
        if scheme == "light":
            page.select_option("#tool-form select", "H")
            wait_until(lambda: "4 (33 × 33 modules)" in page.locator("#tool-output .rows").inner_text())
            check("4 (33 × 33 modules)" in page.locator("#tool-output .rows").inner_text(), "more error correction gives a bigger code")
            with page.expect_download() as dl:
                page.get_by_role("button", name="Save as SVG").click()
            svg = Path(dl.value.path()).read_text()
            check(dl.value.suggested_filename == "qr-code.svg" and "<svg" in svg and 'viewBox="0 0 41 41"' in svg, "the QR code saves as SVG with a quiet zone")
            with page.expect_download() as dl:
                page.get_by_role("button", name="Save as PNG").click()
            check(Path(dl.value.path()).read_bytes()[:4] == b"\x89PNG", "the QR code saves as PNG")
            page.fill("#tool-form textarea", "x" * 1300)
            wait_until(lambda: "Too long" in page.locator("#tool-output").inner_text())
            check("at most 1273" in page.locator("#tool-output").inner_text(), "too long text is explained")

        # Sudoku solver: typing moves on, arrows move, paste and solve
        page.goto(url + "#/tools/sudoku")
        page.wait_for_selector(".sudoku__cell")
        check(page.locator(".sudoku__cell").count() == 81, "the sudoku grid has 81 cells")
        cell = page.locator(".sudoku__cell")
        cell.nth(0).click()
        page.keyboard.type("8.")
        check(page.evaluate("document.activeElement.dataset.i") == "2", "typing a digit or a dot moves to the next cell")
        page.keyboard.press("ArrowDown")
        check(page.evaluate("document.activeElement.dataset.i") == "11", "arrow keys move in the grid")
        page.keyboard.type("8")
        check(cell.nth(11).get_attribute("aria-invalid") == "true", "a repeated digit is marked")
        page.click("#sudoku-solve")
        check("8 appears more than once in box 1." in page.locator("#tool-output").inner_text(), "a broken grid is explained")
        page.fill("#sudoku-text", SUDOKU)
        check(cell.nth(0).input_value() == "8" and cell.nth(11).input_value() == "3", "81 pasted digits fill the grid")
        page.click("#sudoku-solve")
        page.wait_for_selector(".sudoku-solution")
        out = page.locator("#tool-output").inner_text()
        check("One solution." in out and "".join(page.locator(".sudoku-solution td").all_inner_texts()) == SUDOKU_SOLVED, f"a hard sudoku is solved ({scheme})")
        page.screenshot(path=str(OUT / f"phone-tool-sudoku{suffix}.png"), full_page=True)
        if scheme == "light":
            page.fill("#sudoku-text", "." * 81)
            page.click("#sudoku-solve")
            check("More than one solution" in page.locator("#tool-output").inner_text(), "an empty grid has more than one solution")
            page.fill("#sudoku-text", ".....5.8....6.1.43..........1.5........1.6...3.......553.....61........4.........")
            page.click("#sudoku-solve")
            check("No solution" in page.locator("#tool-output").inner_text(), "an impossible grid has no solution")
            page.fill("#sudoku-text", SUDOKU)
            page.click("#sudoku-solve")
            page.wait_for_selector(".sudoku-solution")
            live = page.locator("#tool-output [role=status]")
            check(live.locator(".sudoku-solution").count() == 0 and "One solution." in live.inner_text(), "only the sudoku verdict is in the live region")
            cell.nth(0).click()
            page.evaluate("document.activeElement.setSelectionRange(0, 0)")
            page.keyboard.type("5")
            check(cell.nth(0).input_value() == "5", "a digit typed in front of another one replaces the cell")
            box = cell.nth(0).bounding_box()
            # 9 cells cannot be 44 px on a 390 px phone; the grid uses the whole card width instead.
            check(box["width"] >= 36, f"sudoku cells are as big as the phone allows ({box['width']:.0f} px)")

        # Log sheet: preview, settings kept in the address, download and print
        page.goto(url + "#/tools/logsheet?name=The%20old%20oak&code=GC1A2B3&owner=Well%20found!%20Please%20put%20the%20cache%20back.")
        page.wait_for_selector(".logsheet-svg")
        check("The old oak" in page.locator(".logsheet-svg").text_content() and page.locator(".logsheet-svg path").count() == 1, f"the log sheet preview shows the name and a QR code ({scheme})")
        page.screenshot(path=str(OUT / f"phone-tool-logsheet{suffix}.png"), full_page=True)
        if scheme == "light":
            page.select_option("#tool-form select >> nth=0", "table")
            wait_until(lambda: "Comment" in page.locator(".logsheet-svg").text_content())
            check("Comment" in page.locator(".logsheet-svg").text_content(), "the table layout has a comment column")
            check("layout=table" in page.url, "the settings stay in the address")
            page.select_option("#tool-form select >> nth=0", "strips")
            page.select_option("#tool-form select >> nth=1", "2")
            with page.expect_download() as dl:
                page.get_by_role("button", name="Save as SVG").click()
            svg = Path(dl.value.path()).read_text()
            check(dl.value.suggested_filename == "log-sheet-GC1A2B3.svg" and 'width="210mm"' in svg, "the log sheet saves as SVG")
            page.evaluate("window.print = () => { window.__printed = true; }")
            page.get_by_role("button", name="Print").click()
            check(page.evaluate("window.__printed === true"), "Print opens the print dialog")
            page.emulate_media(media="print")
            check(not page.locator("#view-tool").is_visible() and page.locator("#print-area svg").is_visible(), "printing shows only the sheet")
            page.screenshot(path=str(OUT / "phone-logsheet-print.png"), full_page=True)
            page.emulate_media(media="screen")
            page.goto(url + "#/tools")
            page.wait_for_selector("#view-tools", state="visible")
            check(page.locator("#print-area").count() == 0, "leaving the log sheet removes the print copy")
            check(page.locator("[data-group]").last.get_attribute("data-group") == "other", "Make and print is the last tool group")
            page.goto(url + "#/tools/logsheet?name=Oak&_from=%23%2Ftools%2Fcaesar%3Ftext%3DOak")
            page.wait_for_selector(".logsheet-svg")
            page.fill("#tool-form input >> nth=0", "Old oak")
            wait_until(lambda: "Old%20oak" in page.url or "Old+oak" in page.url)
            check("_from=" in page.url and page.locator("#tool-back").get_attribute("href").startswith("#/tools/caesar"), "the log sheet keeps its back link in the address")
            page.goto(url + "#/tools/logsheet?name=" + "W" * 5000)
            page.wait_for_selector(".logsheet-svg")
            check(len(page.locator("#tool-form input >> nth=0").input_value()) == 200, "a very long name from a link is cut")

            # Dutch grid (RD) in the converter
            page.goto(url + "#/tools/convert?text=155000%20463000&system=rd")
            page.wait_for_selector("#tool-output .rows")
            out = page.locator("#tool-output").inner_text()
            check("N 52° 09.310 E 005° 23.232" in out and "X 155000 Y 463000" in out, "RD grid numbers convert both ways")
            # F-047: Brainfuck runs, incomplete coordinates list the candidates and link them to the map
            import urllib.parse as _u
            page.goto(url + "#/tools/brainfuck?text=" + _u.quote("++++++++[>+++++++++<-]>.+."))
            page.wait_for_selector("#tool-output")
            check(wait_until(lambda: "HI" in page.locator("#tool-output").inner_text()), "Brainfuck prints what the program writes")
            page.goto(url + "#/tools/incomplete?text=" + _u.quote("N 59° 51.78? E 017° 38.164"))
            check(wait_until(lambda: "10 of 10" in page.locator("#tool-output").inner_text()), "incomplete coordinates list every candidate")
            link = page.get_by_role("link", name="Show all on the map")
            check(link.count() == 1 and link.get_attribute("href").count(";") == 9, "the candidates link to the map together")
        ctx.close()

    # Swedish: every new text is translated
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="sv-SE")
    ctx.add_init_script("window.__pbMissing = new Set()")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Only text from the extras pages counts: the app shell is loaded first and its list cleared.
    page.goto(url + "#/tools")
    page.wait_for_selector("#view-tools", state="visible")
    page.evaluate("window.__pbMissing.clear()")
    page.goto(url + "#/tools/qrcode?text=Hej")
    page.wait_for_selector(".qr-svg")
    page.goto(url + "#/tools/sudoku?text=" + SUDOKU)
    page.wait_for_selector(".sudoku-solution")
    page.click("#sudoku-solve")
    page.fill("#sudoku-text", "12")
    page.goto(url + "#/tools/logsheet?code=GC1&layout=boxes")
    page.wait_for_selector(".logsheet-svg")
    page.goto(url + "#/tools/convert?text=155000%20463000&system=rd")
    page.wait_for_selector("#tool-output .rows")
    page.goto(url + "#/tools/sudoku")
    page.wait_for_selector(".sudoku__cell")
    page.fill("#sudoku-text", SUDOKU)
    page.click("#sudoku-solve")
    page.wait_for_selector(".sudoku-solution")
    check(page.locator("#h-tool").inner_text() == "Sudokulösare" and "En lösning." in page.locator("#tool-output").inner_text(), "the sudoku page is in Swedish")
    page.screenshot(path=str(OUT / "phone-tool-sudoku-sv.png"), full_page=True)
    missing = [m for m in page.evaluate("Array.from(window.__pbMissing)") if re.search(r"[A-Za-z]{3}", m)]
    check(not missing, "the extras have no untranslated text" + (f": {missing}" if missing else ""))
    ctx.close()


def run():
    OUT.mkdir(parents=True, exist_ok=True)
    check_release_files()
    httpd, url = serve()
    errors = []
    state = {"offline": False}  # network errors are expected while offline (e.g. the update check)
    with sync_playwright() as p:
        browser = launch(p)

        print("Phone (390x844)")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True,
                                  geolocation={"latitude": 59.8580, "longitude": 17.6380, "accuracy": 6},
                                  permissions=["geolocation", "accelerometer", "gyroscope", "magnetometer"])
        stub_tiles(ctx)
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and not state["offline"] and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_load_state("networkidle")
        check(page.locator("#view-tools").is_visible(), "Tools view shows by default")
        check(page.locator(".mainnav").bounding_box()["y"] > 700, "navigation sits at the bottom")
        check(page.locator(".topbar .brand").is_visible() and page.locator("#lang-chip").count() == 0, "a main tab shows the logo, without the language chip (UI-02)")
        check(page.locator('.navlink[data-route="more"]').inner_text().strip() == "Settings", "the last tab is named Settings (UI-19)")
        check(page.locator('.navlink').first.get_attribute("data-route") == "tools" and page.locator('.navlink[data-route="solve"]').inner_text().strip() == "Brain", "Tools is the first tab and the solver tab is named Brain")
        page.screenshot(path=str(OUT / "phone-solve.png"))
        check_no_stray_text(page, "the Solve tab")

        for route, view in [("tools", "#view-tools"), ("map", "#view-map"), ("caches", "#view-caches"), ("more", "#view-more")]:
            page.click(f'.navlink[data-route="{route}"]')
            page.wait_for_selector(view, state="visible", timeout=3000)
            check(page.locator(view).is_visible(), f"{route} view opens from the menu")
            check(page.locator(f'.navlink[data-route="{route}"]').get_attribute("aria-current") == "page", f"{route} is marked as current")
            if route == "caches":
                link_box = page.locator('.navlink[data-route="caches"]').bounding_box()
                check(wait_until(lambda: abs(page.locator("#nav-marker").bounding_box()["x"] + 14 - (link_box["x"] + link_box["width"] / 2)) < 3),
                      "the orange marker glides to the active tab (F-039)")
            page.screenshot(path=str(OUT / f"phone-{route}.png"))
            check_no_stray_text(page, f"the {route} tab")
            if route == "map":
                # UI-08: the map fills the screen down to the menu, with Layers and My position on it
                wrap = page.locator("#map-wrap").bounding_box()
                nav_top = page.locator(".mainnav").bounding_box()["y"]
                check(wrap["y"] <= 1 and abs(wrap["y"] + wrap["height"] - nav_top) <= 4 and wrap["width"] >= 389,
                      "the map fills the screen from the top to the menu (UI-08)")
                check(page.locator("#map-layers-btn").is_visible() and page.locator("#map-locate").is_visible() and not page.locator("#map-panel").is_visible(),
                      "the map's layers sit behind a button (UI-08)")
                zin = page.locator("#map-zoom-in").bounding_box()
                check(page.locator("#map-zoom-out").is_visible() and zin["x"] > wrap["width"] - 90 and zin["y"] > wrap["height"] / 2,
                      "the map buttons sit together at the bottom right (F-045)")
            if route == "caches":
                # UI-15: an empty list explains itself and has the way on inside the box
                check(page.locator("#cache-list .empty-state").is_visible() and page.locator("#cache-list .empty-state #new-cache").is_visible(),
                      "an empty folder list has New cache inside its box (UI-15)")

        # Solve: the auto-solver with the spoiler guard
        page.click('.navlink[data-route="solve"]')
        page.fill("#clue", "ABEGU SVSGL AVAR")
        page.click("#solve-btn")
        first = page.locator(".result").first
        check("ROT13" in first.locator(".result__name").inner_text(), "solver ranks ROT13 first")
        check(page.locator(".result").count() == 1 and page.locator(".result-row").count() == 7, "one card for the best guess, the next seven as short rows (UI-03)")
        check(first.locator(".spoiler__text").is_visible() and first.locator(".result__output:not(.spoiler__text)").count() == 0, "the answer is hidden behind the spoiler guard")
        check_no_stray_text(page, "the Solve results")
        first.locator("button", has_text="Just a hint").click()
        check(first.locator(".hint-box").is_visible(), "a hint can be shown")
        first.get_by_role("button", name=re.compile("Show the answer")).click()
        check(first.locator(".result__output").inner_text() == "NORTH FIFTY NINE", "the answer shows after a tap")
        row = page.locator(".result-row").first
        row.locator(".result-row__head").click()
        check(row.locator(".result-row__head").get_attribute("aria-expanded") == "true" and row.locator(".spoiler__text").is_visible()
              and row.get_by_role("button", name=re.compile("Show the answer")).is_visible(), "an opened row keeps its answer hidden until Show")
        check(page.locator(".result-more").is_visible(), "lower guesses are behind Show more")
        page.screenshot(path=str(OUT / "phone-solve-result.png"))
        check_no_stray_text(page, "an opened result row")
        # UI-13: no method fits: tools for what it looks like
        page.fill("#clue", "99999 88888")
        page.click("#solve-btn")
        check(page.locator("#solve-results .empty--help a", has_text="Letters ↔ numbers (A=1)").is_visible()
              and page.locator("#solve-results a", has_text="All number tools").get_attribute("href") == "#/tools?group=numbers", "with no result, Solve suggests number tools")
        page.locator("#solve-results a", has_text="All number tools").click()
        page.wait_for_selector("#view-tools", state="visible")
        check(page.locator("#tools-list-title").inner_text() == "Numbers tools" and page.locator("#tools-list a", has_text="Roman numerals").is_visible(), "the link opens the number tools")
        page.goto(url + "#/solve")

        # Keyless solvers (F-016): the Solve tab finds a Vigenère key, and the
        # substitution solver runs in slices while the page stays usable.
        plain = ("Behind the old school there is a narrow lane that leads down to the river. Walk along the water until "
                 "you reach a wooden pier with a green railing. Count the posts on the left side and multiply the number by four. "
                 "The box is hidden under a flat stone near the third willow tree.")
        key = [ord(c) - 65 for c in "GEOCACHE"]
        vig, n = "", 0
        for ch in plain:
            if ch.isalpha():
                base = 65 if ch.isupper() else 97
                vig += chr((ord(ch) - base + key[n % len(key)]) % 26 + base)
                n += 1
            else:
                vig += ch
        page.fill("#clue", vig)
        page.click("#solve-btn")
        first = page.locator(".result").first
        check(first.locator(".result__name").inner_text() == "Vigenère without a key", "the Solve tab finds a Vigenère text without its key")
        check(first.locator(".spoiler__text").is_visible(), "the keyless answer is behind the spoiler guard too")
        first.get_by_role("button", name=re.compile("Show the answer")).click()
        check(first.locator(".result__output").inner_text() == plain, "the Vigenère answer is right")
        lower = "abcdefghijklmnopqrstuvwxyz"
        mixed = "qwertyuiopasdfghjklzxcvbnm"
        cipher = plain.translate(str.maketrans(lower + lower.upper(), mixed + mixed.upper()))
        page.goto(url + "#/tools/subsolve?alphabet=en&text=" + urllib.parse.quote(cipher))
        page.wait_for_selector("#view-tool", state="visible")
        check(page.get_by_role("button", name="Stop").is_visible(), "the substitution solver starts on a sent text")
        page.get_by_label("Fixed letters").fill("Z=T")
        check(page.get_by_label("Fixed letters").input_value() == "Z=T", "the page takes typing while the solver runs")
        found = wait_until(lambda: page.locator("#tool-output .output__text").inner_text() == plain, seconds=10)
        check(found, "the substitution solver finds the plain text")
        page.get_by_role("button", name="Stop").click()
        check(page.get_by_role("button", name="Continue").is_enabled(), "the solver stops and can continue")
        page.screenshot(path=str(OUT / "phone-tool-subsolve.png"), full_page=True)

        # Tools: search, a tool page, a group and a cheat sheet
        page.click('.navlink[data-route="tools"]')
        page.fill("#tool-search", "morse")
        check(page.locator("#tools-list a", has_text="Morse code").is_visible(), "tool search finds Morse")
        page.locator("#tools-list a", has_text="Morse code").click()
        page.wait_for_selector("#view-tool", state="visible")
        page.fill("#tool-form textarea", "... --- ...")
        page.wait_for_timeout(400)
        check(page.locator("#tool-output").inner_text().strip().startswith("SOS"), "Morse tool decodes")
        check(not page.locator(".topbar").is_visible() and page.locator("#tool-back").is_visible(), "a tool page has one row with the back arrow and the title (UI-02)")
        page.screenshot(path=str(OUT / "phone-tool-morse.png"))
        check_no_stray_text(page, "a tool page")
        # Chains (F-011): with the text field still focused, one tap sends the result on
        page.get_by_role("button", name="Send to a tool").click()
        page.wait_for_selector("dialog.sheet")
        page.fill("dialog.sheet input[type=search]", "rot13")
        page.locator("dialog.sheet .tool-link").first.click()
        page.wait_for_selector("#view-tool", state="visible")
        # The tool page is already visible: wait for the new tool, not just the view.
        wait_until(lambda: page.locator("#h-tool").inner_text() == "ROT13", seconds=3)
        check(page.locator("#h-tool").inner_text() == "ROT13" and page.locator("#tool-form textarea").input_value() == "SOS",
              "a result goes into the next tool")
        page.locator("#tool-back").click()
        wait_until(lambda: page.locator("#h-tool").inner_text() == "Morse code", seconds=3)
        check(page.locator("#h-tool").inner_text() == "Morse code" and page.locator("#tool-form textarea").input_value() == "... --- ...",
              "back returns to the first tool with its input")
        page.goto(url + "#/tools/convert?text=N%2059%C2%B0%2051.787%20E%20017%C2%B0%2038.164")
        page.wait_for_selector("#view-tool", state="visible")
        wait_until(lambda: "6639104" in page.locator("#tool-output").inner_text(), seconds=3)
        check("6639104" in page.locator("#tool-output").inner_text(), "coordinate converter shows SWEREF 99")
        page.goto(url + "#/tools")
        page.fill("#tool-search", "")
        check(page.locator("#tools-recent a", has_text="Morse code").is_visible(), "recently used tools are listed (UI-09)")
        page.fill("#tool-search", "morce")
        check(page.locator("#tools-none").is_visible() and page.locator("#tools-none a", has_text="Morse code").is_visible()
              and page.locator("#tools-none button", has_text="Try it in Solve").is_visible(), "a search with no hit offers close matches and Solve (UI-13)")
        page.fill("#tool-search", "")
        page.locator('[data-group="text"]').click()
        check(page.locator('#tools-list a[href="#/tools/vigenere"]').is_visible(), "a group lists its tools")
        check(page.locator("#tools-list .tool-section__title", has_text="Automatic solvers").is_visible()
              and not page.locator('#tools-list a[href="#/tools/bwt"]').is_visible(), "a group has sub-headings, and the rarer ciphers fold away")
        page.locator("#tools-list summary").click()
        check(wait_until(lambda: page.locator('#tools-list a[href="#/tools/bwt"]').is_visible()), "the folded ciphers open")
        page.goto(url + "#/tools/caesar?text=NBJMDBSB%20HSFFUJOHT")
        page.wait_for_selector("#tool-output table")
        check("MAILCARA GREETINGS" in page.locator("#tool-output tr.is-likely").inner_text() and page.locator("#tool-output .likely-badge").count() == 1,
              "Caesar marks the shift that reads as real words (UI-16)")
        check(page.locator("#tool-output th").first.inner_text().strip().upper() == "SHIFT", "the Caesar column is called Shift (UI-20)")
        page.goto(url + "#/tools/exif")
        page.wait_for_selector("#view-tool .media-file")
        wait_until(lambda: page.locator("#tool-more").is_visible(), seconds=3)  # measured on the next frame
        check(page.locator("#tool-more").is_visible() and page.locator("#tool-desc").evaluate("e => e.scrollHeight > e.clientHeight"), "a long description is cut to two lines (UI-10)")
        page.locator("#tool-more").click()
        check(page.locator("#tool-more").get_attribute("aria-expanded") == "true" and page.locator("#tool-desc").evaluate("e => e.scrollHeight <= e.clientHeight + 1"), "More about this tool shows the rest")
        page.goto(url + "#/tools")
        page.locator("#cheat-row a", has_text="NATO").click()
        page.wait_for_selector("#view-tool table", state="visible")
        check("Bravo" in page.locator("#tool-output").inner_text(), "cheat sheet shows a table")

        # Symbol alphabets (F-009): tap symbols to decode, see text in symbols, search by appearance
        page.goto(url + "#/tools/pigpen")
        page.wait_for_selector("#view-tool .symkey", state="visible")
        for ch in "GEO":
            page.get_by_role("button", name=f"Pigpen: {ch}", exact=True).click()
        page.get_by_role("button", name="Space", exact=True).click()
        page.get_by_role("button", name="Pigpen: X", exact=True).click()
        page.get_by_role("button", name="Delete the last symbol").click()
        page.get_by_role("button", name="Pigpen: A", exact=True).click()
        check(page.locator("#tool-form textarea").input_value() == "GEO A", "tapping symbols builds the text")
        check(page.locator("#tool-output .output__text").inner_text() == "GEO A", "the decoded text is the result")
        check(page.locator("#tool-output .symstrip svg").count() == 4, "the text is shown in symbols too")
        key = page.locator(".symkey").first.bounding_box()
        check(key["width"] >= 44 and key["height"] >= 44, "symbol keys are at least 44 px")
        page.locator(".symkey").first.focus()
        page.keyboard.press("ArrowRight")
        check(page.evaluate("document.activeElement.getAttribute('aria-label')") == "Pigpen: B", "arrow keys move between the symbol keys")
        page.screenshot(path=str(OUT / "phone-tool-pigpen.png"), full_page=True)
        page.get_by_role("button", name="Send to a tool").click()
        page.wait_for_selector("dialog.sheet")
        page.fill("dialog.sheet input[type=search]", "rot13")
        page.locator("dialog.sheet .tool-link").first.click()
        page.wait_for_selector("#view-tool", state="visible")
        wait_until(lambda: page.locator("#h-tool").inner_text() == "ROT13", seconds=3)
        check(page.locator("#tool-form textarea").input_value() == "GEO A", "decoded symbols can be sent to another tool")
        page.goto(url + "#/tools/runes?text=thing")
        page.wait_for_selector("#tool-output .symstrip")
        check(page.locator("#tool-output .symstrip svg").count() == 3, "typed text is shown in symbols (TH, I, NG)")
        page.goto(url + "#/tools/symbolsearch")
        page.wait_for_selector("#tool-form .symtag")
        page.get_by_role("button", name="Flag", exact=True).click()
        page.get_by_role("button", name="Circle or ring", exact=True).click()
        check("1 symbol has these traits" in page.locator("#tool-output").inner_text(), "appearance search narrows to one symbol")
        page.screenshot(path=str(OUT / "phone-symbol-search.png"), full_page=True)
        page.get_by_role("link", name="Signal flags: I").click()
        page.wait_for_selector("#view-tool .symkey")
        wait_until(lambda: page.locator("#h-tool").inner_text() == "Signal flags", seconds=3)
        check(page.locator("#h-tool").inner_text() == "Signal flags" and page.locator("#tool-form textarea").input_value() == "I", "a match opens its alphabet with the letter")
        page.locator("#tool-back").click()
        page.wait_for_selector("#tool-form .symtag")
        check(page.get_by_role("button", name="Flag", exact=True).get_attribute("aria-pressed") == "true", "back returns to the search with the traits kept")
        page.goto(url + "#/tools/sheet-symbols")
        page.wait_for_selector(".symsheet")
        check(page.locator(".symsheet .symkeys").count() == 12, "the cheat sheet shows all twelve alphabets")

        # F-030: Hexahue keypad, seven-segment picker, resistor and colour tools
        page.goto(url + "#/tools/hexahue")
        page.wait_for_selector("#view-tool .symkey", state="visible")
        page.get_by_role("button", name="Hexahue: A", exact=True).click()
        page.get_by_role("button", name="Hexahue: 7", exact=True).click()
        check(page.locator("#tool-form textarea").input_value() == "A7", "hexahue keys build the text")
        check(page.locator("#tool-output .symstrip svg").count() == 2, "hexahue text is drawn as blocks")
        page.goto(url + "#/tools/sevensegment")
        page.wait_for_selector(".segpick__seg")
        for seg in "bc":
            page.locator(f'.segpick__seg[aria-label^="Segment {seg} "]').click()
        check("1" in page.locator(".segpick__status").inner_text(), "lit segments b and c make a 1")
        page.get_by_role("button", name="Add 1").click()
        check(page.locator("#tool-form textarea").input_value() == "1", "the picked character is added to the text")
        seg_box = page.locator(".segpick__seg .segpick__hit").first.bounding_box()
        check(seg_box["width"] >= 44 or seg_box["height"] >= 44, "segments are big enough to tap")
        page.screenshot(path=str(OUT / "phone-sevensegment.png"), full_page=True)
        page.goto(url + "#/tools/resistor")
        page.wait_for_selector(".colourkey")
        for colour in ["Brown", "Black", "Red", "Gold"]:
            page.get_by_role("button", name=f"Add {colour.lower()}", exact=True).click()
        check("1 kΩ" in page.locator("#tool-output").inner_text(), "tapped colour bands give the resistor value")
        check(page.locator("#tool-output svg.resistor").count() == 1, "the resistor is drawn")
        page.screenshot(path=str(OUT / "phone-resistor.png"), full_page=True)
        page.goto(url + "#/tools/colour?text=tomato")
        page.wait_for_selector("#tool-output .swatch")
        check("#ff6347" in page.locator("#tool-output").inner_text(), "colour names convert to hex")
        page.screenshot(path=str(OUT / "phone-colour.png"), full_page=True)
        page.goto(url + "#/tools/sheet-elements")
        page.wait_for_selector("#tool-output table")
        check(page.locator("#tool-output tbody tr").count() == 118, "the periodic table lists 118 elements")

        # Caches: a folder with a formula, kept after reload
        page.click('.navlink[data-route="caches"]')
        page.click("#new-cache")
        page.wait_for_selector("#view-cache", state="visible")
        check_no_stray_text(page, "a new, empty folder")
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
        check(page.locator("#final-area .final-stamp--new").count() == 1, "a finished final gets a stamp, pressed in once (UI-25)")
        page.locator("#final-area button", has_text="Save as final").click()
        page.screenshot(path=str(OUT / "phone-cache.png"), full_page=True)
        page.wait_for_timeout(500)
        page.reload(); page.wait_for_load_state("networkidle")
        page.wait_for_selector("#view-cache", state="visible")
        check(page.get_by_label("Value of F").input_value() == "6", "the folder is kept after reload")
        # UI-06: formula and final first; the cache details are folded away once filled in
        order = page.evaluate("['#h-formula', '#final-area', '#folder-details'].map((s) => document.querySelector(s).getBoundingClientRect().top)")
        check(order == sorted(order) and not page.locator("#folder-details").evaluate("d => d.open"),
              "a folder starts with the formula and final, its details folded (UI-06)")
        check("Solved" in page.locator("#cache-sub").inner_text() and page.locator(".final-stamp").count() == 1
              and page.locator(".final-stamp--new").count() == 0, "the line under the title shows the status; the stamp is not pressed again")
        page.locator("#cache-edit").click()
        check(page.locator("#folder-details").evaluate("d => d.open") and wait_until(lambda: page.evaluate("document.activeElement === document.querySelector('#folder-details input')")),
              "the pencil opens the cache details")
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

        # Imported caches (F-018): a Pocket Query zip, the cache page, a folder from it, a solved list
        page.goto(url + "#/imported")
        page.wait_for_selector("#view-imported", state="visible")
        page.wait_for_selector("#imp-card.import-card--empty")
        check(page.locator("#imp-intro").is_visible() and page.locator("#imp-card label[for='gpx-input']").is_visible(),
              "with nothing imported, the import card is the empty state with the button inside (UI-15)")
        check(not page.locator("#imp-fieldnotes").is_visible(), "no log drafts button when there are no logs (UI-23)")
        page.set_input_files("#gpx-input", files=[{"name": "99_Smoke_PQ.zip", "mimeType": "application/zip", "buffer": pq_zip()}])
        sheet = page.locator("dialog.sheet[open]")
        sheet.wait_for(timeout=5000)
        check("3 caches and 2 waypoints" in sheet.inner_text(), "the import sheet counts caches and waypoints")
        sheet.get_by_role("button", name="Import", exact=True).click()
        page.locator("#imp-list .cache-card").first.wait_for(timeout=5000)
        check(page.locator("#imp-list .cache-card").count() == 3, "imported caches are listed")
        check(page.locator("#toast-text").inner_text() == "3 caches imported" and page.locator("#toast-action").inner_text() == "Show", "the import message is in plain words (UI-18)")
        page.screenshot(path=str(OUT / "phone-imported.png"))
        check_no_stray_text(page, "the imported list")
        # UI-05: the import card shrinks to one row and the list starts high up; filters sit behind a button
        check(page.locator("#imp-card.import-card--compact").count() == 1 and not page.locator("#imp-intro").is_visible()
              and page.locator("#imp-summary").inner_text().startswith("3 caches"), "after an import the import card is one row (UI-05)")
        check(page.locator("#imp-list .cache-card").first.bounding_box()["y"] < 500, "the first imported cache shows in the upper part of the screen (UI-05)")
        check(not page.locator("#imp-types").is_visible() and not page.locator("#imp-status").is_visible(), "type, status and sort are not on the page itself (UI-05)")
        # UI-17: no "Not started" label on the cards
        check(page.locator("#imp-list .status--none").count() == 0 and "Not started" not in page.locator("#imp-list").inner_text(),
              "cache cards show no 'Not started' label (UI-17)")
        page.click("#imp-filter-btn")
        sheet = page.locator("dialog.sheet[open]")
        sheet.wait_for(timeout=3000)
        check(sheet.locator("#imp-types").is_visible() and sheet.locator("#imp-status").is_visible() and sheet.locator("#imp-sort").is_visible(),
              "the Filter button opens type, status and sort (UI-05)")
        sheet.locator('#imp-types [data-type="Multi"]').click()
        wait_until(lambda: page.locator("#imp-list .cache-card").count() == 1)
        check(page.locator("#imp-list .cache-card").count() == 1 and sheet.locator("#imp-filter-done").inner_text() == "Show 1 cache",
              "a type filter works from the sheet and counts what it shows")
        sheet.locator("#imp-filter-done").click()
        page.wait_for_selector("dialog.sheet", state="detached", timeout=3000)
        check(page.locator("#imp-active .chip").inner_text().strip() == "Multi" and "(1)" in page.locator("#imp-filter-btn").inner_text(),
              "an active filter shows as a chip and on the Filter button")
        page.locator("#imp-active .chip").click()
        wait_until(lambda: page.locator("#imp-list .cache-card").count() == 3)
        check(page.locator("#imp-list .cache-card").count() == 3 and not page.locator("#imp-active").is_visible(), "tapping the chip removes the filter")
        page.click('.navlink[data-route="solve"]')
        page.wait_for_selector("#view-solve", state="visible")
        check(not page.locator("#toast").evaluate("e => e.classList.contains('is-visible')"), "the message does not follow to another tab (UI-18)")
        page.goto(url + "#/imported")
        page.wait_for_selector("#imp-list .cache-card")
        page.fill("#imp-search", "multi")
        page.wait_for_timeout(400)
        check(page.locator("#imp-list .cache-card").count() == 1, "search filters the list")
        page.fill("#imp-search", "")
        page.goto(url + "#/gc/GCTEST1")
        page.wait_for_selector("#view-gc", state="visible")
        check(page.locator("#h-gc").inner_text() == "Smoke mystery", "the cache page opens")
        check(page.evaluate("window.__pwned === undefined"), "scripts in a listing never run")
        check(page.locator("#gc-desc script, #gc-desc img, #gc-desc [onerror]").count() == 0, "scripts and pictures are not put in the page")
        check(page.locator("#gc-desc a[href^='javascript']").count() == 0 and page.locator("#gc-desc a[href='https://example.org/']").count() == 1, "only safe links are kept")
        check(page.locator(".listing__img").count() == 1, "a picture becomes a link")
        check(page.locator(".listing__hidden.is-guarded").count() == 1, "text the owner hid is found and blurred")
        check("count the steps" in page.locator(".gc-details").first.text_content(), "comments in the page source are listed")
        check(page.locator(".hint-box").count() == 0, "the hint is hidden behind the spoiler guard")
        check(page.locator("#gc-page .button--primary").count() == 1, "the cache page has one green main button (UI-12)")
        # UI-04: what you need to solve first; status, note and logging in "My log" further down
        order = page.evaluate("['.gc-coord', '#h-gc-hint', '#h-gc-desc', '#h-gc-wpts', '.gc-actions', '#h-gc-log', '#h-gc-logs'].map((s) => document.querySelector(s).getBoundingClientRect().top)")
        check(order == sorted(order), "the cache page shows coordinate, hint, description, waypoints, tools, then My log (UI-04)")
        check(page.locator(".gc-coord .button--primary", has_text="Navigate").count() == 1, "Navigate sits with the coordinate")
        check(page.locator(".gc-log [data-status]").count() == 4 and page.locator(".gc-log #gc-note").count() == 1, "status and note are in My log")
        check(page.locator("#gc-page [data-log]").count() == 0 and page.locator("#gc-nm").count() == 0 and page.locator("#gc-log-more").is_visible(),
              "Log as waits until there is something to log (UI-04)")
        page.get_by_role("button", name="Show the hint").click()
        check(page.locator(".hint-box").inner_text() == "Look under the bench", "the hint shows after a tap")
        page.screenshot(path=str(OUT / "phone-gc.png"), full_page=True)
        check_no_stray_text(page, "a cache page")
        # F-036: the hidden-clue search runs only on a tap and finds the coded line
        check(page.locator(".gc-clue").count() == 0, "the clue search does not run by itself")
        page.get_by_role("button", name="Search for hidden clues").click()
        page.wait_for_selector(".gc-clue", timeout=5000)
        clue = page.locator(".gc-clue", has_text="TSFVH HPJZC BKNG")
        check(clue.count() == 1, "the clue search finds the coded line in the listing")
        clue.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "phone-gc-clues.png"))
        clue.get_by_role("button", name="Send to a tool").click()
        page.wait_for_selector("dialog.sheet")
        page.fill("dialog.sheet input[type=search]", "vigen")
        page.locator("dialog.sheet .tool-link").first.click()
        page.wait_for_selector("#view-tool", state="visible")
        wait_until(lambda: page.locator("#tool-form textarea").count() > 0 and page.locator("#tool-form textarea").first.input_value() == "TSFVH HPJZC BKNG", seconds=3)
        check(page.locator("#tool-form textarea").first.input_value() == "TSFVH HPJZC BKNG"
              and page.locator("#tool-back").get_attribute("href") == "#/gc/GCTEST1", "a clue goes into a tool, and back returns to the cache")
        page.locator("#tool-back").click()
        page.wait_for_selector("#view-gc", state="visible")
        check(page.locator(".hint-box").count() == 0, "a new visit to the cache page hides the hint again")
        page.get_by_role("button", name="Show the hint").click()
        page.locator('#gc-page [data-status="solved"]').click()
        page.wait_for_selector('#gc-page [data-status="solved"][aria-pressed="true"]', timeout=3000)
        check(page.locator('#gc-page [data-status="solved"]').get_attribute("aria-pressed") == "true", "a cache can be marked solved")
        check(page.locator(".hint-box").count() == 1, "a shown hint stays shown when the page changes (B-003)")
        page.get_by_role("button", name="Solve in a folder").click()
        page.wait_for_selector("#view-cache", state="visible")
        page.wait_for_selector("mark.mark-formula", timeout=3000)
        check(page.locator('[data-key="mode-paste"]').get_attribute("aria-pressed") == "true", "a folder from a listing opens in paste mode")
        check(page.locator("mark.mark-formula").count() >= 1, "the formula in the listing is found")
        check(page.locator(".folder-links a", has_text="imported listing").count() == 1, "the folder links back to the listing")
        page.goto(url + "#/gc/GCTEST2")
        page.wait_for_selector("#view-gc", state="visible")
        check([t.strip() for t in page.locator(".wpt__prefix").all_inner_texts()] == ["S1", "S2"], "waypoints are listed in order")
        page.goto(url + "#/imported")
        page.set_input_files("#gpx-input", files=[{"name": "PB_Solved.gpx", "mimeType": "application/gpx+xml", "buffer": SOLVED_LIST.encode()}])
        sheet = page.locator("dialog.sheet[open]")
        sheet.wait_for(timeout=5000)
        check(page.locator("#imp-mark-solved").is_checked(), "a file named solved is offered as solved")
        sheet.get_by_role("button", name="Import", exact=True).click()
        page.wait_for_timeout(500)
        page.goto(url + "#/gc/GCTEST1")
        page.wait_for_selector("#view-gc", state="visible")
        check("your corrected coordinates" in page.locator(".gc-coord").inner_text().lower() and "51.156" in page.locator(".gc-coord").inner_text(), "a solved list sets corrected coordinates")
        page.set_input_files("#gpx-input", files=[{"name": "geocaching.loc", "mimeType": "application/xml", "buffer": b"<?xml version='1.0'?><loc version='1.0'></loc>"}])
        page.wait_for_timeout(300)
        check("LOC file" in page.locator("#toast-text").inner_text(), "a LOC file gets a clear message")

        # Ask Claude (F-021, F-032): hidden without a key, then a key and one request (answer is made up, no network)
        check(page.get_by_role("button", name="Ask Claude").count() == 0, "without a key, the cache page has no Ask Claude button")
        page.goto(url + "#/solve")
        page.wait_for_selector("#view-solve", state="visible")
        check(not page.locator("#solve-ask").is_visible(), "without a key, the Solve tab has no Ask Claude button")
        page.goto(url + "#/more")
        page.wait_for_selector("#view-more", state="visible")
        page.fill("#set-claude-key", "sk-ant-test-0123456789abcdef")
        page.keyboard.press("Enter")
        check("ends in …cdef" in page.locator("#claude-key-state").inner_text(), "the key is saved on the device")
        page.goto(url + "#/solve")
        page.wait_for_selector("#view-solve", state="visible")
        check(wait_until(lambda: page.locator("#solve-ask").is_visible()), "with a key, the Solve tab shows Ask Claude")
        sent = {}
        def answer_claude(route):
            if route.request.method == "OPTIONS":
                route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST"})
                return
            sent["headers"] = route.request.headers
            sent["body"] = json.loads(route.request.post_data)
            route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(CLAUDE_ANSWER))
        page.route("https://api.anthropic.com/**", answer_claude)
        page.goto(url + "#/gc/GCTEST1")
        page.wait_for_selector("#view-gc", state="visible")
        page.get_by_role("button", name="Ask Claude").click()
        sheet = page.locator("dialog.sheet[open]")
        check("Text from geocaching.com: GCTEST1" in sheet.inner_text(), "the sheet says the text comes from geocaching.com")
        check("at most for this question" in sheet.inner_text(), "the sheet shows the most it can cost")
        check(not sent, "nothing is sent before tapping Send")
        sheet.get_by_role("button", name="Send to Claude").click()
        sheet.locator(".ladder").wait_for(timeout=5000)
        check(sent["headers"].get("x-api-key") == "sk-ant-test-0123456789abcdef" and sent["headers"].get("anthropic-dangerous-direct-browser-access") == "true", "the request goes straight to Anthropic with the user's key")
        check("GCTEST1" in sent["body"]["messages"][0]["content"] and "TSFVH" in sent["body"]["messages"][0]["content"], "the listing text is sent")
        check("tool_choice" not in sent["body"] and sent["body"]["output_config"]["format"]["type"] == "json_schema", "the answer is asked for as JSON, not a forced tool (B-001)")
        check("NORTH FIFTY NINE" not in sheet.inner_text(), "the answer is not shown before the steps")
        sheet.get_by_role("button", name=re.compile("Show step 1")).click()
        check("Look at the text the owner hid." in sheet.inner_text(), "step 1 of the hint ladder shows")
        sheet.get_by_role("button", name=re.compile("Show step 2")).click()
        sheet.get_by_role("button", name=re.compile("Show step 3")).click()
        check("The next button shows the final answer." in sheet.inner_text(), "the full reveal is clearly marked")
        sheet.get_by_role("button", name="Reveal the full solution").click()
        check("NORTH FIFTY NINE" in sheet.inner_text() and "Checked on this device" in sheet.inner_text(), "the full solution is checked on the device")
        page.screenshot(path=str(OUT / "phone-ask-claude.png"))
        sheet.get_by_role("button", name="Close").click()
        page.goto(url + "#/more")
        page.click("#claude-remove")
        check("No key saved" in page.locator("#claude-key-state").inner_text(), "the key can be removed")
        page.unroute("https://api.anthropic.com/**")

        # Caching mode (F-022, F-024): events, waypoint order, own waypoints, status, route on the map, navigation
        page.goto(url + "#/imported")
        page.wait_for_selector("#view-imported", state="visible")
        check(page.locator("#imp-events-link").is_visible(), "the import page links to the events")
        page.click("#imp-events-link")
        page.wait_for_selector("#view-events", state="visible")
        check("No upcoming events" in page.locator("#ev-list").inner_text(), "an old event is not shown as upcoming")
        page.screenshot(path=str(OUT / "phone-events-empty.png"))
        page.locator("#ev-list .empty-state button", has_text="Show past events").click()
        check(page.locator("#ev-past").is_checked(), "the empty events list offers the past events (UI-15)")
        page.wait_for_selector("#ev-list .event-card", timeout=3000)
        check("Smoke event" in page.locator("#ev-list").inner_text(), "past events show on request")
        page.goto(url + "#/gc/GCTEST2")
        page.wait_for_selector("#view-gc", state="visible")
        page.locator('[data-key="down-S1TEST2"]').click()
        wait_until(lambda: page.locator(".wpt__prefix").first.inner_text().strip() == "S2")
        check([t.strip() for t in page.locator(".wpt__prefix").all_inner_texts()] == ["S2", "S1"], "waypoints can be put in another order")
        page.locator(".gc-add summary").click()
        page.fill("#gc-add-name", "My stage")
        page.fill("#gc-add-coord", "N 59° 51.900 E 017° 38.600")
        page.locator(".gc-add").get_by_role("button", name="Add", exact=True).click()
        page.wait_for_selector(".wpt--mine", timeout=3000)
        check("My stage" in page.locator(".wpt--mine").inner_text(), "a waypoint can be added by hand")
        page.locator('#gc-page [data-status="dnf"]').click()
        page.wait_for_selector('#gc-page [data-status="dnf"][aria-pressed="true"]', timeout=3000)
        page.fill("#gc-note", "Looked under every bench")
        page.locator("#gc-note").blur()
        page.wait_for_timeout(300)
        page.reload(); page.wait_for_selector("#gc-note")
        check(page.locator("#gc-note").input_value() == "Looked under every bench", "the field note is kept")
        # Field notes (F-019): "Did not find" picked the log type; a Needs maintenance tick adds a line
        check(page.locator('#gc-page [data-log="dnf"]').get_attribute("aria-pressed") == "true", "marking not found picks the log type")
        check(page.locator("#gc-nm").is_visible(), "Log as and Needs maintenance show once the cache is marked not found")
        page.locator("#gc-nm").check()
        page.wait_for_selector("#gc-nm-text", timeout=3000)
        page.fill("#gc-nm-text", 'The "lid" is broken')
        page.locator("#gc-nm-text").blur()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "phone-gc-log.png"))
        page.goto(url + "#/imported")
        page.wait_for_selector("#imp-fieldnotes")
        wait_until(lambda: "(1 new)" in page.locator("#imp-fieldnotes").inner_text())
        check(page.locator("#imp-fieldnotes").inner_text().strip() == "Log drafts (1 new)", "the log drafts link shows how many logs are new (UI-23)")
        page.locator("#imp-fieldnotes").click()
        page.wait_for_selector("dialog.sheet")
        page.screenshot(path=str(OUT / "phone-fieldnotes.png"))
        with page.expect_download() as dl:
            page.get_by_role("button", name="Save the file").click()
        notes = Path(dl.value.path()).read_bytes()
        text = notes.decode("utf-16")
        check(notes[:2] == b"\xff\xfe" and "GCTEST2," in text and ",Didn't find it,\"Looked under every bench\"" in text
              and ",Needs Maintenance,\"The 'lid' is broken\"" in text, "the field notes file holds the logs in Garmin's format")
        page.get_by_role("button", name="Yes, it is saved").click()
        page.wait_for_selector("dialog.sheet", state="detached", timeout=3000)
        wait_until(lambda: page.locator("#imp-fieldnotes").inner_text().strip() == "Log drafts")
        check(page.locator("#imp-fieldnotes").inner_text().strip() == "Log drafts", "after a saved file the link stays, without new logs")
        page.locator("#imp-fieldnotes").click()
        page.wait_for_selector("dialog.sheet")
        check(page.get_by_role("button", name="Save the file").is_disabled(), "a second file has nothing new")
        page.keyboard.press("Escape")
        # Travel there with Vilse (F-029): off by default, turned on in Settings
        page.goto(url + "#/gc/GCTEST3")
        page.wait_for_selector("#gc-page .gc-coord")
        check(page.get_by_role("link", name="Travel there with Vilse").count() == 0, "the Vilse button is off by default")
        page.goto(url + "#/more")
        page.locator("#set-vilse").check()
        page.goto(url + "#/gc/GCTEST3")
        page.wait_for_selector("#gc-page .gc-coord")
        check(page.get_by_role("link", name="Travel there with Vilse").get_attribute("href")
              == "https://badbagel47.github.io/vilse/#till=59.860000,17.640000&namn=Smoke%20event", "the Vilse button opens Vilse with the destination")
        page.goto(url + "#/more")
        page.locator("#set-vilse").uncheck()
        page.goto(url + "#/map?gc=GCTEST2")
        page.wait_for_selector("#map.leaflet-container", timeout=10000)
        page.wait_for_timeout(500)
        check(page.locator(".route-pin").count() == 3, "the route shows the stages and your own waypoint")
        check(not page.locator("#map-legend").is_visible(), "the legend waits behind the Layers button (UI-08)")
        page.click("#map-layers-btn")
        check(page.locator("#map-legend").is_visible() and page.locator("#map-show-imported").is_visible(), "the map explains its colours under Layers")
        page.keyboard.press("Escape")
        check(not page.locator("#map-panel").is_visible() and page.locator("#map-layers-btn").get_attribute("aria-expanded") == "false", "Escape closes the layers")
        page.screenshot(path=str(OUT / "phone-map-route.png"))
        # F-043: gestures like the big map apps, with synthetic touch pointers on the map
        ptr = """([type, id, x, y]) => { const el = document.querySelector('#map'); const r = el.getBoundingClientRect();
          el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 })); }"""
        zoom = lambda: float(page.locator("#map").get_attribute("data-zoom") or "nan")
        page.click("#map-zoom-out"); wait_until(lambda: abs(zoom() - round(zoom())) < 0.01 and zoom() < 17)
        page.locator("#map-readout .map-readout__close").click() if page.locator("#map-readout").is_visible() else None
        z0 = round(zoom())
        for args in (["pointerdown", 1, 150, 200], ["pointerup", 1, 150, 200]):
            page.evaluate(ptr, args)
        page.wait_for_timeout(120)
        for args in (["pointerdown", 1, 152, 201], ["pointerup", 1, 152, 201]):
            page.evaluate(ptr, args)
        check(wait_until(lambda: abs(zoom() - (z0 + 1)) < 0.05), "a double tap zooms in (F-043)")
        page.wait_for_timeout(500)
        check(not page.locator("#map-readout").is_visible(), "a double tap does not also read a coordinate")
        for args in (["pointerdown", 1, 130, 200], ["pointerdown", 2, 190, 200], ["pointerup", 1, 130, 200], ["pointerup", 2, 190, 200]):
            page.evaluate(ptr, args)
        check(wait_until(lambda: abs(zoom() - z0) < 0.05), "a two-finger tap zooms out (F-043)")
        page.wait_for_timeout(400)
        for args in (["pointerdown", 1, 150, 200], ["pointerup", 1, 150, 200]):
            page.evaluate(ptr, args)
        page.wait_for_timeout(120)
        page.evaluate(ptr, ["pointerdown", 1, 150, 200])
        for y in range(205, 325, 15):
            page.evaluate(ptr, ["pointermove", 1, 150, y])
        page.evaluate(ptr, ["pointerup", 1, 150, 320])
        check(wait_until(lambda: zoom() > z0 + 0.6), "double tap, hold and drag down zooms in with one finger (F-043)")
        page.wait_for_timeout(500)
        check(not page.locator("#map-readout").is_visible(), "the one-finger zoom does not read a coordinate")
        page.evaluate(ptr, ["pointerdown", 1, 60, 420]); page.evaluate(ptr, ["pointerup", 1, 60, 420])
        check(not page.locator("#map-readout").is_visible(), "a single tap waits until a double tap is ruled out")
        check(wait_until(lambda: page.locator("#map-readout").is_visible()), "a single tap reads the coordinate")
        z1 = zoom(); page.click("#map-zoom-in")
        check(wait_until(lambda: abs(zoom() - (round(z1) + 1)) < 0.05), "the zoom button zooms in")
        page.goto(url + "#/nav?to=59.8600,17.6400&name=Smoke%20multi&back=%23%2Fgc%2FGCTEST2")
        page.wait_for_selector("#view-nav", state="visible")
        wait_until(lambda: page.locator("#nav-distance").inner_text().strip() != "–", seconds=8)
        check(page.locator("#nav-name").inner_text() == "Smoke multi", "navigation shows the destination")
        check_no_stray_text(page, "the navigation page")
        check(" m" in page.locator("#nav-distance").inner_text(), "navigation shows the distance")
        check(page.locator("#nav-back").get_attribute("href") == "#/gc/GCTEST2", "navigation goes back to the cache")
        # geo-kit (F-027): its screens cover only the navigation area, never the back button
        page.wait_for_selector("#nav-body .gk-card")
        back = page.locator("#nav-back").bounding_box()
        # (wait for the page change to finish: during it the old and new pages are pictures on top)
        check(wait_until(lambda: page.evaluate("([x, y]) => !!document.elementFromPoint(x, y).closest('#nav-back')",
                                               [back["x"] + back["width"] / 2, back["y"] + back["height"] / 2])), "geo-kit's screen leaves the back button reachable")
        page.locator("#nav-body .gk-btn--primary").click()
        # A simulated compass that wavers a little: the arrow turns and gets an accuracy cone
        page.evaluate("""() => new Promise((done) => { let i = 0; const id = setInterval(() => {
            window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 100 + Math.sin(i / 3) * 6, beta: 2, gamma: 1, absolute: true }));
            if (++i > 120) { clearInterval(id); done(); } }, 20); })""")
        wait_until(lambda: page.locator("#nav-cone").get_attribute("hidden") is None, seconds=3)
        check(page.locator("#nav-body .gk-card").count() == 0, "the compass starts after one tap")
        check("(estimated)" in page.locator("#nav-info").inner_text(), "an estimated compass accuracy is marked as such")
        # UI-07: the distance in the middle of the ring, N turned to real north, no line of turn words (owner 2026-12-12)
        dial = page.locator(".nav-dial-wrap").bounding_box()
        d = page.locator("#nav-distance").bounding_box()
        check(dial["y"] < d["y"] and d["y"] + d["height"] < dial["y"] + dial["height"], "the distance sits inside the compass ring (UI-07)")
        check(page.locator("#nav-north").evaluate("e => e.style.transform") not in ("", "rotate(0deg)"), "N turns to show real north (UI-07)")
        check(not re.search(r"\b(Turn|Straight ahead|Sväng|Rakt fram)\b", page.locator("#view-nav").inner_text()) and page.locator("#nav-turn").count() == 0,
              "no line of turn words under the compass (owner's decision)")
        check(page.locator('.navlink[data-route="caches"]').get_attribute("aria-current") == "page", "the tab you came from stays lit (UI-07)")
        page.screenshot(path=str(OUT / "phone-nav.png"))
        page.locator("#nav-calibrate").click()
        check(page.locator("#nav-body .gk-title").first.inner_text() == "Calibrate the compass", "the calibration screen opens")
        page.locator("#nav-back").click()
        page.wait_for_selector("#view-gc", state="visible")
        check(page.locator(".gk-root").count() == 0, "leaving navigation removes geo-kit's screens")

        # App language (F-026): Swedish after a reload, then back to the phone's language
        page.goto(url + "#/more")
        page.wait_for_selector("#view-more", state="visible")
        with page.expect_navigation():
            page.select_option("#set-ui-lang", "sv")
        page.wait_for_selector("#view-more", state="visible")
        check(page.evaluate("document.documentElement.lang") == "sv", "the app switches to Swedish")
        check(page.locator('.navlink[data-route="caches"]').inner_text().strip() == "Cacher", "the menu is in Swedish")
        check(page.locator("#h-more").inner_text() == "Inställningar", "headings are in Swedish")
        page.goto(url + "#/gc/GCTEST1")
        page.wait_for_selector("#view-gc", state="visible")
        check("Beskrivning" in page.locator("#gc-page").inner_text() and "TSFVH HPJZC BKNG" in page.locator("#gc-page").inner_text(), "pages are translated, cache text is not")
        check(page.locator("#h-gc-log").inner_text() == "Min logg" and "Kart" in page.locator(".gc-coord").inner_text(), "the new cache page parts are in Swedish")
        page.screenshot(path=str(OUT / "phone-gc-swedish.png"))
        check_no_stray_text(page, "a cache page in Swedish")
        page.goto(url + "#/more")
        with page.expect_navigation():
            page.select_option("#set-ui-lang", "auto")
        page.wait_for_selector("#view-more", state="visible")
        check(page.evaluate("document.documentElement.lang") == "en", "back to the phone's language (English here)")

        # UI-23: with logs but no imported caches, the log drafts stay reachable
        page.goto(url + "#/imported")
        page.wait_for_selector("#imp-clear")
        page.click("#imp-clear"); page.click("#imp-clear")
        page.wait_for_selector("#imp-card.import-card--empty", timeout=3000)
        check(page.locator("#imp-fieldnotes").is_visible(), "log drafts stay reachable after the imported caches are removed (UI-23)")

        # Map: loads the map library and shows a point
        page.goto(url + "#/map?p=59.863117,17.636067")
        page.wait_for_selector("#map.leaflet-container", timeout=10000)
        wait_until(lambda: "N 59° 51.787" in page.locator("#map-readout").inner_text(), seconds=5)
        check("N 59° 51.787" in page.locator("#map-readout").inner_text(), "the map shows a requested point")
        nav_link = page.locator("#map-readout a", has_text="Navigate there")
        check(nav_link.count() == 1 and nav_link.get_attribute("href").startswith("#/nav?to=59.863117%2C17.636067"), "the point card offers Navigate there (UI-08)")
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
        check(page.locator("#set-lang-en").is_checked() and not page.locator("#set-lang-sv").is_checked(), "language setting is kept after reload")
        page.click("#set-lang-en")
        check(page.locator("#set-lang-en").is_checked(), "the last language cannot be turned off")

        page.evaluate("navigator.serviceWorker.ready.then(() => true)")
        page.reload(); page.wait_for_load_state("networkidle")
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000)
        # B-005: a page beside the app shows its newest version at once, and still opens offline
        extra = SERVE_ROOT["path"] / "extra-page.html"
        extra.write_text("<!DOCTYPE html><title>x</title><link rel=icon href=data:,><p id=v>first</p>")
        page.goto(url + "extra-page.html"); page.wait_for_load_state("domcontentloaded")
        extra.write_text("<!DOCTYPE html><title>x</title><link rel=icon href=data:,><p id=v>second</p>")
        page.goto(url + "extra-page.html"); page.wait_for_load_state("domcontentloaded")
        check(page.locator("#v").inner_text() == "second", "a page beside the app is not kept stale by the offline cache")
        # F-037: a picture shared to the app (as the service worker keeps it) opens in the image tools
        import base64
        qr_b64 = base64.b64encode((REPO / "tests" / "fixtures" / "qr-coordinate.png").read_bytes()).decode()
        page.goto(url + "#/solve"); page.wait_for_selector("#view-solve", state="visible")
        page.evaluate("""async (b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const cache = await caches.open('pocket-brain-shared');
            await cache.put(new Request('./shared/1'), new Response(new Blob([bytes], { type: 'image/png' }), { headers: { 'x-file-name': 'kyrkan.png' } }));
        }""", qr_b64)
        page.goto(url + "#/imported?shared=1")
        wait_until(lambda: page.locator("#h-tool").inner_text() == "Picture information (EXIF)", seconds=5)
        check(page.locator("#h-tool").inner_text() == "Picture information (EXIF)", "a shared picture opens in the image tools (F-037)")
        # Same page, another tool (the shared picture lives in the running app, as on the phone)
        page.evaluate("location.hash = '#/tools/qrscan'")
        wait_until(lambda: page.locator("#h-tool").inner_text() == "QR and barcode reader", seconds=3)
        page.get_by_role("button", name="Use kyrkan.png").click(timeout=5000)
        wait_until(lambda: "51.787" in page.locator("#tool-output").inner_text(), seconds=8)
        check("N 59° 51.787 E 017° 38.164" in page.locator("#tool-output").inner_text(), "the shared picture can be used in another image tool")
        ctx.set_offline(True); state["offline"] = True
        page.goto(url + "extra-page.html"); page.wait_for_load_state("domcontentloaded")
        check(page.locator("#v").inner_text() == "second", "a page beside the app still opens offline")
        page.goto(url + "#/caches"); page.wait_for_load_state("domcontentloaded")
        page.wait_for_selector("#view-caches", state="visible", timeout=5000)
        check(page.locator("#view-caches").is_visible(), "app loads offline")
        check(page.evaluate("document.fonts.check('16px Inter')"), "fonts load offline from the app")
        page.goto(url + "fonts/LICENSE-Inter.txt"); page.wait_for_load_state("domcontentloaded")
        check("Open Font License" in page.content(), "licence file opens offline")
        page.goto(url + "?from=home"); page.wait_for_load_state("domcontentloaded")
        page.wait_for_selector("#view-tools", state="visible", timeout=5000)
        check(page.locator("#view-tools").is_visible(), "app still starts offline after opening a licence file")
        ctx.set_offline(False); state["offline"] = False
        ctx.close()

        check_extras(browser, url, errors)
        check_pocket_queries(browser, url, check, wait_until, OUT, errors, pq_zip, _cache, _escape)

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
        # UI-24: the cache page in two columns, recent caches in the side menu
        page.goto(url + "#/imported")
        page.wait_for_selector("#view-imported", state="visible")
        page.set_input_files("#gpx-input", files=[{"name": "99_Smoke_PQ.zip", "mimeType": "application/zip", "buffer": pq_zip()}])
        page.locator("dialog.sheet[open]").get_by_role("button", name="Import", exact=True).click()
        page.locator("#imp-list .cache-card").first.wait_for(timeout=5000)
        page.goto(url + "#/gc/GCTEST1")
        page.wait_for_selector(".gc-col--side .gc-coord", timeout=3000)
        main_box = page.locator(".gc-col--main").bounding_box()
        side_box = page.locator(".gc-col--side").bounding_box()
        check(side_box["x"] > main_box["x"] + main_box["width"] - 1 and page.locator(".gc-col--main #h-gc-desc").count() == 1
              and page.locator(".gc-col--side #h-gc-log").count() == 1, "on a computer the cache page has two columns (UI-24)")
        check(page.locator(".gc-col--side > :first-child").evaluate("e => getComputedStyle(e).position") == "sticky"
              and page.locator(".gc-col--side").evaluate("e => getComputedStyle(e).overflowY") != "auto",
              "the coordinate card stays while you scroll, and the right column has no scrollbar of its own")
        check(page.locator("#nav-recent").is_visible() and "Smoke mystery" in page.locator("#nav-recent").inner_text(), "the side menu lists recent caches (UI-24)")
        page.screenshot(path=str(OUT / "desktop-cache-page.png"))
        page.set_viewport_size({"width": 800, "height": 800})
        page.wait_for_selector(".gc-cols", state="detached", timeout=3000)
        check(page.locator("#gc-page > .gc-coord").count() == 1, "a narrower window puts the cache page back in one column")
        ctx.close()
        browser.close()

        # Image and audio tools (F-015), in a browser with a fake camera and microphone
        check_media(p, url, launch, check, wait_until, OUT, errors)

    httpd.shutdown()
    check(not errors, "no errors in the browser console" + (f": {errors}" if errors else ""))
    print("All checks passed")


if __name__ == "__main__":
    run()
