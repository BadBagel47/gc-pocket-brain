# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: a usable first version on the phone as soon as possible.

- **A** – strong model, high level – Auto-solver and v1 text and number tools
  - F-002 – Auto-solver with character detection, scoring in English and Swedish, coordinate boost, spoiler guard and hints
  - F-007 – The v1 text, number, Morse and word-value tools
  - Question: Which word lists? They need licences that allow use. Recommendation: open-licence English and Swedish lists, credited on the About page.
- **B** – strong model, high level – Cache folders and formula workspace
  - F-003 – Cache folders saved on the device, with status and one-file backup
  - F-004 – Formula workspace, fill-in mode with stages, missing-value candidates, sanity check and working
  - F-005 – Formula workspace, paste-text mode that reads formulas and values from free text
- **C** – strong model, high level – Coordinates, map and tools page
  - F-006 – Coordinate parsing, conversion (incl. SWEREF 99 and RT90), projection, distance and midpoint, and a map view
  - F-008 – Tools page grouped by "I have…", with search, cheat sheets and recently used
  - Question: Which map? Recommendation: OpenStreetMap, loaded only when the map is opened (their servers see the IP address; their usage policy applies).
- **D** – strong model, high level – GPX import from geocaching.com (builds on B)
  - F-018 – Import Pocket Query GPX/ZIP files (file picker and Android share), cache list with filters, cache page with hint decode, waypoints and logs, "send to solver" and offline status
- **E** – strong model, high level – "Ask Claude" with your own key (builds on A)
  - F-021 – Optional Claude solver with the user's own API key: hint ladder step by step before a clearly marked full reveal, one cache at a time, confirmation of what is sent and the cost, answers checked by re-running the method locally
- **F** – strong model, high level – Caching mode: caches and finals on the map, navigation (builds on C and D)
  - F-022 – Imported caches and your solved finals on the map, navigate to a cache, waypoint or final, and mark found / did not find
  - F-023 – Offline maps for an area you choose
  - Question: Where should offline maps come from? The OpenStreetMap tile servers forbid saving areas for offline use. Recommendation: decide when F-023 starts; options are a provider that allows offline use (may cost money), or our own map files built from open map data and hosted with the app.

