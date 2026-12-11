# Pocket Brain

A pocket toolbox for solving geocaching multis and mysteries: paste anything and let it find the method, keep a folder per cache, and work out final coordinates from formulas. Mobile first, works offline, decodes English and Swedish.

**Open the app:** https://badbagel47.github.io/gc-pocket-brain/

Status: version 0.4. What works:

- **Solve**: paste any clue; every simple method is tried at once and scored as English or Swedish. Answers stay hidden until you tap (with a "just a hint" option).
- **Tools**: Caesar, ROT13/47, Atbash, Vigenère, letter frequency, A=1, ASCII, number bases, Roman numerals, digit sums, phone keypad, primes, number words, Morse, NATO, word value, and coordinate tools (convert incl. SWEREF 99 TM, RT90 and UTM, projection, distance and bearing, midpoint). Plus cheat sheets.
- **Image and audio**: picture information (EXIF, GPS position, comments and hidden text in the file), colour layers and bit planes for hidden text, a QR and barcode reader (picture or camera), a spectrogram for sound files, DTMF tones and Morse from sound (file or microphone).
- **My caches**: a folder per cache with a formula workspace – fill in values or paste your notes – that works out the final, warns about odd values and lists possible points when a value is missing. Notes, photos and a backup file.
- **Imported caches**: import Pocket Query zips and list GPX files from geocaching.com (file picker, or share the file to the installed app on Android). Search and filter by type and status, read the description (shown safely, with text the owner hid marked), hint behind the spoiler guard, waypoints and logs, and start a folder with the listing text ready. A "solved" list marks your solved caches.
- **Ask Claude** (optional): ask Claude for help with your own Claude API key. Shows what is sent and the cost first, answers as hints one step at a time, and checks the answer on your device when it can.
- **Caching mode**: imported caches on the map by type and status, a cache's stages as a numbered route, navigation with arrow and distance (and the compass where the phone has one), found / did not find and a note per cache, and an overview of upcoming events.
- **Map**: your finals and listed coordinates on OpenStreetMap.
- **English or Swedish**: the whole app in either language (Settings → App language); it starts in the phone's language.

See [docs/PROJECT.md](docs/PROJECT.md) for the full plan.

## Install on your phone

Open the link above in your phone's browser and choose **Install app** (Android) or **Share → Add to Home Screen** (iPhone). After the first visit it works without a connection.

## Privacy

Everything runs in your browser. Your notes, caches, imported files and settings stay on your device. Nothing you type is sent anywhere, except text you choose to send with Ask Claude (to Anthropic, with your own key, after you tap Send). Pictures, sounds, the camera and the microphone are only used on your device: the camera and microphone start when you tap and stop when you leave the page, and nothing is recorded, saved or sent. Your Claude key is saved on your device only and never in backups.

Geocaching is a registered trademark of Groundspeak, Inc. Pocket Brain is not made by or connected to Geocaching HQ.

## Development

Plain HTML, CSS and JavaScript modules – no build step.

- Run locally: `python3 -m http.server` in the repo folder, then open http://localhost:8000/
- Unit tests: `npm test` (Node 22)
- Smoke test: `python3 tests/smoke_test.py` (needs `pip install playwright` and Chrome or `playwright install chromium`)
- Releasing: bump `APP_VERSION` in `js/app.js` and `CACHE_VERSION` in `sw.js`, and add any new files to the list in `sw.js`.

Fonts (Bitter, Inter, IBM Plex Mono) are included under the SIL Open Font License; see `fonts/`. The map uses [Leaflet](https://leafletjs.com/) (BSD 2-Clause, `vendor/leaflet/`) and map data © OpenStreetMap contributors. QR codes are read with [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (Apache License 2.0, `vendor/jsqr/`) where the browser has no built-in barcode reader.
