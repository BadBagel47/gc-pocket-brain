"""Smoke test for Pocket Queries by e-mail (F-020) and pictures in the hidden-clue search
(F-038), run from smoke_test.py.

The owner's Worker on https://pocketbrain-api.trythis.one is answered by page.route: a list
with one real Pocket Query notice (name, date and the exact geocaching.com download link)
and some forged or broken entries that must never be shown, and listing pictures (a JPEG
with EXIF GPS, a comment and text glued on after the picture, the committed QR code
picture, and one that is missing). geocaching.com itself is answered with a stub page, so
the Download link can be followed without network.
"""
import json, re
from pathlib import Path
from smoke_media import exif_jpeg

FIXTURES = Path(__file__).resolve().parent / "fixtures"
API = "https://pocketbrain-api.trythis.one"
KEY = "smoke-test-key-not-real-0123456789abcdef"  # made up; the real key is never in the repo
PQ_ID = "0f5a2b3c-1d2e-4f60-8a9b-0c1d2e3f4a5b"
PQ_LINK = f"https://www.geocaching.com/pocket/downloadpq.ashx?g={PQ_ID}"
PQ_RECEIVED = "2026-12-13T07:00:00.000Z"
# Entries a forged mail or a broken Worker could give: none of them may ever be shown.
FORGED = [
    {"id": "a1b2c3d4-0000-4000-8000-000000000001", "name": "Fake sign-in", "received": "2026-12-13T08:00:00.000Z",
     "link": "https://evil.example/signin"},
    {"id": "a1b2c3d4-0000-4000-8000-000000000002", "name": "Wrong host", "received": "2026-12-13T08:00:00.000Z",
     "link": "https://www.geocaching.com.evil.example/pocket/downloadpq.ashx?g=a1b2c3d4-0000-4000-8000-000000000002"},
    {"id": "a1b2c3d4-0000-4000-8000-000000000003", "name": "Other GUID", "received": "2026-12-13T08:00:00.000Z", "link": PQ_LINK},
    {"id": "javascript:alert(1)", "name": "Script", "received": "2026-12-13T08:00:00.000Z", "link": "javascript:alert(1)"},
    {"id": "a1b2c3d4-0000-4000-8000-000000000004", "name": "Extra parameter", "received": "2026-12-13T08:00:00.000Z",
     "link": "https://www.geocaching.com/pocket/downloadpq.ashx?g=a1b2c3d4-0000-4000-8000-000000000004&next=https://evil.example"},
]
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

    def __init__(self):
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
            items = [{"id": PQ_ID, "name": "Smoke PQ by mail", "received": PQ_RECEIVED, "link": PQ_LINK,
                      "expires": "2026-12-20T07:00:00.000Z"}, *FORGED]
            route.fulfill(status=200, headers={**cors, "Content-Type": "application/json"}, body=json.dumps({"items": items}))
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
    fake = FakeWorker()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    ctx.route(f"{API}/**", fake.handle)
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(status=200, body=b""))
    ctx.route("https://www.geocaching.com/**", lambda r: r.fulfill(status=200, headers={"Content-Type": "text/html"}, body=b"<!doctype html><title>stub</title>"))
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
    check("Pocket Query notices and listing pictures" in page.locator("#set-pq-desc").inner_text(), "Settings say what the key is for")
    page.fill("#set-pq-key", "too-short")
    page.keyboard.press("Enter")
    check("at least 32 characters" in page.locator("#toast-text").inner_text(), "a key that is too short is refused")
    page.fill("#set-pq-key", KEY)
    page.keyboard.press("Enter")
    check(wait_until(lambda: "1 new Pocket Query." in page.locator("#pq-status").inner_text(), seconds=5),
          "the key is checked at once and only the real notice counts (forged entries are left out)")
    check("ends in …cdef" in page.locator("#pq-key-state").inner_text() and page.locator("#pq-remove").is_visible(), "the key is saved on the device with Remove key")
    check(page.evaluate("localStorage.getItem('pb.pqKey')") == KEY, "the key is stored apart from the settings")
    check(wait_until(lambda: "New Pocket Query: Smoke PQ by mail" in page.locator("#toast-text").inner_text(), seconds=3)
          and page.locator("#toast-action").inner_text() == "Download", "a new Pocket Query shows with Download")
    page.screenshot(path=str(out / "phone-settings-pq.png"), full_page=True)

    # Download in the message opens the exact link in the browser and brings the import page.
    with ctx.expect_page() as popup_info:
        page.click("#toast-action")
    popup = popup_info.value
    popup.wait_for_load_state()
    check(popup.url == PQ_LINK, f"Download opens exactly the geocaching.com link ({popup.url})")
    check(popup.evaluate("window.opener") is None, "the download page gets no handle on the app (noopener)")
    popup.close()
    check(wait_until(lambda: page.locator("#imp-pqmail").is_visible(), seconds=3), "after Download the app shows the import page with the notice")

    # The card: the real notice only, Download as a plain link, the import beside it, Done.
    card = page.locator("#imp-pqmail")
    text = card.inner_text()
    check("New Pocket Query: Smoke PQ by mail" in text, "the card shows the new Pocket Query")
    check(not re.search(r"Fake sign-in|Wrong host|Other GUID|Script|Extra parameter", text), "forged or invalid links are never shown")
    hrefs = card.locator("a").evaluate_all("els => els.map((a) => a.getAttribute('href'))")
    check(hrefs == [PQ_LINK], f"the only link in the card is the exact download link ({hrefs})")
    dl = card.get_by_role("link", name="Download Smoke PQ by mail on geocaching.com")
    check(dl.get_attribute("target") == "_blank" and "noopener" in (dl.get_attribute("rel") or ""), "Download opens in a new tab without opener")
    with ctx.expect_page() as popup_info:
        dl.click()
    popup = popup_info.value
    popup.wait_for_load_state()
    check(popup.url == PQ_LINK, "the card's Download opens exactly the geocaching.com link")
    popup.close()
    picker = card.locator("label.pqmail-import")
    check(picker.count() == 1 and picker.get_attribute("for") == "gpx-input" and "Import GPX or zip" in picker.inner_text(),
          "the import sits right beside Download (the file picker on a computer)")
    check("Then import the downloaded file here" in text, "the card says what to do after the download")
    page.screenshot(path=str(out / "phone-imported-pq.png"), full_page=True)
    with page.expect_file_chooser() as fc:
        picker.click()
    fc.value.set_files(files=[{"name": "99_Smoke_PQ.zip", "mimeType": "application/zip", "buffer": pq_zip()}])
    sheet = page.locator("dialog.sheet[open]")
    sheet.wait_for(timeout=5000)
    check("3 caches and 2 waypoints" in sheet.inner_text(), "the import beside Download goes through the normal import")
    sheet.get_by_role("button", name="Import", exact=True).click()
    wait_until(lambda: page.locator("#imp-list .cache-card").count() == 4, seconds=5)
    check(page.locator("#imp-list .cache-card").count() == 4, "the downloaded Pocket Query is imported")
    check(card.is_visible(), "the notice stays until Done")
    card.get_by_role("button", name="Done: Smoke PQ by mail").click()
    check(wait_until(lambda: not card.is_visible(), seconds=3), "Done hides the notice")
    done = page.evaluate("JSON.parse(localStorage.getItem('pb.pqDone'))")
    check(done == [f"{PQ_ID}@{PQ_RECEIVED}"], "Done is remembered on the device")
    check(not any(c.startswith("/pq/") for c in fake.calls), "the app never asks the service for a file")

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

    # Android with the app installed: the import beside Download is sharing the file to the app.
    android_ua = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, user_agent=android_ua)
    ctx.add_init_script("""(() => { const mm = window.matchMedia.bind(window);
      window.matchMedia = (q) => q === '(display-mode: standalone)' ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); })()""")
    ctx.add_init_script(f"localStorage.setItem('pb.pqKey', '{KEY}')")
    ctx.route(f"{API}/**", FakeWorker().handle)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url + "#/imported")
    page.wait_for_selector("#imp-pqmail:not([hidden])", timeout=5000)
    card = page.locator("#imp-pqmail")
    check("share the downloaded file to Pocket Brain" in card.inner_text() and card.locator("label.pqmail-import").count() == 0
          and card.get_by_role("link", name="Download Smoke PQ by mail on geocaching.com").get_attribute("href") == PQ_LINK,
          "on Android (installed) the import beside Download is sharing the file to Pocket Brain")
    ctx.close()

    # Swedish: every new text is translated.
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="sv-SE")
    ctx.add_init_script("window.__pbMissing = new Set()")
    ctx.route(f"{API}/**", FakeWorker().handle)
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
    wait_until(lambda: "Pocket Quer" in page.locator("#pq-status").inner_text(), seconds=5)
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
    data = re.compile(r"Smoke PQ by mail|The bridge|qr-code\.png|Gone|^(Alla|Mystery|Svårighetsgrad|Terräng|Vägpunkter)\b")
    missing = [m for m in page.evaluate("Array.from(window.__pbMissing)") if re.search(r"[A-Za-z]{3}", m) and not data.search(m)]
    check(not missing, "Pocket Queries by e-mail and picture findings have no untranslated text" + (f": {missing}" if missing else ""))
    ctx.close()