Parked: F-020 (Pocket Queries emailed in automatically), D-003 (check how a geocaching.com list becomes a Pocket Query).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| F-002 | Auto-solver: character detection, try all simple methods, English/Swedish scoring, coordinate boost, spoiler guard with hint (setting) (In progress 2026-12-07, cloud session) | High | v1 |
| F-003 | Cache folders: device storage, status, notes, photos, backup export/import (In progress 2026-12-07, cloud session) | High | v1 |
| F-004 | Formula workspace, fill-in mode: stages, missing-value candidates, sanity distance, two-digit warning, show working (In progress 2026-12-07, cloud session) | High | v1 |
| F-005 | Formula workspace, paste-text mode: rule-based parsing of formulas and values, highlighted chips (In progress 2026-12-07, cloud session) | High | v1 |
| F-006 | Coordinate basics: notation parser, conversion incl. SWEREF 99 TM and RT90, projection, distance/bearing/midpoint, map view (In progress 2026-12-07, cloud session) | High | v1 |
| F-007 | v1 text and number tools (PROJECT.md 6.1, 6.2, 6.3 Morse/NATO, 6.6 word value, 6.7 v1 cheat sheets) (In progress 2026-12-07, cloud session) | High | v1 |
| F-008 | Tools page: "I have…" groups, search, cheat sheets, recently used (In progress 2026-12-07, cloud session) | High | v1 |
| F-009 | Symbol alphabets with search by appearance (PROJECT.md 6.3 v2) | Medium | v2 |
| F-010 | v2 ciphers and number tools (PROJECT.md 6.1, 6.2 v2) | Medium | v2 |
| F-011 | Chains: send a result into the next tool | Medium | v2 |
| F-012 | Live field navigation: GPS + compass arrow, distance, accuracy | Medium | v2 |
| F-013 | Word tools: pattern search and anagrams, English and Swedish | Medium | v2 |
| F-014 | v2 coordinate tools: antipodes, line and circle intersections, GC code ↔ GC ID | Medium | v2 |
| F-015 | Image and audio tools (PROJECT.md 6.4) | Low | v3 |
| F-016 | Hard ciphers and automatic Vigenère/substitution solvers (PROJECT.md 6.1 v3) | Low | v3 |
| F-017 | Extras: QR generator, log sheet, Dutch grid, Sudoku, what3words (needs their service) | Low | v3 |
| F-018 | GPX import (file format notes: docs/PQ-FORMAT.md): Pocket Query GPX/ZIP via file picker and Android share target; cache list (name, type, D/T, filter multi/mystery); cache page (description, one-tap hint decode, extra waypoints, recent logs); "send to solver"; status not started/solved/found; stored on device, works offline. Builds on F-003 | High | v1 |
| F-019 | Field notes export: build a drafts file from found caches for upload under Drafts on geocaching.com (logging without the API) | Medium | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| F-021 | Ask Claude (optional): own Claude API key in Settings (saved on the device automatically, one-tap "Remove key" in Settings and in the Ask Claude sheet, never in backups); direct browser call; one cache at a time, never automatic or bulk (text may come from one picked imported cache, labelled as geocaching.com); per-request sheet showing what is sent and estimated cost; hint ladder by default (nudge, kind of method, how to apply) before a separate, clearly marked "Reveal the full solution"; Claude returns method + parameters, verified by local re-run, else marked unverified; model choice; strict CSP, no third-party scripts. Builds on F-002 | Medium | v2 |
| D-003 | Parked: check how to turn a geocaching.com list (e.g. the "solved" list) into a Pocket Query ("Bookmark Pocket Query"), so it can run on a schedule. Until then the list is downloaded as GPX, which the app also imports | Low | Parked |
| F-022 | Caching mode: imported caches on the map by type and status; solved finals shown at the user's final with a dashed line to the listed position (only for finals solved or entered in Pocket Brain: corrected coordinates set on geocaching.com silently replace the cache position in the PQ, see docs/PQ-FORMAT.md; the user can mark such a cache as "corrected" by hand and optionally type in the listed coordinate (shown on the cache page on geocaching.com) to get the line, or import a "solved" list GPX – search filter "Solved coordinates only" + "I haven't found", results added to a list, list downloaded as GPX – and every cache in it is marked solved, also in other imported files); import must accept both PQ zips and single list GPX files (format differences in docs/PQ-FORMAT.md); stages and other additional waypoints (from the PQ's separate waypoint file) as numbered pins in order with a line between them, order guessed from the waypoint prefix/name and changeable by dragging, waypoints whose coordinates the owner hid listed as "no coordinates", stages the user calculates in the formula workspace or adds by hand (typed coordinate or current GPS position) added to the same route; check with a real PQ whether waypoints and corrected coordinates the user added on geocaching.com are included; navigate to cache, waypoint or final (arrow + distance, shares F-012); found / DNF / note status on the device, feeding field notes (F-019). Builds on F-006, F-012, F-018 | Medium | v2 |
| F-023 | Offline maps: save a chosen area for use without a connection. Not from tile.openstreetmap.org (its policy forbids offline/bulk download); needs a provider that allows it or own map files from open data | Medium | v2 |

## Done

| ID | Title | Done |
|---|---|---|
| D-001 | Project description, tool catalogue, version plan and design direction (docs/PROJECT.md) | 2026-11-28 |
| F-001 | App shell: PWA, offline, five tabs, Field notebook theme (light/dark/auto), WEB.md basics, settings, tools overview, install support (v0.1.0) | 2026-11-28 |
| D-002 | Design: Field notebook versions of Tools, paste-text and Go to a point, plus a desktop layout (design canvas, row A) | 2026-11-28 |
