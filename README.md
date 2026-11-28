# Pocket Brain

A pocket toolbox for solving geocaching multis and mysteries: paste anything and let it find the method, keep a folder per cache, and work out final coordinates from formulas. Mobile first, works offline, decodes English and Swedish.

**Open the app:** https://badbagel47.github.io/gc-pocket-brain/

Status: early version. The app shell is in place; the solving tools arrive step by step. See [docs/PROJECT.md](docs/PROJECT.md) for the full description and tool list.

## Install on your phone

Open the link above in your phone's browser and choose **Install app** (Android) or **Share → Add to Home Screen** (iPhone). After the first visit it works without a connection.

## Privacy

Everything runs in your browser. Your notes, caches and settings stay on your device, and nothing you type is sent anywhere.

## Development

Plain HTML, CSS and JavaScript modules – no build step.

- Run locally: `python3 -m http.server` in the repo folder, then open http://localhost:8000/
- Smoke test: `python3 tests/smoke_test.py` (needs `pip install playwright` and Chrome or `playwright install chromium`)
- Releasing: bump `APP_VERSION` in `js/app.js` and `CACHE_VERSION` in `sw.js`, and add any new files to the list in `sw.js`.

Fonts (Bitter, Inter, IBM Plex Mono) are included under the SIL Open Font License; see `fonts/`.
