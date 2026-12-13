"""Smoke test for Pocket Queries by e-mail (F-020) and pictures in the hidden-clue search
(F-038), run from smoke_test.py.

The owner's Worker on https://pocketbrain-api.trythis.one is answered by page.route: a list
with one Pocket Query zip (the synthetic zip smoke_test.py builds) and one that came only as
a link, the zip itself, and listing pictures (a JPEG with EXIF GPS, a comment and text glued
on after the picture, the committed QR code picture, and one that is missing).
"""
import json, re
from pathlib import Path
from smoke_media import exif_jpeg

FIXTURES = Path(__file__).resolve().parent / "fixtures"
API = "https://pocketbrain-api.trythis.one"
KEY = "smoke-test-key-not-real-0123456789abcdef"  # made up; the real key is never in the repo
PQ_ID = "smoke0000001"
LINK_ID = "smoke0000002"
PICS = {
    "https://example.org/pics/clue-photo.jpg": ("image/jpeg", exif_jpeg()),
    "https://example.org/pics/qr-code.png": ("image/png", (FIXTURES / "qr-coordinate.png").read_bytes()),
    "https://example.org/puzzle.jpg": ("image/jpeg", exif_jpeg()),
}
PICTURE_HTML = ('<p>Look closely at the pictures.</p>'
                '<img src="https://example.org/pics/clue-photo.jpg" alt="The bridge">'
                '<img src="https://example.org/pics/qr-code.png">'
                '<img src="https://example.org/pics/missing.jpg" alt="Gone">')


def picture_gpx(_cache, _escape):
    return f"""<?xml version="1.0" encoding="utf-8"?><gpx xmlns:groundspeak="http://www.groundspeak.com/cache/1/0/1" version="1.0" creator="Groundspeak, Inc." xmlns="http://www.topografix.com/GPX/1/0"><name>Picture list</name>{_cache("GCPIC01", "Smoke pictures", "Unknown Cache", _escape(PICTURE_HTML), hint="")}</gpx>"""


class FakeWorker:
    """Answers the Worker's API like the real one: CORS for the app, the bearer key, JSON errors."""

    def __init__(self, pq_zip):
        self.pq_zip = pq_zip
        self.calls = []
        self.mode = "ok"  # "ok" | "down" (no network) | "wrong-key"

    def handle(self, route):
        req = route.request
        origin = req.headers.get("origin", "*")
        cors = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization",
                "Access-Control-Allow-Methods": "GET, OPTIONS", "Vary": "Origin"}
        if req.method == "OPTIONS":
            route.fulfill(status=204, headers=cors)
            return
        path = req.url[len(API):]
        self.calls.append(path)
        if self.mode == "down":
            route.abort("internetdisconnected")
            return
        def err(status, code):
            route.fulfill(status=status, headers={**cors, "Content-Type": "application/json"}, body=json.dumps({"error": code}))
        if self.mode == "wrong-key" or req.headers.get("authorization") != f"Bearer {KEY}":
            err(401, "unauthorized")
            return
        if path == "/pq":
            items = [{"id": PQ_ID, "kind": "zip", "name": "Smoke PQ by mail", "received": "2026-12-13T07:00:00.000Z", "size": len(self.pq_zip)},
                     {"id": LINK_ID, "kind": "link", "name": "Huge PQ", "received": "2026-12-12T07:00:00.000Z", "size": 0}]
            route.fulfill(status=200, headers={**cors, "Content-Type": "application/json"}, body=json.dumps({"items": items}))
        elif path == f"/pq/{PQ_ID}":
            route.fulfill(status=200, headers={**cors, "Content-Type": "application/zip"}, body=self.pq_zip)
        elif path.startswith("/picture?url="):
            from urllib.parse import unquote
            target = unquote(path[len("/picture?url="):])
            if target in PICS:
                ctype, data = PICS[target]
                route.fulfill(status=200, headers={**cors, "Content-Type": ctype}, body=data)
            else:
                err(502, "upstream_status")
        else:
            err(404, "not_found")

    def pictures(self):
        return [c for c in self.calls if c.startswith("/picture")]


