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
  - F-021 – Optional Claude solver with the user's own API key: key only on the device, confirmation of what is sent and the cost, answers checked by re-running the method locally
  - Question: May text from imported geocaching.com files (F-018) be sent to Claude? Their terms allow personal, non-commercial use, and solving a puzzle for yourself fits that; they also forbid redistributing or transmitting the data, so bulk or automatic sending is out. Recommendation: allowed one cache at a time – the user picks the cache, the confirmation sheet says the text comes from geocaching.com and shows it, and nothing is ever sent automatically or in bulk (not legal advice).
  - Question: How should the key be kept? Recommendation: "this visit only" as default, with "remember on this device" as a choice.

Parked: F-020 (Pocket Queries emailed in automatically).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| F-002 | Auto-solver: character detection, try all simple methods, English/Swedish scoring, coordinate boost, spoiler guard with hint (setting) | High | v1 |
| F-003 | Cache folders: device storage, status, notes, photos, backup export/import | High | v1 |
| F-004 | Formula workspace, fill-in mode: stages, missing-value candidates, sanity distance, two-digit warning, show working | High | v1 |
| F-005 | Formula workspace, paste-text mode: rule-based parsing of formulas and values, highlighted chips | High | v1 |
| F-006 | Coordinate basics: notation parser, conversion incl. SWEREF 99 TM and RT90, projection, distance/bearing/midpoint, map view | High | v1 |
| F-007 | v1 text and number tools (PROJECT.md 6.1, 6.2, 6.3 Morse/NATO, 6.6 word value, 6.7 v1 cheat sheets) | High | v1 |
| F-008 | Tools page: "I have…" groups, search, cheat sheets, recently used | High | v1 |
| F-009 | Symbol alphabets with search by appearance (PROJECT.md 6.3 v2) | Medium | v2 |
| F-010 | v2 ciphers and number tools (PROJECT.md 6.1, 6.2 v2) | Medium | v2 |
| F-011 | Chains: send a result into the next tool | Medium | v2 |
| F-012 | Live field navigation: GPS + compass arrow, distance, accuracy | Medium | v2 |
| F-013 | Word tools: pattern search and anagrams, English and Swedish | Medium | v2 |
| F-014 | v2 coordinate tools: antipodes, line and circle intersections, GC code ↔ GC ID | Medium | v2 |
| F-015 | Image and audio tools (PROJECT.md 6.4) | Low | v3 |
| F-016 | Hard ciphers and automatic Vigenère/substitution solvers (PROJECT.md 6.1 v3) | Low | v3 |
| F-017 | Extras: QR generator, log sheet, Dutch grid, Sudoku, what3words (needs their service) | Low | v3 |
| F-018 | GPX import: Pocket Query GPX/ZIP via file picker and Android share target; cache list (name, type, D/T, filter multi/mystery); cache page (description, one-tap hint decode, extra waypoints, recent logs); "send to solver"; status not started/solved/found; stored on device, works offline. Builds on F-003 | High | v1 |
| F-019 | Field notes export: build a drafts file from found caches for upload under Drafts on geocaching.com (logging without the API) | Medium | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| F-021 | Ask Claude (optional): own Claude API key in Settings (device only, this-visit or remember, remove button, never in backups); direct browser call; per-request sheet showing what is sent and estimated cost; Claude returns method + parameters, verified by local re-run, else marked unverified; spoiler guard; model choice; strict CSP, no third-party scripts. Builds on F-002 | Medium | v2 |

## Done

| ID | Title | Done |
|---|---|---|
| D-001 | Project description, tool catalogue, version plan and design direction (docs/PROJECT.md) | 2026-11-28 |
| F-001 | App shell: PWA, offline, five tabs, Field notebook theme (light/dark/auto), WEB.md basics, settings, tools overview, install support (v0.1.0) | 2026-11-28 |
| D-002 | Design: Field notebook versions of Tools, paste-text and Go to a point, plus a desktop layout (design canvas, row A) | 2026-11-28 |
