"""Screenshots of every screen for docs/design/screens (a record of the current design).

Run: python3 tests/design_screens.py
Uses made-up caches only (never real geocaching.com data). The map tiles are
blank here (no network), so the map shows the dots and routes on grey.
"""
import io, json, os, re, shutil, sys, zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from smoke_test import serve, launch, stub_tiles, _cache, _escape, PQ_WPTS, CLAUDE_ANSWER  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "docs" / "design" / "screens"

MYSTERY = _escape(
    '<p>Från toppen av backen ser man flera kyrktorn. Räkna dem: det är <b>X</b>.</p>'
    '<p>Avkoda sedan: <b>TSFVH HPJZC BKNG</b></p>'
    '<p style="color:#FFFFFF">Nyckeln är GEOCACHE</p>'
    '<img src="https://example.org/karta.jpg" alt="Karta över området">'
    '<p>Final: N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0</p>')
MULTI = _escape('<p>Börja vid bänken och följ stegen. Räkna fönstren på huset vid steg 2.</p>')
EVENT = _escape('<p>Välkommen på julfika vid ån! Vi bjuder på glögg.</p>')

PQ = f"""<?xml version="1.0" encoding="utf-8"?>
<gpx version="1.0" creator="Groundspeak Pocket Query" xmlns="http://www.topografix.com/GPX/1/0"><name>Exempel</name>
{_cache("GCTEST1", "Kyrktornen", "Unknown (Mystery) Cache", MYSTERY, lat="59.8590", lon="17.6330")}
{_cache("GCTEST2", "Gamla kvarnen", "Multi-cache", MULTI)}
{_cache("GCTEST3", "Julfika vid ån", "Event Cache", EVENT, hint="", lat="59.8550", lon="17.6450").replace("2020-05-01T00:00:00", "2026-12-20T18:00:00")}
{_cache("GCTEST4", "Under bron", "Traditional Cache", _escape("<p>En liten burk under bron.</p>"), sym="Geocache Found", lat="59.8620", lon="17.6280")}
</gpx>"""

SCREENS = [
    # (file name, hash, action)
    ("01-solve", "#/solve", "solve"),
    ("02-tools", "#/tools", None),
    ("03-tool-vigenere", "#/tools/vigenere?text=TSFVH%20HPJZC%20BKNG&key=GEOCACHE", None),
    ("04-cheat-sheet-morse", "#/tools/sheet-morse", None),
    ("05-caches", "#/caches", None),
    ("06-folder-formula", "folder", None),
    ("07-imported", "#/imported", None),
    ("08-cache-page", "#/gc/GCTEST1", "hint"),
    ("09-multi-waypoints", "#/gc/GCTEST2", None),
    ("10-events", "#/events", None),
    ("11-map-route", "#/map?gc=GCTEST2", "map"),
    ("12-navigate", "#/nav?to=59.8600,17.6400&name=Gamla%20kvarnen&back=%23%2Fgc%2FGCTEST2", "nav"),
    ("13-ask-claude", "#/gc/GCTEST1", "ask"),
    ("14-settings", "#/more", None),
    ("16-imported-filter", "#/imported", "filter"),
]


def pq_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("1_Exempel.gpx", PQ)
        z.writestr("1_Exempel-wpts.gpx", PQ_WPTS)
    return buf.getvalue()


def setup(page, url):
    """Make-believe data: a Pocket Query, a folder with a formula and a Claude key."""
    page.goto(url + "#/imported")
    page.wait_for_selector("#view-imported", state="visible")
    page.set_input_files("#gpx-input", files=[{"name": "Exempel.zip", "mimeType": "application/zip", "buffer": pq_zip()}])
    page.locator("dialog.sheet[open]").wait_for()
    page.locator("dialog.sheet .button--primary").click()
    page.locator("#imp-list .cache-card").first.wait_for()
    page.goto(url + "#/gc/GCTEST1")
    page.wait_for_selector("#view-gc", state="visible")
    page.locator("#gc-page .gc-actions button").first.click()  # make a folder from the listing ("Solve in a folder")
    page.wait_for_selector("#view-cache", state="visible")
    page.wait_for_timeout(300)
    folder = page.evaluate("location.hash")
    page.locator('[data-key="mode-fill"]').click()
    page.locator("textarea.textarea--formula").fill("N 59° 5A.BCD E 017° 3E.(A+C)(D-1)0")
    page.wait_for_timeout(400)
    for i, v in enumerate(["1", "4", "2", "7", "8"]):
        page.locator(".value-row__value").nth(i).fill(v)
    page.wait_for_timeout(600)
    page.evaluate("localStorage.setItem('pb.claudeKey', 'sk-ant-example-0000000000')")
    # A few tools as if used before, for "Recently used" on the Tools tab (UI-09).
    page.evaluate("localStorage.setItem('pb.recentTools', JSON.stringify(['rot13', 'vigenere', 'projection', 'pigpen']))")
    return folder


