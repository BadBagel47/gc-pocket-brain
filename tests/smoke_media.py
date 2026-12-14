"""Smoke test for the image and audio tools (F-015), run from smoke_test.py.

Makes its own test files (a JPEG with EXIF and appended text, a PNG with text hidden
in the lowest bits, a barcode, WAV files with DTMF tones and Morse code) and uses a
committed QR code picture (tests/fixtures). The camera and microphone are Chrome's fake
devices fed from these files, so the camera and microphone paths run too.
"""
import io, math, random, struct, tempfile, wave
from pathlib import Path
from PIL import Image, ImageDraw
from PIL.TiffImagePlugin import IFDRational

FIXTURES = Path(__file__).resolve().parent / "fixtures"

MORSE = {"A": ".-", "C": "-.-.", "E": ".", "G": "--.", "H": "....", "N": "-.", "O": "---", "Q": "--.-", "S": "...",
         "1": ".----", "5": ".....", "9": "----."}
DTMF = {"1": (697, 1209), "2": (697, 1336), "3": (697, 1477), "4": (770, 1209), "5": (770, 1336), "6": (770, 1477),
        "7": (852, 1209), "8": (852, 1336), "9": (852, 1477), "*": (941, 1209), "0": (941, 1336), "#": (941, 1477)}


def wav_bytes(samples, rate):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32000)) for s in samples))
    return buf.getvalue()


def dtmf_samples(keys, rate=8000, tone=0.12, gap=0.1):
    out = [0.0] * int(rate * 0.2)
    for k in keys:
        lo, hi = DTMF[k]
        out += [0.35 * (math.sin(2 * math.pi * lo * i / rate) + math.sin(2 * math.pi * hi * i / rate)) for i in range(int(rate * tone))]
        out += [0.0] * int(rate * gap)
    return out + [0.0] * int(rate * 0.3)


def morse_samples(text, rate=8000, wpm=18, freq=700):
    unit = 1.2 / wpm
    rnd = random.Random(4)
    out = []
    def quiet(n): out.extend(0.0 for _ in range(int(rate * unit * n)))
    def beep(n): out.extend(0.5 * math.sin(2 * math.pi * freq * i / rate) for i in range(int(rate * unit * n)))
    quiet(5)
    for wi, word in enumerate(text.split(" ")):
        for ci, ch in enumerate(word):
            for ei, el in enumerate(MORSE[ch]):
                beep(1 if el == "." else 3)
                if ei < len(MORSE[ch]) - 1: quiet(1)
            if ci < len(word) - 1: quiet(3)
        if wi < len(text.split(" ")) - 1: quiet(7)
    quiet(5)
    return [s + 0.05 * (rnd.random() - 0.5) for s in out]


def spectro_samples(rate=16000):
    # One second at 3 kHz, then one second at 6 kHz.
    return [0.5 * math.sin(2 * math.pi * (3000 if i < rate else 6000) * i / rate) for i in range(rate * 2)]


def exif_jpeg():
    img = Image.new("RGB", (64, 48), (180, 160, 120))
    ex = Image.Exif()
    ex[0x010F] = "Pocket"
    ex[0x0110] = "Pocket Cam 2"
    ex[0x010E] = "Look under the bridge"
    ex[0x8769] = {0x9003: "2026:06:01 12:34:56"}
    ex[0x8825] = {1: "N", 2: (IFDRational(59), IFDRational(51), IFDRational(4722, 100)),
                  3: "E", 4: (IFDRational(17), IFDRational(38), IFDRational(984, 100))}
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=ex.tobytes(), comment=b"Owner says hi")
    return buf.getvalue() + b"THE FINAL IS BEHIND THE OAK"


LSB_MESSAGE = "N 59 51.787 E 017 38.164"


def hidden_png():
    """Grey picture with 'GC' drawn one red step lighter, and a message in the lowest bits."""
    img = Image.new("RGB", (240, 120), (200, 200, 200))
    d = ImageDraw.Draw(img)
    for dx in range(0, 3):
        for dy in range(0, 3):
            d.text((60 + dx, 60 + dy), "GC 42", fill=(201, 200, 200))
    px = img.load()
    bits = [int(b) for c in LSB_MESSAGE for b in format(ord(c), "08b")] + [0] * 8
    k = 0
    for x in range(240):
        if k >= len(bits): break
        r, g, b = px[x, 0]
        rgb = [r, g, b]
        for c in range(3):
            if k < len(bits):
                rgb[c] = (rgb[c] & 0xFE) | bits[k]
                k += 1
        px[x, 0] = tuple(rgb)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
