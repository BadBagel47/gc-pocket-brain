# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: a usable first version on the phone as soon as possible.

- **A** – strong model, high level – App shell and publishing
  - F-001 – Build the installable, offline app with the five tabs, the Field notebook theme and the web basics
  - Question: How should the app be published? The repo is private, and GitHub Pages on a private repo needs a paid plan. Recommendation: make the repo public and publish with GitHub Pages (nothing secret in this project).
  - Question: Fonts from Google's servers send the visitor's IP address to Google. Recommendation: put the font files in the repo instead (all three are open-licence).
- **B** – strong model, high level – Auto-solver and v1 text and number tools – builds on A
  - F-002 – Auto-solver with character detection, scoring in English and Swedish, coordinate boost, spoiler guard and hints
  - F-007 – The v1 text, number, Morse and word-value tools
  - Question: Which word lists? They need licences that allow use. Recommendation: open-licence English and Swedish lists, credited on the About page.
- **C** – strong model, high level – Cache folders and formula workspace – builds on A
  - F-003 – Cache folders saved on the device, with status and one-file backup
  - F-004 – Formula workspace, fill-in mode with stages, missing-value candidates, sanity check and working
  - F-005 – Formula workspace, paste-text mode that reads formulas and values from free text
- **D** – strong model, high level – Coordinates, map and tools page – builds on A
  - F-006 – Coordinate parsing, conversion (incl. SWEREF 99 and RT90), projection, distance and midpoint, and a map view
  - F-008 – Tools page grouped by "I have…", with search, cheat sheets and recently used
  - Question: Which map? Recommendation: OpenStreetMap, loaded only when the map is opened (their servers see the IP address; their usage policy applies).

Parked: none.

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| F-001 | App shell: PWA, offline, five tabs (bottom bar on mobile, side menu on desktop), Field notebook theme, WEB.md basics, Settings (In progress 2026-11-28, cloud session) | High | v1 |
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

## Done

| ID | Title | Done |
|---|---|---|
| D-001 | Project description, tool catalogue, version plan and design direction (docs/PROJECT.md) | 2026-11-28 |
| D-002 | Design: Field notebook versions of Tools, paste-text and Go to a point, plus a desktop layout (design canvas, row A) | 2026-11-28 |
