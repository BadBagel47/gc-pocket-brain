# BACKLOG

IDs: B- bug, F- feature, D- planning/design. Priority: High, Medium, Low.
The detailed tool checklist per version is in [docs/PROJECT.md](docs/PROJECT.md) section 6.

## Proposed runs

Prioritised for: the owner's feedback from the phone (2026-12-11).

- **A** – standard model, medium level – Settings and About text (In progress 2026-12-11, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - B-004 – The Model setting's text is squeezed into a narrow column next to the wide model list: put the list under the text
  - F-031 – Rewrite the About heading so the app does not sound like a cheating tool: it is mainly for decoding yourself and getting help when stuck
  - F-032 – Show Ask Claude only when a key is saved, say so in Settings, and shorten the Ask Claude text there
  - F-033 – A visible link to Pocket Queries on geocaching.com next to Import on the Imported caches page (today it is only inside "How do I get a file?")
  - Decided 2026-12-11 (Q11): the About heading becomes "Pocket Brain helps you crack multis and mysteries yourself: tools to decode and calculate, and a nudge in the right direction when you are stuck." (Swedish: "Pocket Brain hjälper dig att knäcka multis och mysteries själv: verktyg för att avkoda och räkna, och en knuff i rätt riktning när du har kört fast.")
  - Decided 2026-12-11 (Q12): Ask Claude is hidden everywhere (Solve tab and cache pages) until a key is saved.
- **B** – standard model, medium level – Move to pocketbrain.trythis.one – waits for INFRA (DNS)
  - F-034 – Own address pocketbrain.trythis.one: CNAME file and links in README/HANDOFF
  - Decided 2026-12-11 (Q13): no extra steps to move the data; losing what is saved on the phone in the move is fine.
- **C** – strong model, high level – Interface review to lift it to top tier (In progress 2026-12-11, session_019KYzrDb1sTnzVZgqFwhcsg, main)
  - D-004 – Go through every screen (phone and desktop, light and dark, English and Swedish) for consistency, hierarchy, spacing, wording, touch, accessibility and speed; write the findings with screenshots and sketches of the proposed changes, for the owner to pick from before anything is built
  - Decided 2026-12-11 (Q14): a private page with before/after sketches per screen, grouped by impact, where the owner ticks what to build.

Parked: F-020 (Pocket Queries emailed in automatically), F-023 (offline maps), D-003 (check how a geocaching.com list becomes a Pocket Query).

## Open

| ID | Title | Priority | Version |
|---|---|---|---|
| B-004 | In progress 2026-12-11 (session_019KYzrDb1sTnzVZgqFwhcsg). Settings: the Model setting's description is squeezed into a narrow column beside the wide model list (owner's screenshot 2026-12-11) | Medium | v2 |
| F-031 | In progress 2026-12-11 (session_019KYzrDb1sTnzVZgqFwhcsg). About: rewrite the heading so it does not sound like a cheating tool – the app is mainly for decoding yourself and getting help when stuck (owner 2026-12-11) | Medium | v2 |
| F-032 | In progress 2026-12-11 (session_019KYzrDb1sTnzVZgqFwhcsg). Ask Claude only shows when a key is saved; Settings says so; the Ask Claude text in Settings is shortened (owner 2026-12-11) | Medium | v2 |
| F-033 | In progress 2026-12-11 (session_019KYzrDb1sTnzVZgqFwhcsg). Imported caches: a visible link to Pocket Queries on geocaching.com where the import is explained (owner 2026-12-11; today only inside "How do I get a file?") | Medium | v2 |
| F-034 | Own address pocketbrain.trythis.one (owner 2026-12-11): INFRA asked for DNS (CNAME → badbagel47.github.io) and domain verification; then a CNAME file, Pages custom domain with HTTPS, updated links, and moving the phone's data (it is tied to the old address) | Medium | v2 |
| D-004 | In progress 2026-12-11 (session_019KYzrDb1sTnzVZgqFwhcsg). Interface review to lift the app to top tier (owner 2026-12-11): every screen, phone and desktop, light and dark, English and Swedish; findings and sketched proposals for the owner to choose from before building | High | v2 |
| F-020 | Parked: Pocket Queries emailed in automatically (e.g. Cloudflare Email Worker on an own address unpacks the GPX for the app). Large PQs are not emailed and still need manual download | Low | Parked |
| D-003 | Parked: check how to turn a geocaching.com list (e.g. the "solved" list) into a Pocket Query ("Bookmark Pocket Query"), so it can run on a schedule. Until then the list is downloaded as GPX, which the app also imports | Low | Parked |
| F-023 | Parked 2026-12-08: the map is streamed for now. Offline maps: save a chosen area for use without a connection. Not from tile.openstreetmap.org (its policy forbids offline/bulk download). Proposal to look at later: Thunderforest with the user's own free key (Hobby Project plan, 150,000 tiles a month; its terms allow caching tiles in the browser and on the device for offline use); the key is pasted in Settings like the Claude key. Alternative: own map files built from open map data (Protomaps) | Medium | v2 |

