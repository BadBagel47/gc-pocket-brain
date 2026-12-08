# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: a usable first version on the phone as soon as possible.

- **A** – strong model, high level – Navigation with geo-kit (In progress 2026-12-08, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - F-027 – Use geo-kit (v0.6.0) for GPS and compass on the navigation page, with the accuracy cone around the arrow (reported on iPhone, estimated on Android and marked as such; geo-kit F-022 is done since 2026-12-08)
  - Questions (geo-kit's integration guide): How is the phone held while navigating? Recommendation: flat like a map (`map`), as with a map app. Must the compass work? Recommendation: no, the distance and an arrow towards north still help. Computers without GPS? Recommendation: allow, because the rest of the app works there.
- **B** – strong model, medium level – More tools (In progress 2026-12-08, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - F-010 – v2 ciphers and number tools
  - F-013 – Pattern search and anagrams, English and Swedish
  - F-014 – Antipodes, line and circle intersections, GC code ↔ GC ID
  - F-025 – Digits → number words

Not in a run yet: F-009, F-011, F-019 and v3 (F-015–F-017).
Parked: F-020 (Pocket Queries emailed in automatically), F-023 (offline maps), D-003 (check how a geocaching.com list becomes a Pocket Query).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| F-009 | Symbol alphabets with search by appearance (PROJECT.md 6.3 v2) | Medium | v2 |
| F-010 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). v2 ciphers and number tools (PROJECT.md 6.1, 6.2 v2) | Medium | v2 |
| F-011 | Chains: send a result into the next tool | Medium | v2 |
| F-013 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Word tools: pattern search and anagrams, English and Swedish | Medium | v2 |
| F-014 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). v2 coordinate tools: antipodes, line and circle intersections, GC code ↔ GC ID | Medium | v2 |
| F-015 | Image and audio tools (PROJECT.md 6.4) | Low | v3 |
| F-016 | Hard ciphers and automatic Vigenère/substitution solvers (PROJECT.md 6.1 v3) | Low | v3 |
| F-017 | Extras: QR generator, log sheet, Dutch grid, Sudoku, what3words (needs their service) | Low | v3 |
| F-019 | Field notes export: build a drafts file from found caches for upload under Drafts on geocaching.com (logging without the API) | Medium | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| D-003 | Parked: check how to turn a geocaching.com list (e.g. the "solved" list) into a Pocket Query ("Bookmark Pocket Query"), so it can run on a schedule. Until then the list is downloaded as GPX, which the app also imports | Low | Parked |
| F-023 | Parked 2026-12-08: the map is streamed for now. Offline maps: save a chosen area for use without a connection. Not from tile.openstreetmap.org (its policy forbids offline/bulk download). Proposal to look at later: Thunderforest with the user's own free key (Hobby Project plan, 150,000 tiles a month; its terms allow caching tiles in the browser and on the device for offline use); the key is pasted in Settings like the Claude key. Alternative: own map files built from open map data (Protomaps) | Medium | v2 |
| F-025 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Digits → number words in English and Swedish (42 → "forty-two", "fyrtiotvå"); the other direction is already in the Number words tool | Low | v2 |
| F-027 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Navigation with geo-kit (BadBagel47/geo-kit): use the owner's shared GPS and compass module on the navigation page instead of Pocket Brain's own code, so fixes made in geo-kit reach this app too (true north, iPhone handling, calibration screens, weak-GPS notices). Copy `dist/` at a pinned tag into `vendor/geo-kit` (the app's Content Security Policy and offline use rule out loading it from a CDN; geo-kit D-016 point 5). Then show the compass accuracy as a cone around the arrow, like Google Maps: iPhone reports it; Android gets an estimate (geo-kit F-022, done in geo-kit v0.6.0 on 2026-12-08). Requested 2026-12-08 | Medium | v2 |

## Done

| ID | Title | Done |
|---|---|---|
| F-026 | App language (v0.4.0): English or Swedish for the whole app, chosen in Settings, starting in the phone's language; dates in the chosen language; Ask Claude answers in it | 2026-12-08 |
| F-022 | Caching mode (v0.4.0): imported caches on the map coloured by type and status with a legend and toggles; solved finals with a dashed line to the listed position (folder final, or corrected coordinates with an optional typed listed coordinate); one cache's route on the map (numbered stages joined by a line, parking and reference points, final); waypoint order changed with up/down arrows in the list (not by dragging on the map); waypoints added by hand (coordinate or GPS); hidden waypoints listed as "no coordinates"; status not started / solved / found / did not find and a field note per cache, kept on the device and in backups | 2026-12-08 |
| F-012 | Live field navigation (v0.4.0, built with F-022): navigation page with arrow, distance, bearing and GPS accuracy; turns with the compass where the phone has one (iPhone asks first); keeps the screen on | 2026-12-08 |
| F-024 | Events overview (v0.4.0): upcoming events from imported files sorted by date and time, past events on request, place and distance from you | 2026-12-08 |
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