EAN_G = ["".join("1" if b == "0" else "0" for b in p)[::-1] for p in EAN_L]
EAN_R = ["".join("1" if b == "0" else "0" for b in p) for p in EAN_L]
EAN_FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]


def ean13_png(code="5901234123457"):
    d = [int(c) for c in code]
    m = "101" + "".join((EAN_L if EAN_FIRST[d[0]][i - 1] == "L" else EAN_G)[d[i]] for i in range(1, 7)) + "01010"
    m += "".join(EAN_R[d[i]] for i in range(7, 13)) + "101"
    px = 3
    img = Image.new("RGB", ((len(m) + 24) * px, 90), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    for i, b in enumerate(m):
        if b == "1":
            draw.rectangle([(12 + i) * px, 10, (13 + i) * px - 1, 80], fill=(0, 0, 0))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def qr_mjpeg(path):
    """A fake camera film: the QR code on a white page, a few frames of MJPEG."""
    qr = Image.open(FIXTURES / "qr-coordinate.png").convert("RGB")
    qr = qr.resize((qr.width * 2, qr.height * 2), Image.NEAREST)
    frame = Image.new("RGB", (640, 480), (250, 250, 250))
    frame.paste(qr, ((640 - qr.width) // 2, (480 - qr.height) // 2))
    with open(path, "wb") as f:
        for _ in range(10):
            buf = io.BytesIO()
            frame.save(buf, "JPEG", quality=92)
            f.write(buf.getvalue())


def media_files():
    tmp = Path(tempfile.mkdtemp())
    (tmp / "mic.wav").write_bytes(wav_bytes(dtmf_samples("0701234567"), 8000))
    qr_mjpeg(tmp / "camera.mjpeg")
    return tmp


def file_payload(name, mime, data):
    return {"name": name, "mimeType": mime, "buffer": data}


# Streams the page asks for are kept, so the test can see that they stop. window.__gumDelay
# makes the answer slow, like a person reading the permission question.
TRACK_STREAMS = """
(() => {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return;
  const orig = md.getUserMedia.bind(md);
  window.__streams = [];
  md.getUserMedia = async (c) => {
    if (window.__gumDelay) await new Promise((r) => setTimeout(r, window.__gumDelay));
    const s = await orig(c);
    window.__streams.push(s);
    return s;
  };
})();
"""
LIVE_TRACKS = "(window.__streams || []).flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length"
STREAM_COUNT = "(window.__streams || []).length"
HIDE = "Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange'))"
SHOW = "delete document.visibilityState"
# Two taps in a row on a button (the second one while the first start still waits).
DOUBLE_TAP = "(name) => { const b = [...document.querySelectorAll('#tool-form button')].find((x) => x.textContent.includes(name)); b.click(); b.click(); }"
TAP = "(name) => [...document.querySelectorAll('#tool-form button')].find((x) => x.textContent.includes(name)).click()"


def check_slow_permission(page, button, stop_button, what, check, wait_until):
    """A double tap while the permission question is open gives one stream, and Stop ends it;
    hiding the app while the question is open stops the stream as soon as it arrives."""
    page.evaluate("window.__gumDelay = 600")
    before = page.evaluate(STREAM_COUNT)
    page.evaluate(DOUBLE_TAP, button)
    wait_until(lambda: page.evaluate(STREAM_COUNT) > before and page.evaluate(LIVE_TRACKS) > 0, seconds=5)
    page.wait_for_timeout(900)
    check(page.evaluate(STREAM_COUNT) == before + 1, f"{what}: a double tap while starting opens only one stream")
    page.get_by_role("button", name=stop_button).click()
    check(wait_until(lambda: page.evaluate(LIVE_TRACKS) == 0, seconds=3), f"{what}: Stop after a double tap turns it off")
    before = page.evaluate(STREAM_COUNT)
    page.evaluate(TAP, button)
    page.wait_for_timeout(100)
    page.evaluate(HIDE)
    wait_until(lambda: page.evaluate(STREAM_COUNT) > before, seconds=5)
    page.wait_for_timeout(300)
    check(page.evaluate(STREAM_COUNT) > before and page.evaluate(LIVE_TRACKS) == 0,
          f"{what}: hiding the app while it starts stops the new stream at once")
    page.evaluate(SHOW)
    page.evaluate("window.__gumDelay = 0")
    check(page.get_by_role("button", name=button).is_visible(), f"{what}: the button can start it again")


def check_media(p, url, launch, check, wait_until, out, errors):
    tmp = media_files()
    browser = launch(p, args=[
        "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
        f"--use-file-for-fake-audio-capture={tmp / 'mic.wav'}",
        f"--use-file-for-fake-video-capture={tmp / 'camera.mjpeg'}",
        "--autoplay-policy=no-user-gesture-required",
    ])
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              permissions=["camera", "microphone"])
    ctx.add_init_script(TRACK_STREAMS)
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))

    print("Image and audio tools (F-015)")
    page.goto(url + "#/tools")
    page.wait_for_load_state("networkidle")
    group = page.locator('[data-group="media"]')
    check(group.get_attribute("aria-disabled") is None, "the image and audio group is open")
    group.click()
    check(page.locator("#tools-list a").count() == 6, "the group lists six tools")
    print("  (BarcodeDetector in this browser: %s)" % page.evaluate("'BarcodeDetector' in window"))

    # Picture information
    page.goto(url + "#/tools/exif")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("cache.jpg", "image/jpeg", exif_jpeg()))
    wait_until(lambda: "N 59° 51.787" in page.locator("#tool-output").inner_text(), seconds=5)
    text = page.locator("#tool-output").inner_text()
    check("N 59° 51.787 E 017° 38.164" in text, "EXIF: the GPS position is read")
    check("Pocket Cam 2" in text and "2026-06-01 12:34:56" in text, "EXIF: camera and date are read")
    check("Owner says hi" in text and "Look under the bridge" in text, "EXIF: comment and description are shown")
    check("after the end of the picture" in text, "EXIF: text appended after the picture is noticed")
    check(page.locator('#tool-output a[href^="#/map?p=59.8631"]').count() == 1, "EXIF: the position can be shown on the map")
    page.locator("#tool-output details summary").click()
    check(wait_until(lambda: "THE FINAL IS BEHIND THE OAK" in page.locator("#tool-output details").inner_text()), "EXIF: readable text in the file is listed")
    page.evaluate(HIDE)
    # A fresh load of the preview's address fails once it is revoked (fetch is blocked by the CSP).
    preview_ok = page.evaluate("((src) => new Promise((r) => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = src + '#' + Math.random(); }))(document.querySelector('.media-preview').src)")
    page.evaluate(SHOW)
    check(preview_ok, "EXIF: hiding the app keeps the picture preview")
    page.screenshot(path=str(out / "phone-tool-exif.png"), full_page=True)

    # Colour layers
    page.goto(url + "#/tools/imagelayers")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("hidden.png", "image/png", hidden_png()))
    wait_until(lambda: page.locator(".media-canvas").is_visible(), seconds=5)
    check(LSB_MESSAGE in page.locator("#tool-output").inner_text(), "layers: text in the lowest bits is found")
    white = "(() => { const c = document.querySelector('.media-canvas'); const d = c.getContext('2d').getImageData(0, 50, c.width, 30).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 250) n += 1; return n; })()"
    check(page.evaluate(white) == 0, "layers: the faint text cannot be seen in the original")
    page.get_by_label("View", exact=True).select_option("bits")
    page.wait_for_timeout(300)
    check(page.evaluate(white) > 30, "layers: bit plane 0 of red shows the faint text")
    page.get_by_role("button", name="Next view").click()
    check(page.get_by_label("View", exact=True).input_value() == "original", "layers: Next view steps round to the original")
    page.get_by_label("View", exact=True).select_option("bits")
    page.wait_for_timeout(300)
    page.screenshot(path=str(out / "phone-tool-layers.png"), full_page=True)

    # QR and barcodes from pictures
    page.goto(url + "#/tools/qrscan")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("qr.png", "image/png", (FIXTURES / "qr-coordinate.png").read_bytes()))
    wait_until(lambda: "51.787" in page.locator("#tool-output").inner_text(), seconds=8)
    text = page.locator("#tool-output").inner_text()
    check("N 59° 51.787 E 017° 38.164" in text and "QR code" in text, "QR: a QR code picture is read")
    check(page.locator('#tool-output a[href^="#/map?p="]').count() == 1, "QR: a coordinate in a QR code can be shown on the map")
    page.set_input_files("#tool-form input[type=file]", file_payload("ean.png", "image/png", ean13_png()))
    wait_until(lambda: "5901234123457" in page.locator("#tool-output").inner_text(), seconds=5)
    check("5901234123457" in page.locator("#tool-output").inner_text(), "barcode: an EAN-13 picture is read")

    # QR from the (fake) camera; it stops by itself when a code is found
    page.get_by_role("button", name="Scan with the camera").click()
    found = wait_until(lambda: "51.787" in page.locator("#tool-output").inner_text() and page.evaluate(LIVE_TRACKS) == 0, seconds=10)
    check(found, "QR: the camera reads the code and turns itself off")
    # With the QR reader blinded the camera keeps running, until the page is left.
    page.evaluate("window.jsQR = () => null")
    page.get_by_role("button", name="Scan with the camera").click()
    wait_until(lambda: page.evaluate(LIVE_TRACKS) > 0, seconds=5)
    page.wait_for_timeout(600)
    check(page.locator(".media-video").is_visible() and page.evaluate(LIVE_TRACKS) > 0, "QR: the camera picture shows while scanning")
    page.screenshot(path=str(out / "phone-tool-qrscan-camera.png"))
    page.goto(url + "#/tools")
    page.wait_for_selector("#view-tools", state="visible")
    check(wait_until(lambda: page.evaluate(LIVE_TRACKS) == 0, seconds=3), "QR: leaving the page stops the camera")
    page.goto(url + "#/tools/qrscan")
    page.wait_for_selector("#view-tool", state="visible")
    check_slow_permission(page, "Scan with the camera", "Stop the camera", "QR camera", check, wait_until)
    page.evaluate("delete window.jsQR")  # the real reader again (it stays loaded)

    # Spectrogram
    page.goto(url + "#/tools/spectrogram")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("tones.wav", "audio/wav", wav_bytes(spectro_samples(), 16000)))
    wait_until(lambda: "of sound" in page.locator("#tool-form .media-status").inner_text(), seconds=8)
    check(page.locator(".media-spectro").is_visible(), "spectrogram: a sound file is drawn")
    page.get_by_label("Pitches shown").select_option(label="0–8 kHz")
    wait_until(lambda: "0 to 8 kHz" in page.locator(".media-spectro").get_attribute("aria-label"), seconds=3)
    label = page.locator(".media-spectro").get_attribute("aria-label")
    check("0 to 8 kHz" in label and "2 s" in label, "spectrogram: the picture is described for screen readers")
    # Where the 6 kHz tone is (the second half, the upper part of 0–8 kHz), the picture is dark.
    level = "(() => { const c = document.querySelector('.media-spectro'); const d = c.getContext('2d').getImageData(Math.round(c.width * %s), Math.round(c.height * 0.25), 1, 1).data; return d[0]; })()"
    check(page.evaluate(level % "0.75") < 80 and page.evaluate(level % "0.25") > 180, "spectrogram: the 6 kHz tone shows where it is")
    page.get_by_role("button", name="Zoom in").click()
    page.wait_for_timeout(200)
    check(page.locator(".media-spectro").get_attribute("aria-label") != label, "spectrogram: zoom changes the view")
    page.locator(".media-spectro").focus()
    page.keyboard.press("ArrowRight")
    page.screenshot(path=str(out / "phone-tool-spectrogram.png"), full_page=True)

    # DTMF: file, microphone (fake device plays tones), playing
    page.goto(url + "#/tools/dtmf")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("phone.wav", "audio/wav", wav_bytes(dtmf_samples("0701234567#*9"), 8000)))
    wait_until(lambda: "0701234567#*9" in page.locator("#tool-output").inner_text(), seconds=5)
    check("0701234567#*9" in page.locator("#tool-output").inner_text(), "DTMF: tones in a sound file are decoded")
    page.get_by_role("button", name="Listen with the microphone").click()
    heard = wait_until(lambda: "0701234567" in page.locator("#tool-output").inner_text(), seconds=12)
    check(heard, "DTMF: tones from the microphone are decoded")
    page.get_by_role("button", name="Stop listening").click()
    check(wait_until(lambda: page.evaluate(LIVE_TRACKS) == 0, seconds=3), "DTMF: Stop turns the microphone off")
    page.get_by_label("Keys to play").fill("123")
    page.get_by_role("button", name="Play", exact=True).click()
    page.locator(".dtmf-key", has_text="5").click()
    check(page.get_by_label("Keys to play").input_value() == "1235", "DTMF: the keypad plays and adds keys")
    page.screenshot(path=str(out / "phone-tool-dtmf.png"), full_page=True)
    # The app going to the background stops the microphone too.
    page.get_by_role("button", name="Listen with the microphone").click()
    wait_until(lambda: page.evaluate(LIVE_TRACKS) > 0, seconds=5)
    page.evaluate(HIDE)
    check(wait_until(lambda: page.evaluate(LIVE_TRACKS) == 0, seconds=3), "DTMF: hiding the app stops the microphone")
    page.evaluate(SHOW)
    check_slow_permission(page, "Listen with the microphone", "Stop listening", "DTMF microphone", check, wait_until)

    # Morse from audio
    page.goto(url + "#/tools/morseaudio")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("cq.wav", "audio/wav", wav_bytes(morse_samples("CQ GEOCACHE 59 N"), 8000)))
    wait_until(lambda: "CQ GEOCACHE 59 N" in page.locator("#tool-output").inner_text(), seconds=5)
    check("CQ GEOCACHE 59 N" in page.locator("#tool-output").inner_text(), "Morse: beeps in a sound file are decoded")
    check("700 Hz" in page.locator("#tool-output").inner_text(), "Morse: the tone is found")
    page.screenshot(path=str(out / "phone-tool-morseaudio.png"), full_page=True)
    page.get_by_role("button", name="Listen with the microphone").click()
    wait_until(lambda: page.evaluate(LIVE_TRACKS) > 0, seconds=5)
    page.goto(url + "#/tools/dtmf")
    page.wait_for_selector("#view-tool", state="visible")
    check(wait_until(lambda: page.evaluate(LIVE_TRACKS) == 0, seconds=3), "Morse: leaving the page stops the microphone")

    # Dark theme screenshots
    page.goto(url + "#/more")
    page.select_option("#set-theme", "dark")
    page.goto(url + "#/tools/spectrogram")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("tones.wav", "audio/wav", wav_bytes(spectro_samples(), 16000)))
    wait_until(lambda: "of sound" in page.locator("#tool-form .media-status").inner_text(), seconds=8)
    page.wait_for_timeout(200)
    page.screenshot(path=str(out / "phone-tool-spectrogram-dark.png"), full_page=True)
    page.goto(url + "#/tools/qrscan")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("qr.png", "image/png", (FIXTURES / "qr-coordinate.png").read_bytes()))
    check(wait_until(lambda: "51.787" in page.locator("#tool-output").inner_text(), seconds=8), "QR: read again after the camera test")
    page.screenshot(path=str(out / "phone-tool-qrscan-dark.png"), full_page=True)
    page.goto(url + "#/tools/dtmf")
    page.wait_for_selector("#view-tool", state="visible")
    page.screenshot(path=str(out / "phone-tool-dtmf-dark.png"), full_page=True)
    page.goto(url + "#/more")
    page.select_option("#set-theme", "auto")

    # Swedish: every text on these pages has a translation
    with page.expect_navigation():
        page.select_option("#set-ui-lang", "sv")
    page.add_init_script("window.__pbMissing = new Set()")
    page.goto(url + "#/tools")
    page.reload()
    page.wait_for_selector("#view-tools", state="visible")
    page.evaluate("window.__pbMissing.clear()")  # the rest of the app is checked elsewhere
    page.goto(url + "#/tools/exif")
    page.wait_for_selector("#view-tool", state="visible")
    page.set_input_files("#tool-form input[type=file]", file_payload("cache.jpg", "image/jpeg", exif_jpeg()))
    wait_until(lambda: "51.787" in page.locator("#tool-output").inner_text(), seconds=5)
    page.locator("#tool-output details summary").click()
    page.screenshot(path=str(out / "phone-tool-exif-swedish.png"), full_page=True)
    for tool, name, mime, data in [("imagelayers", "hidden.png", "image/png", hidden_png()),
                                   ("qrscan", "qr.png", "image/png", (FIXTURES / "qr-coordinate.png").read_bytes()),
                                   ("spectrogram", "tones.wav", "audio/wav", wav_bytes(spectro_samples(), 16000)),
                                   ("dtmf", "phone.wav", "audio/wav", wav_bytes(dtmf_samples("123"), 8000)),
                                   ("morseaudio", "cq.wav", "audio/wav", wav_bytes(morse_samples("CQ"), 8000))]:
        page.goto(url + f"#/tools/{tool}")
        page.wait_for_selector("#view-tool", state="visible")
        page.set_input_files("#tool-form input[type=file]", file_payload(name, mime, data))
        page.wait_for_timeout(1200)
        if tool == "imagelayers":
            page.locator("#tool-form select").first.select_option("bits")
    page.locator("#tool-form button", has_text="Lyssna").click()
    page.wait_for_timeout(1500)
    page.screenshot(path=str(out / "phone-tool-morseaudio-swedish.png"), full_page=True)
    missing = sorted(s for s in page.evaluate("[...window.__pbMissing]") if any(c.isalpha() for c in s))
    check(not missing, "Swedish: every text on the image and audio pages is translated" + (f" – missing: {missing}" if missing else ""))
    page.goto(url + "#/more")
    with page.expect_navigation():
        page.select_option("#set-ui-lang", "auto")
    ctx.close()
    browser.close()