## Done

| ID | Title | Done |
|---|---|---|
| F-015 | Image and audio tools (v0.9.0): picture information (EXIF, GPS, XMP, appended data), colour layers and bit planes, QR and barcode reader (file and camera; jsQR 1.4.0, Apache-2.0, vendored), spectrogram, DTMF tones (file, microphone, keypad) and Morse from audio (file, microphone); camera and microphone only after a tap (Q9) | 2026-12-11 |
| F-017 | Extras (v0.9.0): QR code generator (own encoder, versions 1–40), log sheet generator (four layouts, print and SVG), Dutch grid (RD) in Convert coordinates, Sudoku solver; no what3words (Q10) | 2026-12-11 |
| F-029 | Travel there with Vilse (v0.8.0): turned on in Settings; a button on the cache page, upcoming event cards and the navigation page opens Vilse (vilse F-075) with the destination, name and, for events, the start time as arrival | 2026-12-11 |
| F-016 | Hard ciphers and automatic solvers (v0.8.0): Vigenère without a key, substitution solver (own page, runs in short slices), ADFGX/ADFGVX, Bifid, Trifid, Four-square, one-time pad, Burrows–Wheeler; the Solve tab tries the two solvers as lower-ranked suggestions (Q8) | 2026-12-11 |
| F-030 | The last v2 symbol and code tools (v0.8.0): Hexahue, seven-segment display with a segment picker, resistor colour code, colour conversion (148 CSS names), keyboard layouts and shifted keys, periodic table sheet and elements ↔ numbers | 2026-12-11 |
| B-003 | Small fixes (v0.8.0): a shown hint, a whole log and opened sections stay open when the cache page changes; a reminder to delete an old draft when a log is taken back; dancing men P and Q told apart; search fields get a clear button in the text colour | 2026-12-11 |
| F-019 | Field notes file (v0.7.0): "Log as" on the cache page (Found it / Attended / Webcam Photo Taken, Didn't find it, Write note; picked by Found and Did not find unless chosen by hand) and a Needs maintenance tick with its own text; "Field notes file" on Imported caches saves geocache_visits.txt (Garmin format, UTF-16 LE) with new and changed logs, lists the changed ones, and can include earlier ones on purpose | 2026-12-11 |
| F-009 | Symbol alphabets (v0.7.0): ten alphabets drawn by us (pigpen, Templar, braille, Moon, semaphore, ICS signal flags, Elder Futhark, dancing men, ASL finger alphabet, Maya numerals) with a tap keypad and text → symbols, "Find a symbol by its look" (about 90 traits across all alphabets) and a combined cheat sheet | 2026-12-11 |
| F-011 | Chains (v0.6.0): "Send to a tool" under a result sends the text, a row or a table row into the first text field of a chosen tool; the back button returns to the first tool with its input | 2026-12-08 |
| B-002 | Chrome no longer logs blocked scripts from cache descriptions (v0.6.0): event handler attributes are renamed inside tags before parsing (parsing in a template or an inert document did not help: Chrome reports at parse time). The smoke test exception is removed | 2026-12-08 |
| F-028 | geo-kit update proposals (v0.6.0): `.github/workflows/update-geo-kit.yml` from geo-kit's template; daily, a bug fix three days old goes on a branch `geo-kit/vX.Y.Z` with an issue, never main. A unit test checks that `sw.js` lists every geo-kit file | 2026-12-08 |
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