def shoot(page, url, folder, name, target, action, out_dir):
    page.goto(url + (folder if target == "folder" else target))
    page.wait_for_timeout(600)
    if action == "solve":
        page.fill("#clue", "NBJMDBSB HSFFUJOHT")
        page.click("#solve-btn")
        page.wait_for_timeout(300)
        page.locator(".result__show").first.click()
    elif action == "hint":
        page.locator("#gc-page .hint-area button").click()
    elif action == "map":
        page.wait_for_selector("#map.leaflet-container", timeout=10000)
        page.wait_for_timeout(1200)
    elif action == "nav":
        page.wait_for_timeout(1500)
    elif action == "filter":
        page.click("#imp-filter-btn")
        page.locator("dialog.sheet[open]").wait_for()
        page.wait_for_timeout(300)
        page.screenshot(path=str(out_dir / f"{name}.png"))
        page.keyboard.press("Escape")
        return
    elif action == "ask":
        page.locator("#gc-page .gc-actions button").nth(1).click()
        sheet = page.locator("dialog.sheet[open]")
        sheet.locator(".button--primary").click()
        sheet.locator(".ladder").wait_for()
        for _ in range(3):
            sheet.locator(".ladder > button.button").click()
            page.wait_for_timeout(100)
        sheet.locator(".button--reveal").click()
        page.wait_for_timeout(300)
        page.screenshot(path=str(out_dir / f"{name}.png"))
        page.keyboard.press("Escape")  # close the sheet, so it does not cover the next screens
        return
    page.wait_for_timeout(300)
    # Grow the window to the whole page, so the menu bar stays at the bottom (or the side) as on a phone.
    size = page.viewport_size
    height = page.evaluate("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)")
    page.set_viewport_size({"width": size["width"], "height": max(size["height"], min(height, 6000))})
    page.wait_for_timeout(300)
    page.screenshot(path=str(out_dir / f"{name}.png"))
    page.set_viewport_size(size)


def run(p, url, lang, viewport, out_dir, theme="auto"):
    out_dir.mkdir(parents=True, exist_ok=True)
    browser = launch(p)
    ctx = browser.new_context(viewport=viewport, device_scale_factor=1, locale="sv-SE" if lang == "sv" else "en-GB",
                              geolocation={"latitude": 59.8575, "longitude": 17.6372, "accuracy": 6}, permissions=["geolocation"])
    stub_tiles(ctx)
    ctx.add_init_script(f"localStorage.setItem('pb.settings', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('pb.settings') || '{{}}'), {{ uiLang: '{lang}', theme: '{theme}' }})));")

    def answer(route):
        if route.request.method == "OPTIONS":
            route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
            return
        route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(CLAUDE_ANSWER))
    ctx.route("https://api.anthropic.com/**", answer)
    page = ctx.new_page()
    # An empty state first (UI-15), before any made-up data is added.
    page.goto(url + "#/imported")
    page.wait_for_selector("#imp-card.import-card--empty")
    page.wait_for_timeout(300)
    page.screenshot(path=str(out_dir / "15-empty-imported.png"))
    folder = setup(page, url)
    for name, target, action in SCREENS:
        shoot(page, url, folder, name, target, action, out_dir)
    browser.close()


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    httpd, url = serve()
    try:
        with sync_playwright() as p:
            run(p, url, "en", {"width": 390, "height": 844}, OUT / "phone-en")
            run(p, url, "sv", {"width": 390, "height": 844}, OUT / "phone-sv")
            run(p, url, "en", {"width": 390, "height": 844}, OUT / "phone-en-dark", theme="dark")
            run(p, url, "en", {"width": 1280, "height": 800}, OUT / "desktop-en")
    finally:
        httpd.shutdown()
    print("Saved to", OUT)


if __name__ == "__main__":
    main()
