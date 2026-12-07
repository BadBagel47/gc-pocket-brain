# Pocket Brain

A pocket toolbox for solving geocaching multis and mysteries: paste anything and let it find the method, keep a folder per cache, and work out final coordinates from formulas. Mobile first, works offline, decodes English and Swedish.

**Open the app:** https://badbagel47.github.io/gc-pocket-brain/

Status: version 0.2. What works:

- **Solve**: paste any clue; every simple method is tried at once and scored as English or Swedish. Answers stay hidden until you tap (with a "just a hint" option).
- **Tools**: Caesar, ROT13/47, Atbash, Vigenère, letter frequency, A=1, ASCII, number bases, Roman numerals, digit sums, phone keypad, primes, number words, Morse, NATO, word value, and coordinate tools (convert incl. SWEREF 99 TM, RT90 and UTM, projection, distance and bearing, midpoint). Plus cheat sheets.
- **My caches**: a folder per cache with a formula workspace – fill in values or paste your notes – that works out the final, warns about odd values and lists possible points when a value is missing. Notes, photos and a backup file.
- **Map**: your finals and listed coordinates on OpenStreetMap.

See [docs/PROJECT.md](docs/PROJECT.md) for the full plan.

## Install on your phone

Open the link above in your phone's browser and choose **Install app** (Android) or **Share → Add to Home Screen** (iPhone). After the first visit it works without a connection.

## Privacy

Everything runs in your browser. Your notes, caches and settings stay on your device, and nothing you type is sent anywhere.

## Development

Plain HTML, CSS and JavaScript modules – no build step.

- Run locally: `python3 -m http.server` in the repo folder, then open http://localhost:8000/
- Unit tests: `npm test` (Node 22)
- Smoke test: `python3 tests/smoke_test.py` (needs `pip install playwright` and Chrome or `playwright install chromium`)
- Releasing: bump `APP_VERSION` in `js/app.js` and `CACHE_VERSION` in `sw.js`, and add any new files to the list in `sw.js`.

Fonts (Bitter, Inter, IBM Plex Mono) are included under the SIL Open Font License; see `fonts/`. The map uses [Leaflet](https://leafletjs.com/) (BSD 2-Clause, `vendor/leaflet/`) and map data © OpenStreetMap contributors.
