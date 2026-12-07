# HANDOFF

Rules version: v1.14
Inventory: 2026-11-28
Project language: English (product text and README)

## Current state
- Version 0.2.0 (runs A–C done 2026-12-07): auto-solver with spoiler guard and hints, about 25 tools (text, numbers, symbols, coordinates, words) plus cheat sheets, cache folders with the formula workspace (fill-in and paste modes), photos and backup, coordinate conversion incl. SWEREF 99 TM / RT90 / UTM, and an OpenStreetMap map.
- Plain HTML/CSS/JS modules, no build step. Logic in `js/lib/` (no DOM, unit-tested with Node), UI in `js/ui/`, tool definitions in `js/tools/registry.js`. Leaflet 1.9.4 vendored in `vendor/leaflet/` (BSD-2). Fonts in `fonts/` (OFL).
- Verify: `npm test` (unit tests, Node 22) and `python3 tests/smoke_test.py` (Playwright + Chrome, phone and desktop size, offline, map tiles stubbed).
- Project description, tool catalogue and version plan: [docs/PROJECT.md](docs/PROJECT.md).
- Design sketches (design canvas, outside the repo): https://claude.ai/artifact/SM9KWGEc5naJVdvRjXnFhe – row A is the chosen style and covers Solve, formula (both modes), My caches, Tools, Go to a point, Ask Claude and a desktop layout.

## Next steps
- Next runs: see "Proposed runs" in [BACKLOG.md](BACKLOG.md).

## Publishing
- GitHub Pages from the `main` branch, root folder: https://badbagel47.github.io/gc-pocket-brain/ (live since 2026-12-07).
- Every release: bump `APP_VERSION` in `js/app.js` and `CACHE_VERSION` in `sw.js` (same number) and list new files in `APP_FILES` in `sw.js`. The smoke test checks both. Phones then get a "A new version is ready – Reload" message.
- Verify: `python3 tests/smoke_test.py` (phone and desktop size, settings, offline start, release file list).

## Inventory (2026-11-28)
- Repo was empty: no commits, branches (other than the default `main`), pull requests or Issues.
- No existing documentation. No sensitive information found.
- Legal review: notes in docs/PROJECT.md section 9 and as questions in BACKLOG.md.

## Decisions
- 2026-11-28: Web app (PWA), mobile first but good on desktop; works offline; runs entirely in the browser.
- 2026-11-28: Decoding in English and Swedish from the start (Swedish alphabet option with Å, Ä, Ö); more languages later.
- 2026-11-28: Auto-solver that tries all methods and scores the results; formula workspace with a "fill in" mode and a "paste text" mode.
- 2026-11-28: No AI key; parsing and solving are rule-based and run on the device.
- 2026-12-07: Addition to the above: an optional "Ask Claude" solver (F-021) using the user's own Claude API key, stored only on the device and called directly from the browser. No central key or server. Everything else stays rule-based and works without it.
- 2026-12-07: Word lists (Q3): v1 uses small word and letter-frequency lists written for this project; larger open-licence lists can be added later and credited on the About page.
- 2026-12-07: Map (Q4): OpenStreetMap tiles via Leaflet (hosted in the repo), loaded only when the map is opened; attribution shown; no offline prefetching.
- 2026-12-07: Import supports GPX only (Pocket Query zip/GPX). No LOC support: it holds only code, name and coordinate.
- 2026-12-07: The Claude API key is saved on the device automatically and is easy to remove ("Remove key" in Settings and in the Ask Claude sheet).
- 2026-12-07: Ask Claude is for help along the way, not mass solving: one cache at a time, never automatic or bulk. Text from one imported geocaching.com cache may be sent when the user picks it (the sheet says where it comes from). Answers come as a hint ladder in several steps by default; the full solution is a separate, unmistakably marked reveal.
- 2026-11-28: Spoiler guard with "just a hint" is on by default and can be turned off in Settings.
- 2026-11-28: Design style "Field notebook" (row A of the sketches). Contour rings are perfect circles and always drawn behind content.
- 2026-11-28: geocachingtoolbox.com is used as a checklist of tools; all code and text are our own.
- 2026-11-28: The repo is public and is published with GitHub Pages (nothing secret in this project).
- 2026-11-28: Font files are hosted in the repo, not loaded from Google (privacy).
- 2026-12-07: Geocaching.com data comes only from files the user downloads (Pocket Query GPX), imported manually (F-018). No official API (needs a partner agreement) and no scraping or automated login (against the Terms of Use, risks the account). Logging via a field notes file uploaded under Drafts (F-019). Emailed-in PQs parked (F-020).

## Test data
- 2026-12-07: A real Pocket Query (GPX zip, 1000 caches) was inspected; format notes are in docs/PQ-FORMAT.md. The file is not in the repo (personal-use licence); ask the user to upload it again when testing F-018, and use synthetic files for automated tests.

## Environment notes
- 2026-11-28 (cloud session): can push to main; GitHub GraphQL and some REST paths (e.g. Pages settings) are blocked through the session proxy, so repo settings need manual steps. Chrome + Python Playwright available for the smoke test.
- 2026-12-07: Runs A–C (v0.2.0) were reviewed by a separate agent (Fable) before release. Fixed in the same run: lost edits during saves, silent save failures, script risk from SVG photos in backups, unchecked backup files, restore overwriting newer folders, slow prime tool, stale final on formula errors, NATO ranking, paste-mode misreads, Swedish number-word grammar, coordinate parsing with decimal commas and labels, touch targets, map tap highlight and focus handling. Not done (minor): stage labels on keyboard-only map markers, tile reload after coming back online, the whole clue in the "Open in tool" link.
- 2026-11-28: F-001 was reviewed by a separate agent (Fable); its findings were fixed in the same run (offline cache could be overwritten by other pages, update flow, focus ring contrast, touch targets, iOS install hint, and more).

## One-time actions
- Done (2026-12-07): GitHub Pages turned on (branch `main`, root). The site loads at https://badbagel47.github.io/gc-pocket-brain/.

## Pending adaptation
None.
