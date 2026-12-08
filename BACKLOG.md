# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: a usable first version on the phone as soon as possible.

- **A** – strong model, medium level – Swedish user interface
  - F-026 – Choose English or Swedish for the whole app in Settings
  - Question: Which language should the app start in? Recommendation: the phone's language (Swedish on a Swedish phone, otherwise English), and you can change it in Settings.
- **B** – strong model, high level – Caching mode: caches and finals on the map, navigation, events
  - F-022 – Imported caches, stages and your solved finals on the map, navigate to a cache, waypoint or final, and mark found / did not find
  - F-023 – Offline maps for an area you choose
  - F-024 – Events overview: upcoming events, past ones on request
  - Question: Where should offline maps come from? The OpenStreetMap tile servers forbid saving areas for offline use. Recommendation: decide when F-023 starts; options are a provider that allows offline use (may cost money), or our own map files built from open map data and hosted with the app.
- **C** – strong model, medium level – More tools
  - F-010 – v2 ciphers and number tools
  - F-013 – Pattern search and anagrams, English and Swedish
  - F-014 – Antipodes, line and circle intersections, GC code ↔ GC ID
  - F-025 – Digits → number words

Not in a run yet: F-009, F-011, F-012, F-019 and v3 (F-015–F-017).
Parked: F-020 (Pocket Queries emailed in automatically), D-003 (check how a geocaching.com list becomes a Pocket Query).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| F-009 | Symbol alphabets with search by appearance (PROJECT.md 6.3 v2) | Medium | v2 |
| F-010 | v2 ciphers and number tools (PROJECT.md 6.1, 6.2 v2) | Medium | v2 |
| F-011 | Chains: send a result into the next tool | Medium | v2 |
| F-012 | Live field navigation: GPS + compass arrow, distance, accuracy | Medium | v2 |
| F-013 | Word tools: pattern search and anagrams, English and Swedish | Medium | v2 |
| F-014 | v2 coordinate tools: antipodes, line and circle intersections, GC code ↔ GC ID | Medium | v2 |
| F-015 | Image and audio tools (PROJECT.md 6.4) | Low | v3 |
| F-016 | Hard ciphers and automatic Vigenère/substitution solvers (PROJECT.md 6.1 v3) | Low | v3 |
| F-017 | Extras: QR generator, log sheet, Dutch grid, Sudoku, what3words (needs their service) | Low | v3 |
| F-019 | Field notes export: build a drafts file from found caches for upload under Drafts on geocaching.com (logging without the API) | Medium | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| D-003 | Parked: check how to turn a geocaching.com list (e.g. the "solved" list) into a Pocket Query ("Bookmark Pocket Query"), so it can run on a schedule. Until then the list is downloaded as GPX, which the app also imports | Low | Parked |
| F-022 | Caching mode: imported caches on the map by type and status; solved finals shown at the user's final with a dashed line to the listed position (only for finals solved or entered in Pocket Brain: corrected coordinates set on geocaching.com silently replace the cache position in the PQ, see docs/PQ-FORMAT.md; the user can mark such a cache as "corrected" by hand and optionally type in the listed coordinate (shown on the cache page on geocaching.com) to get the line, or import a "solved" list GPX – search filter "Solved coordinates only" + "I haven't found", results added to a list, list downloaded as GPX – and every cache in it is marked solved, also in other imported files); import must accept both PQ zips and single list GPX files (format differences in docs/PQ-FORMAT.md); stages and other additional waypoints (from the PQ's separate waypoint file) as numbered pins in order with a line between them, order guessed from the waypoint prefix/name and changeable by dragging, waypoints whose coordinates the owner hid listed as "no coordinates", stages the user calculates in the formula workspace or adds by hand (typed coordinate or current GPS position) added to the same route; check with a real PQ whether waypoints and corrected coordinates the user added on geocaching.com are included; navigate to cache, waypoint or final (arrow + distance, shares F-012); found / DNF / note status on the device, feeding field notes (F-019). Builds on F-006, F-012, F-018 | Medium | v2 |
| F-023 | Offline maps: save a chosen area for use without a connection. Not from tile.openstreetmap.org (its policy forbids offline/bulk download); needs a provider that allows it or own map files from open data | Medium | v2 |
| F-024 | Events overview: list of upcoming events (Event, Mega, Giga, CITO and similar) from imported files, sorted by date with time, place and distance; toggle to also show past events. Only events included in an imported Pocket Query or list GPX can be shown. Builds on F-018 | Medium | v2 |
| F-025 | Digits → number words in English and Swedish (42 → "forty-two", "fyrtiotvå"); the other direction is already in the Number words tool | Low | v2 |
| F-026 | Swedish user interface: choose the app language (English or Swedish) in Settings. All screens, messages, tools and cheat sheets translated; the language choice is separate from the decode languages. Requested 2026-12-08 (the user expected the app to switch to Swedish) | High | v1 |

