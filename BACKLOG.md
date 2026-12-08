# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: a usable first version on the phone as soon as possible.

- **A** – strong model, medium level – Logging finds without the API
  - F-019 – Field notes export: a drafts file with Found it, Didn't find it, Write note and Needs maintenance, for upload under Drafts on geocaching.com
  - Question: how is a cache marked for Write note / Needs maintenance? Recommendation: a log type choice next to the field note, and Needs maintenance as a separate tick that adds its own line.
- **B** – strong model, high level – Symbol alphabets
  - F-009 – Symbol alphabets with search by appearance (PROJECT.md 6.3 v2)
  - Question: which alphabets first? Recommendation: about ten common ones (pigpen, Templar, semaphore, braille, Moon, dancing men, finger alphabet, Elder Futhark, maritime flags, Maya numerals), drawn by us.
- **C** – strong model, medium level – Chains (In progress 2026-12-08, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - F-011 – Send a result into the next tool
- **D** – standard model, medium level – Upkeep (In progress 2026-12-08, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - B-002 – Parse cache descriptions in an inert template so newer Chrome does not even try (and log) blocked inline handlers
  - F-028 – Automatic update proposals for geo-kit bug fixes (geo-kit's workflow template; opens an issue with a ready branch, never changes main)

Not in a run yet: v3 (F-015–F-017).
Parked: F-020 (Pocket Queries emailed in automatically), F-023 (offline maps), D-003 (check how a geocaching.com list becomes a Pocket Query).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| B-002 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Newer Chrome logs a Content Security Policy error when a cache description has inline handlers (e.g. `onerror`): the description is parsed with DOMParser and Chrome reports the blocked handler. Nothing runs (the policy blocks it and the handlers are dropped), but the attempt should not happen. Fix: parse into an inert `<template>` instead. Found 2026-12-08 by the smoke test, which now ignores that one report | Low | v2 |
| F-028 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Automatic update proposals for geo-kit: copy geo-kit's `templates/update-geo-kit.yml` into `.github/workflows/`; once a day it looks for a geo-kit bug fix that has been out three days, puts it on a branch `geo-kit/vX.Y.Z`, runs the tests and opens an issue. Never changes main. Recommended by geo-kit's integration guide | Low | v2 |
| F-009 | Symbol alphabets with search by appearance (PROJECT.md 6.3 v2) | Medium | v2 |
| F-011 | In progress 2026-12-08 (session_019KYzrDb1sTnzVZgqFwhcsg). Chains: send a result into the next tool | Medium | v2 |
| F-015 | Image and audio tools (PROJECT.md 6.4) | Low | v3 |
| F-016 | Hard ciphers and automatic Vigenère/substitution solvers (PROJECT.md 6.1 v3) | Low | v3 |
| F-017 | Extras: QR generator, log sheet, Dutch grid, Sudoku, what3words (needs their service) | Low | v3 |
| F-019 | Field notes export: build a drafts file for upload under Drafts on geocaching.com (logging without the API). Log types (decided 2026-12-08): Found it, Didn't find it, Write note and Needs maintenance, with the field note as log text. Not every cache again on each export (decided 2026-12-08: it would give many duplicate drafts). Each export holds new caches and caches changed since the last export; the changed ones are listed so their old draft can be deleted on geocaching.com (decided 2026-12-08). Open question: how a cache is marked for Write note / Needs maintenance (recommendation: a log type choice next to the field note, and Needs maintenance as a separate tick that adds its own line) | Medium | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| D-003 | Parked: check how to turn a geocaching.com list (e.g. the "solved" list) into a Pocket Query ("Bookmark Pocket Query"), so it can run on a schedule. Until then the list is downloaded as GPX, which the app also imports | Low | Parked |
| F-023 | Parked 2026-12-08: the map is streamed for now. Offline maps: save a chosen area for use without a connection. Not from tile.openstreetmap.org (its policy forbids offline/bulk download). Proposal to look at later: Thunderforest with the user's own free key (Hobby Project plan, 150,000 tiles a month; its terms allow caching tiles in the browser and on the device for offline use); the key is pasted in Settings like the Claude key. Alternative: own map files built from open map data (Protomaps) | Medium | v2 |

## Done

| ID | Title | Done |
|---|---|---|
| F-027 | Navigation with geo-kit (v0.5.0): position and compass from a pinned copy of geo-kit 0.6.0 in `vendor/geo-kit` (true north, iPhone handling, calibration and weak-GPS notices, phone held flat); its screens cover only the navigation area; the compass accuracy is a cone around the arrow, dashed and marked "estimated" on Android | 2026-12-08 |
| F-010 | v2 ciphers and number tools (v0.5.0): Affine, Bacon, Rail fence, Playfair, Gronsfeld, Kamasutra, Kenny, substitution helper; angle units, digits of π/e/φ/γ, Fibonacci and Lucas, dates (day of year, weekday, ISO week, Julian date, days between) | 2026-12-08 |
| F-013 | Word tools (v0.5.0): pattern search (`?A??E`, `*`, repeat patterns like ABCCA) and anagrams, English and Swedish, on our own word lists (about 1,700 English and 1,200 Swedish words; not dictionaries) | 2026-12-08 |
| F-014 | v2 coordinate tools (v0.5.0): antipode, intersection of two lines (point + bearing or two points) and of two circles on the ellipsoid, GC code ↔ GC ID | 2026-12-08 |
| F-025 | Digits → number words (v0.5.0) in English and Swedish, up to ±999,999,999 | 2026-12-08 |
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
