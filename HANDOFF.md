# HANDOFF

Rules version: v1.14
Inventory: 2026-11-28
Project language: English (product text and README)

## Current state
- Version 0.7.0 (2026-12-11): field notes file for geocaching.com drafts (F-019, `js/lib/fieldnotes.js`, `js/ui/fieldnotes.js`; marks in `gcuser` gained `logType`, `nm`, `nmText`, `logAt`, `exportedSig`, `exportedAt`) and symbol alphabets with search by appearance (F-009, `js/lib/symboldata.js`, `js/lib/symbols.js`, `js/ui/symbols.js`).
- Version 0.6.0 (2026-12-08): chains between tools (F-011), quieter parsing of cache descriptions (B-002), geo-kit update proposals by a daily workflow (F-028; when an issue "geo-kit vX.Y.Z is ready to take in" appears, merge its branch, bump the app version and release).
- Version 0.5.0 (2026-12-08): navigation with geo-kit and an accuracy cone (F-027), 19 new tools: v2 ciphers and number tools (F-010), pattern search and anagrams (F-013), antipode, line/circle intersections and GC code ↔ ID (F-014), digits → number words (F-025). Logic for the new tools in `js/lib/classic.js`, `mathtools.js`, `gccode.js`, `words.js`, `wordlist.js`.
- geo-kit: a copy of 0.6.0 in `vendor/geo-kit` (made with geo-kit's `scripts/vendor.mjs`; never edit it – fix geo-kit first, then copy a new tag and list its files in `APP_FILES`). Used only by `js/ui/nav.js`. geo-kit's own HANDOFF lists Pocket Brain as "Planned"; it should say "In use, 0.6.0" (reported to the owner 2026-12-08, this session cannot write to geo-kit).
- Version 0.4.0 (2026-12-08): the whole app in English or Swedish (F-026, `js/i18n.js` + `js/i18n/sv.js`; text given to `h()` is translated, user data goes through `raw()`), caching mode (F-022: imported caches on the map, routes, navigation page, field notes, did-not-find, own waypoints and order) and the events overview (F-024).
- Version 0.3.0 (2026-12-07): GPX import of Pocket Query zips and list GPX files with a cache list, cache pages and a "solved" list (F-018), and optional Ask Claude with the user's own key (F-021). Imported caches live in IndexedDB stores `gc`, `gcdetail` and `gcuser` (the user's marks, kept when imports are removed and included in backups).
- Version 0.2.0 (runs A–C done 2026-12-07): auto-solver with spoiler guard and hints, about 25 tools (text, numbers, symbols, coordinates, words) plus cheat sheets, cache folders with the formula workspace (fill-in and paste modes), photos and backup, coordinate conversion incl. SWEREF 99 TM / RT90 / UTM, and an OpenStreetMap map.
- Plain HTML/CSS/JS modules, no build step. Logic in `js/lib/` (no DOM, unit-tested with Node), UI in `js/ui/`, tool definitions in `js/tools/registry.js`. Leaflet 1.9.4 vendored in `vendor/leaflet/` (BSD-2). Fonts in `fonts/` (OFL).
- Verify: `npm test` (unit tests, Node 22) and `python3 tests/smoke_test.py` (Playwright + Chrome, phone and desktop size, offline, map tiles stubbed, synthetic GPX files, Claude API answered with a made-up reply, compass simulated for the navigation page). Python Playwright may need `pip install playwright` first; it uses the installed Chrome.
- Ask Claude: model ids and prices (Haiku/Sonnet/Opus 5.5) were checked on platform.claude.com on 2026-12-07 and are in `js/lib/claude.js`. The answer is requested as structured JSON output (`output_config.format`), because Sonnet 5.5 and Opus 5.5 reject a forced `tool_choice` (B-001). This session has no API key, so requests are only tested against a made-up reply; the user tried the real API on 2026-12-07 (that is how B-001 was found).
- Project description, tool catalogue and version plan: [docs/PROJECT.md](docs/PROJECT.md).
- Design record: [docs/design/](docs/design/README.md) – a copy of the sketches from the design canvas (https://claude.ai/artifact/SM9KWGEc5naJVdvRjXnFhe, row A is the chosen style) and screenshots of every screen (phone in English and Swedish, desktop). Refresh the screenshots with `python3 tests/design_screens.py` after design changes.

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
- 2026-12-08: App language (Q8): English and Swedish; the app starts in the phone's language (Swedish on a Swedish phone, otherwise English) and can be changed in Settings. Product text in the code stays English and is the key for the Swedish text.
- 2026-12-08: Offline maps (Q7): parked. The map is streamed from OpenStreetMap for now. Thunderforest with the user's own free key is the proposal to look at later (its terms allow caching tiles on the device for offline use).
- 2026-12-08: Navigation with geo-kit (F-027, owner's "rek"): the phone is held flat like a map (geo-kit's `map` mode); the compass is not required (distance and an arrow towards north still help); computers without GPS may open the navigation page.
- 2026-12-08: Field notes export (F-019, Q1): log types Found it, Didn't find it, Write note and Needs maintenance. Changed the same day: exports do not include every cache again (it would give many duplicate drafts on geocaching.com); each export holds new caches and those changed since the last export, and lists the changed ones so their old draft can be deleted (Q4).
- 2026-12-11: Field notes (F-019, Q3): a log type choice next to the field note (Found it / Didn't find it / Write note); Needs maintenance is a separate tick that adds its own line.
- 2026-12-11: Symbol alphabets (F-009, Q2): start with about ten common ones (pigpen, Templar, semaphore, braille, Moon, dancing men, finger alphabet, Elder Futhark, maritime flags, Maya numerals), drawn by us.
- 2026-12-11: Travel there with Vilse (F-029, Q5–Q7): button on the cache page, event cards and the navigation page; destination is the same point as Navigate (the solved final); events arrive by the start time. The button is off by default and turned on in Settings, since Vilse is only made for local use. The owner allows talking with the Vilse session directly.
- 2026-11-28: Spoiler guard with "just a hint" is on by default and can be turned off in Settings.
- 2026-11-28: Design style "Field notebook" (row A of the sketches). Contour rings are perfect circles and always drawn behind content.
- 2026-11-28: geocachingtoolbox.com is used as a checklist of tools; all code and text are our own.
- 2026-11-28: The repo is public and is published with GitHub Pages (nothing secret in this project).
- 2026-11-28: Font files are hosted in the repo, not loaded from Google (privacy).
- 2026-12-07: Geocaching.com data comes only from files the user downloads (Pocket Query GPX), imported manually (F-018). No official API (needs a partner agreement) and no scraping or automated login (against the Terms of Use, risks the account). Logging via a field notes file uploaded under Drafts (F-019). Emailed-in PQs parked (F-020).

## Test data
- 2026-12-07: F-018 was also tried locally with the user's real Pocket Query zip (1000 caches) and "solved" list GPX (75 caches); neither is in the repo.
- 2026-12-07: A real Pocket Query (GPX zip, 1000 caches) was inspected; format notes are in docs/PQ-FORMAT.md. The file is not in the repo (personal-use licence); ask the user to upload it again when testing F-018, and use synthetic files for automated tests.

## Environment notes
- 2026-11-28 (cloud session): can push to main; GitHub GraphQL and some REST paths (e.g. Pages settings) are blocked through the session proxy, so repo settings need manual steps. Chrome + Python Playwright available for the smoke test.
- 2026-12-08: F-011, B-002 and F-028 (v0.6.0) were reviewed by a separate agent before release. Fixed in the same run: the chain's back-link parameter clashing with tools that have an input called "from" (now `_from`, with a unit test), a crafted back link breaking the page, the listing rename changing comments and quoted text (now skipped) and being slow on broken input, long chains losing the back link, table values (every column can be sent now), Constants taking the sent value in the wrong field (`chainInput`), and the geo-kit update workflow running only the unit tests (it now runs the smoke test too, and its issue says to raise the app version).
- 2026-12-08: F-027, F-010, F-013, F-014 and F-025 (v0.5.0) were reviewed by a separate agent before release. Fixed in the same run: circle intersections returning one or a wrong point for geocaching-size circles, "You are close" from a rough position (and geo-kit's rough-position note hidden), focus lost when a geo-kit screen closed, geo-kit's screen hiding the back button from screen readers (`aria-modal` removed, the card under it made inert), Copy/Show on map covered by geo-kit's screens, "Finding your position…" under the blocked-location screen, a compass screen on computers (no compass is used there now), rail fence ignoring the offset with many rails, GC0, mismatched GC code limits, Swedish "tjugoettusen" (written and read), Swedish wording, "Copy first line" copying the match count, spaced numbers in Digits → number words (described), dates before 1582 (described). Workarounds for geo-kit 0.6.0, to remove when geo-kit fixes them (owner told; this session cannot write to geo-kit): a kit destroyed during its permission check (≤1.2 s) starts GPS afterwards, so `stopNav` destroys it again after 1.5 s; its screens are `aria-modal` even inside a container. Not done (minor): GPS is no longer paused by Pocket Brain while the app is hidden (browsers pause it in the background themselves; geo-kit pauses the compass).
- 2026-12-08: F-026, F-022 and F-024 (v0.4.0) were reviewed by a separate agent (Fable) before release. Fixed in the same run: a solved-list import wiping notes and own waypoints, a field note lost when a status was tapped right after typing (mark changes now run one after another), folder text that could be translated, a missing space in the Swedish import help, the screen lock left on after leaving navigation, a late GPS answer redrawing another cache's page, the arrow spinning a full turn across north, plus plural forms, Swedish wording, the keypad cheat sheet, the prime tool, distances with a decimal comma, map redraws, focus after reordering and bigger reorder buttons. Not done (minor): every change on a cache page redraws the whole page (a shown hint or expanded log closes again); the status filter mixes singular and plural Swedish labels; "Other" is "Annan" in all places.
- 2026-12-07: F-018 and F-021 (v0.3.0) were reviewed by a separate agent (Fable) before release. Fixed in the same run: the "solved" checkbox pre-ticked for names like "Unsolved", Mac-made zips failing, a crash when saving failed, re-imports dropping waypoints, waypoint files on their own, truncated Claude answers, a stray tap closing a paid answer, old tabs saving to memory after the storage upgrade, small print counted as hidden text, "Not started" hiding a later find, cost wording, zip-bomb limit, half-done saves, focus ring on file buttons. Not done (minor): any site could post a file to the share target (the user still has to tap Import, content is sanitised); white text on a dark parent background can be marked as hidden; the imported list re-reads all data on each filter change (fine for ~1000 caches).
- 2026-12-07: Runs A–C (v0.2.0) were reviewed by a separate agent (Fable) before release. Fixed in the same run: lost edits during saves, silent save failures, script risk from SVG photos in backups, unchecked backup files, restore overwriting newer folders, slow prime tool, stale final on formula errors, NATO ranking, paste-mode misreads, Swedish number-word grammar, coordinate parsing with decimal commas and labels, touch targets, map tap highlight and focus handling. Not done (minor): stage labels on keyboard-only map markers, tile reload after coming back online, the whole clue in the "Open in tool" link.
- 2026-11-28: F-001 was reviewed by a separate agent (Fable); its findings were fixed in the same run (offline cache could be overwritten by other pages, update flow, focus ring contrast, touch targets, iOS install hint, and more).

## One-time actions
- Done (2026-12-07): GitHub Pages turned on (branch `main`, root). The site loads at https://badbagel47.github.io/gc-pocket-brain/.

## Pending adaptation
None.