## Done

| ID | Title | Done |
|---|---|---|
| B-001 | Ask Claude always failed with "Claude could not answer this request" (v0.3.1). Cause: the request forced a tool call, which Sonnet 5.5 and Opus 5.5 reject with a 400 error. Fix: the answer is asked for as structured JSON output instead (works on all three models); other API errors now show Anthropic's own reason; more room for the answer; the prompt checks whether a "needs a visit" puzzle can be solved from the text alone | 2026-12-07 |
| F-018 | GPX import (v0.3.0): Pocket Query zips and list GPX files via file picker and Android share target; list with search, type/status filters and nearest-first; cache page with safely shown description (hidden text and source comments marked, pictures as links), hint behind the spoiler guard, waypoints in order, attributes and logs (own logs marked); status not started/solved/found and "corrected coordinates" mark kept on the device and in backups; "solved" list import; "Solve in a folder" with the listing text in paste mode; "Solve selected text" | 2026-12-07 |
| F-021 | Ask Claude (v0.3.0): own key in Settings (device only, Remove key in Settings and the sheet, never in backups), model choice (Haiku/Sonnet/Opus 5.5), sheet showing the text, its source and the highest cost before sending, one request at a time, hint ladder (nudge, method, how to) before a separately marked full reveal, answers re-run on the device and marked checked or unverified; strict Content Security Policy | 2026-12-07 |
| D-001 | Project description, tool catalogue, version plan and design direction (docs/PROJECT.md) | 2026-11-28 |
| F-002 | Auto-solver: character detection, all simple methods, EN/SV scoring, coordinate boost, spoiler guard with hint (v0.2.0) | 2026-12-07 |
| F-003 | Cache folders: device storage (IndexedDB), status, notes, photos, backup file export/restore (v0.2.0) | 2026-12-07 |
| F-004 | Formula workspace, fill-in mode: stages, missing-value candidates, distance to listed coordinates, warnings, working (v0.2.0) | 2026-12-07 |
| F-005 | Formula workspace, paste-text mode: reads formula and values from notes, highlighted (v0.2.0) | 2026-12-07 |
| F-006 | Coordinates: notation parser, DMM/DMS/DD, SWEREF 99 TM, RT90, UTM, projection, distance/bearing, midpoint, OSM map (v0.2.0) | 2026-12-07 |
| F-007 | v1 text, number, Morse, NATO, number-word and word-value tools (v0.2.0) | 2026-12-07 |
| F-008 | Tools page: "I have…" groups, search, cheat sheets (v0.2.0) | 2026-12-07 |
| F-001 | App shell: PWA, offline, five tabs, Field notebook theme (light/dark/auto), WEB.md basics, settings, tools overview, install support (v0.1.0) | 2026-11-28 |
| D-002 | Design: Field notebook versions of Tools, paste-text and Go to a point, plus a desktop layout (design canvas, row A) | 2026-11-28 |