def check_pocket_queries(browser, url, check, wait_until, out, errors, pq_zip, _cache, _escape):
    print("Pocket Queries by e-mail and listing pictures (F-020, F-038)")
    fake = FakeWorker(pq_zip())
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    ctx.route(f"{API}/**", fake.handle)
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(status=200, body=b""))
    page = ctx.new_page()
    # 401, 502 and an unreachable service are made on purpose here; their network lines are expected.
    page.on("console", lambda m: m.type == "error" and not re.search(r"Failed to load resource|ERR_INTERNET_DISCONNECTED|pocketbrain-api", m.text) and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))

    # Without a key: nothing is asked, the search checks text only and points to sharing (F-037).
    page.goto(url + "#/imported")
    page.wait_for_selector("#view-imported", state="visible")
    page.set_input_files("#gpx-input", files=[{"name": "pictures.gpx", "mimeType": "application/gpx+xml", "buffer": picture_gpx(_cache, _escape).encode()}])
    page.locator("dialog.sheet[open]").get_by_role("button", name="Import", exact=True).click()
    page.locator("#imp-list .cache-card").first.wait_for(timeout=5000)
    page.goto(url + "#/gc/GCPIC01")
    page.wait_for_selector("#view-gc", state="visible")
    check(page.locator(".listing__examine").count() == 0, "without a key there is no Examine the picture")
    page.get_by_role("button", name="Search for hidden clues").click()
    page.wait_for_selector(".clue-search [role=status]", timeout=5000)
    text = page.locator(".clue-wrap").inner_text()
    check("share it to Pocket Brain" in text and page.locator(".gc-clue--picture").count() == 0,
          "without a key the search checks the text only and points to sharing pictures")
    check(not page.locator("#imp-pqmail").is_visible() if page.locator("#imp-pqmail").count() else True, "no Pocket Query card without a key")
    check(fake.calls == [], "without a key nothing is sent to the Pocket Query service")

    # The key in Settings: kept on the device, checked at once.
    page.goto(url + "#/more")
    page.wait_for_selector("#view-more", state="visible")
    check("No key saved" in page.locator("#pq-key-state").inner_text() and not page.locator("#pq-check").is_visible(), "Settings say no key is saved")
    page.fill("#set-pq-key", "too-short")
    page.keyboard.press("Enter")
    check("at least 32 characters" in page.locator("#toast-text").inner_text(), "a key that is too short is refused")
    page.fill("#set-pq-key", KEY)
    page.keyboard.press("Enter")
    check(wait_until(lambda: "2 new Pocket Queries" in page.locator("#pq-status").inner_text(), seconds=5), "the key is checked at once and the status line counts what is waiting")
    check("ends in …cdef" in page.locator("#pq-key-state").inner_text() and page.locator("#pq-remove").is_visible(), "the key is saved on the device with Remove key")
    check(page.evaluate("localStorage.getItem('pb.pqKey')") == KEY, "the key is stored apart from the settings")
    check(wait_until(lambda: "New Pocket Query: Smoke PQ by mail" in page.locator("#toast-text").inner_text(), seconds=3)
          and page.locator("#toast-action").inner_text() == "Import", "a new Pocket Query shows with Import")
    check(f"/pq/{PQ_ID}" not in fake.calls, "nothing is downloaded before the tap (Q17)")
    page.screenshot(path=str(out / "phone-settings-pq.png"), full_page=True)

    # The card on the import page, the import through the importer, and the link-only notice.
    page.goto(url + "#/imported")
    page.wait_for_selector("#imp-pqmail:not([hidden])", timeout=3000)
    card = page.locator("#imp-pqmail")
    check("Smoke PQ by mail" in card.inner_text() and "Huge PQ" in card.inner_text() and "Download it by hand" in card.inner_text(),
          "the import page lists the new Pocket Query and the one that came only as a link")
    page.screenshot(path=str(out / "phone-imported-pq.png"), full_page=True)
    card.get_by_role("button", name="Import Smoke PQ by mail").click()
    sheet = page.locator("dialog.sheet[open]")
    sheet.wait_for(timeout=5000)
    check("3 caches and 2 waypoints" in sheet.inner_text() and f"/pq/{PQ_ID}" in fake.calls, "the zip is fetched on a tap and goes through the normal import")
    sheet.get_by_role("button", name="Import", exact=True).click()
    wait_until(lambda: page.locator("#imp-list .cache-card").count() == 4, seconds=5)
    check(page.locator("#imp-list .cache-card").count() == 4, "the Pocket Query by e-mail is imported")
    check(wait_until(lambda: "Smoke PQ by mail" not in card.inner_text(), seconds=3) and "Huge PQ" in card.inner_text(), "an imported Pocket Query is not offered again")
    card.get_by_role("button", name="Got it: Huge PQ").click()
    check(wait_until(lambda: not card.is_visible(), seconds=3), "the link-only notice goes away once read")
    seen = page.evaluate("JSON.parse(localStorage.getItem('pb.pqSeen'))")
    check(sorted(seen) == [PQ_ID, LINK_ID], "the imported ids are remembered on the device")

    # Opening the app again looks again, quietly: nothing new.
    n = len(fake.calls)
    page.goto(url + "#/solve")
    page.reload()
    page.wait_for_selector("#view-solve", state="visible")
    # (wait_for_timeout lets Playwright run the route handler meanwhile)
    check(wait_until(lambda: page.wait_for_timeout(50) or (len(fake.calls) > n and fake.calls[-1] == "/pq"), seconds=5), "the app looks for new Pocket Queries when it opens")
    page.wait_for_timeout(300)
    check("New Pocket Query" not in page.locator("#toast-text").inner_text(), "no message when nothing is new")

    # Errors in plain words: no network, and a key that is not accepted.
    page.goto(url + "#/more")
    fake.mode = "down"
    page.click("#pq-check")
    check(wait_until(lambda: "Could not reach the Pocket Query service" in page.locator("#pq-status").inner_text(), seconds=5), "no network is said in plain words")
    fake.mode = "wrong-key"
    page.click("#pq-check")
    check(wait_until(lambda: "key was not accepted" in page.locator("#pq-status").inner_text(), seconds=5), "a wrong key is said in plain words")
    fake.mode = "ok"

    # F-038: with the key, the pictures are fetched only on a tap and checked on the phone.
    page.goto(url + "#/gc/GCPIC01")
    page.wait_for_selector("#view-gc", state="visible")
    check(page.locator(".listing__examine").count() == 3, "with a key each picture has Examine the picture")
    check(fake.pictures() == [], "no picture is fetched before a tap")
    page.get_by_role("button", name="Search for hidden clues").click()
    check(wait_until(lambda: "pictures checked" in page.locator(".clue-search").inner_text(), seconds=20), "the pictures are fetched and checked")
    check(len(fake.pictures()) == 3, "each picture is fetched once")
    text = page.locator(".clue-search").inner_text()
    check("1 picture could not be fetched or read" in text, "a missing picture is reported")
    found = page.locator(".gc-clue--picture")
    check(found.count() >= 4, f"findings from the pictures join the clue list ({found.count()})")
    check("N 59° 51.787" not in text and page.get_by_role("button", name="Show the finding").count() == found.count(),
          "picture findings stay behind the spoiler guard (Q18)")
    gps = found.filter(has_text="GPS position in the picture")
    check(gps.count() == 1 and "Picture: The bridge" in gps.inner_text(), "the EXIF position is found, with the picture's name")
    gps.get_by_role("button", name="Show the finding").click()
    check("N 59° 51.787 E 017° 38.164" in gps.inner_text(), "a tap shows the finding")
    for what, label in [("Comment in the picture", "Owner says hi"), ("Data after the end of the picture", "THE FINAL IS BEHIND THE OAK"),
                        ("QR code", "N 59° 51.787 E 017° 38.164"), ("Text in the picture details (EXIF)", "Look under the bridge")]:
        item = found.filter(has_text=what).filter(has_text="Picture:").first
        item.get_by_role("button", name="Show the finding").click()
        check(label in item.inner_text(), f"found in the pictures: {what}")
    page.screenshot(path=str(out / "phone-gc-picture-clues.png"), full_page=True)
    gps.get_by_role("button", name="Open in the image tools").click()
    page.wait_for_selector("#view-tool", state="visible")
    check(wait_until(lambda: "N 59° 51.787" in page.locator("#tool-output").inner_text(), seconds=8), "Open in the image tools loads the kept picture in Picture information")
    check(page.locator("#tool-back").get_attribute("href") == "#/gc/GCPIC01", "the image tool's back button returns to the cache")
    page.locator("#tool-back").click()
    page.wait_for_selector("#view-gc", state="visible")

    # Kept on the phone: without coverage the search uses the kept pictures.
    calls = len(fake.pictures())
    ctx.set_offline(True)
    page.get_by_role("button", name="Search for hidden clues").click()
    check(wait_until(lambda: "3 pictures checked" not in page.locator(".clue-search").inner_text() and "2 pictures checked" in page.locator(".clue-search").inner_text(), seconds=20),
          "without coverage the kept pictures are checked again")
    check(len(fake.pictures()) == calls, "kept pictures are not fetched again")
    ctx.set_offline(False)

    # Examine the picture on another cache: fetched on the tap, opened in the image tools.
    page.goto(url + "#/gc/GCTEST1")
    page.wait_for_selector("#view-gc", state="visible")
    page.get_by_role("button", name="Examine the picture: Puzzle picture").click()
    page.wait_for_selector("#view-tool", state="visible", timeout=5000)
    check(wait_until(lambda: "Owner says hi" in page.locator("#tool-output").inner_text(), seconds=8), "Examine the picture opens the listing picture in Picture information")

    # The pictures go with the imported caches.
    count = "new Promise((ok) => { const r = indexedDB.open('pocket-brain'); r.onsuccess = () => { const q = r.result.transaction('gcpics').objectStore('gcpics').count(); q.onsuccess = () => { ok(q.result); r.result.close(); }; }; })"
    check(page.evaluate(count) == 3, "the fetched pictures are kept on the device")
    page.goto(url + "#/imported")
    page.wait_for_selector("#imp-clear", state="visible")
    page.click("#imp-clear")
    page.click("#imp-clear")
    wait_until(lambda: page.locator("#imp-list .cache-card").count() == 0, seconds=3)
    check(page.evaluate(count) == 0, "removing the imported caches removes their pictures")

    # Remove key: back to text only.
    page.goto(url + "#/more")
    page.click("#pq-remove")
    check(page.evaluate("localStorage.getItem('pb.pqKey')") is None and "No key saved" in page.locator("#pq-key-state").inner_text(), "Remove key takes the key off the device")
    ctx.close()

    # Swedish: every new text is translated.
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="sv-SE")
    ctx.add_init_script("window.__pbMissing = new Set()")
    ctx.route(f"{API}/**", FakeWorker(pq_zip()).handle)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url + "#/imported")
    page.wait_for_selector("#view-imported", state="visible")
    page.set_input_files("#gpx-input", files=[{"name": "pictures.gpx", "mimeType": "application/gpx+xml", "buffer": picture_gpx(_cache, _escape).encode()}])
    page.locator("dialog.sheet[open]").get_by_role("button", name="Importera", exact=True).click()
    page.locator("#imp-list .cache-card").first.wait_for(timeout=5000)
    page.goto(url + "#/gc/GCPIC01")
    page.get_by_role("button", name="Sök efter dolda ledtrådar").click()
    page.wait_for_selector(".clue-search [role=status]", timeout=5000)
    page.goto(url + "#/more")
    page.wait_for_selector("#view-more", state="visible")
    page.evaluate("window.__pbMissing.clear()")
    page.fill("#set-pq-key", KEY)
    page.keyboard.press("Enter")
    wait_until(lambda: "Pocket Queries" in page.locator("#pq-status").inner_text(), seconds=5)
    check("Ny Pocket Query" in page.locator("#toast-text").inner_text(), "the new Pocket Query message is in Swedish")
    page.goto(url + "#/imported")
    page.wait_for_selector("#imp-pqmail:not([hidden])", timeout=3000)
    page.goto(url + "#/gc/GCPIC01")
    page.wait_for_selector("#view-gc", state="visible")
    page.get_by_role("button", name="Sök efter dolda ledtrådar").click()
    wait_until(lambda: "bilder kollade" in page.locator(".clue-search").inner_text(), seconds=20)
    check("Bild: The bridge" in page.locator(".clue-search").inner_text(), "picture findings are in Swedish")
    page.screenshot(path=str(out / "phone-gc-picture-clues-sv.png"), full_page=True)
    # Texts already in Swedish that hold test data (names given to aria-labels and messages) and
    # the cache page's own facts line are passed through the translator twice; they are not missing.
    data = re.compile(r"Smoke PQ by mail|Huge PQ|The bridge|qr-code\.png|Gone|^(Alla|Mystery|Svårighetsgrad|Terräng|Vägpunkter)\b")
    missing = [m for m in page.evaluate("Array.from(window.__pbMissing)") if re.search(r"[A-Za-z]{3}", m) and not data.search(m)]
    check(not missing, "Pocket Queries by e-mail and picture findings have no untranslated text" + (f": {missing}" if missing else ""))
    ctx.close()
