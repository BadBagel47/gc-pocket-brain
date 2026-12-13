# Pocket Brain – project description

A catch-all web app for solving geocaching multis and mysteries. Built mainly for the owner, but open to any geocacher who finds it.

Status (2026-12-08): version 0.4.0 – auto-solver, v1 tools, cache folders with the formula workspace, coordinates and map, GPX import, Ask Claude, caching mode (map of imported caches, routes, navigation, field notes), events overview, and the whole app in English or Swedish. More tools come next. Work is tracked in [BACKLOG.md](../BACKLOG.md).

## 1. Goals and principles

- **Everything in one place**: coordinates, ciphers, number tricks, symbol alphabets, word tools and a workspace for multis.
- **Mobile first**, but it must work and look good on desktop too.
- **Web app (PWA)**: easy to update, installable on the phone, works **offline** in the forest.
- **Runs entirely in the browser.** No account, no server, nothing the user types is sent anywhere. All built-in parsing and solving is rule-based and needs no AI key. The only exception is the optional Claude solver (section 3), which the user turns on with their own key.
- **English and Swedish** decoding from the start (Swedish alphabet with Å, Ä, Ö = 29 letters as an option in every alphabet-based tool). Other languages can be added later.
- **Project language**: product text (UI) and README in English.
- **Spoiler guard**: answers are hidden until the user taps, with a "just a hint" option. On by default, can be turned off in Settings.
- **Own work**: [geocachingtoolbox.com](https://www.geocachingtoolbox.com/) is used only as a checklist of which tools exist. All code and text are written for this project.

## 2. Navigation

Mobile: bottom bar with five tabs, close to the thumb; the active tab has an orange bookmark at its top edge. Desktop: the same five as a side menu, with input on the left and results on the right. The five main tabs show the logo at the top; sub-pages (a tool, a cache, events, navigation) have one row with a back arrow and the title instead (F-035).

| Tab | What it holds |
|---|---|
| **Solve** | One big "paste anything" field and the auto-solver |
| **Tools** | All tools grouped by "I have…", with search, cheat sheets and recently used |
| **Map** | Coordinates on a map and field tools (projection, midpoint, crossing, distance) |
| **Caches** | The user's cache folders, each with notes, values, photos and the final |
| **Settings** | App language, spoiler guard, decode languages, theme, Ask Claude key, about (the tab was called More until F-035) |

## 3. Auto-solver (Solve tab)

The user pastes or types anything; the app tries to find the method.

1. **Recognise the characters** (cheap and reliable): only 0/1 → binary; dots and dashes → Morse; 0–9 + A–F → hex; numbers 1–26 → A1Z26; numbers 32–126 → ASCII; letters only → text ciphers, and so on.
2. **Try everything simple and score the result**: all Caesar shifts, ROT13/ROT47, Atbash, reverse, A1Z26, number bases, T9 and more run at once. Each result is scored on how much it looks like English or Swedish (word lists and letter frequencies). Best matches on top with a percentage.
3. **Geocaching boost**: results containing something that looks like a coordinate ("N 59", "NORTH", "FEMTIONIO", number words) get extra points and a "coordinate words found" tag.
4. **Keyless solvers (v3, F-016)**: Vigenère without a key and general substitution, solved automatically. They run only when no simple method fits well, on texts long enough (40 letters for Vigenère, 80 for substitution) and within a strict time budget, and rank below any likely simple decode. The tools of the same name do the full job with more options.
5. **Optional: "Ask Claude"** (F-021). For puzzles the built-in solver cannot crack, the user can send the clue to Claude with **their own Claude API key**. Off by default; the app works fully without it.
   - **Own key only**: the user pastes their own key in Settings. There is no shared or central key and no server of ours; the app calls the Claude API directly from the browser. Users are advised to create a separate key with a low spending limit.
   - **Key storage**: saved automatically on this device only, so it does not have to be pasted again. Easy to remove: a "Remove key" button in Settings and in the Ask Claude sheet. Never in backups, exports or logs.
   - **Clear consent per request**: a sheet shows exactly what will be sent and the estimated cost before anything leaves the device. Text can be typed, pasted, or taken from one imported geocaching.com cache that the user picks; the sheet then says the text comes from geocaching.com. Works only online.
   - **Help on the way, not mass solving**: the aim is to help the user along, and only all the way if they ask for it. One cache at a time; nothing is ever sent automatically or in bulk.
   - **Hint ladder by default**: one request returns several levels of help, shown one step at a time, e.g. 1) a gentle nudge, 2) what kind of method it is, 3) how to apply it or a partial result. The full solution stays hidden until the user asks for it.
   - **Unmistakable reveal**: the last step is a separate, clearly marked action ("Reveal the full solution"), styled differently from the hint steps and with a short line saying that this shows the final answer.
   - **Verified answers**: Claude is asked for the method and its parameters (e.g. "Vigenère, key GEOCACHE"), and the app re-runs that method locally to check it. Answers it cannot verify are marked "unverified".
   - **Model choice**: a sensible default (a mid-size model), with a cheaper and a stronger option in Settings.

Each result shows method, score and the answer behind the spoiler guard, with buttons for a hint, reveal and "use in formula". Input can also come from the camera (photo saved to a cache folder) and the microphone (Morse or tones).

## 4. Cache folders and the formula workspace (Caches tab)

- **One folder per cache**: GC code, name, type, status (in progress / solved / found), notes, values, photos, recordings and the final coordinate. Saved on the device, works offline, with a one-file backup (export/import).
- **Formula, "Fill in" mode**: write the formula once, e.g. `N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)`. Values A, B, C… get a short label and can be grouped per stage. The final coordinate updates as values are filled in.
  - A **missing value** shows all candidate points (e.g. "F missing → 10 possible points") – the same as an "incomplete coordinates" tool.
  - **Sanity check**: distance from the previous stage or the listed start, with a note when it looks unlikely.
  - **Warnings** when a calculation gives two digits where only one fits (e.g. A+C = 12).
  - **Show working**: each step of the calculation can be expanded.
- **Formula, "Paste text" mode**: paste or type notes in any form. Rule-based parsing finds:
  - the formula: text that looks like a coordinate with letters or brackets in it, in common notations (`N 59° 5A.BCD`, `N59 5A.BCD`, `N 59 5A.(B+C)…`, `[A+B]`);
  - values: `A = 4`, `A=4`, `A: 4`, `A is 4`, `A är 4`, `A → 4`;
  - recognised parts are highlighted and listed as chips so the user can check them. Nothing leaves the device.

## 5. Field tools (Map tab)

- Projection ("120 m at 245° from here"), midpoint, crossing of lines/circles, distance and bearing, antipode.
- **Live navigation** to a point: arrow and distance using the phone's GPS and compass, with GPS accuracy shown. A shared, proven GPS/compass module can be reused here if one exists.
- Map view of a cache's stages and final.

## 5b. Caching mode (with GPX import)

With imported Pocket Query files (F-018) the app also works as a simple offline caching app. It does not replace the official app for logging.

- **Map of caches** (F-022): imported caches on the map by type and status. A solved mystery or multi shows a pin at the user's own final coordinate, joined to the listed (fake) position by a dashed line.
- **Stages on the map**: a Pocket Query comes with a separate file of additional waypoints (stages, parking, reference points). They show as numbered pins in order, joined by a line. The order is guessed from each waypoint's code or name and can be changed by dragging. Waypoints whose coordinates the owner has hidden are listed without a pin; stages the user calculates in the formula workspace or adds by hand (typed coordinate or current position) join the same route.
- **Navigate** to a cache, a waypoint or a final: arrow and distance with GPS and compass (shares F-012).
- **Status** found / did not find / note, kept on the device; exported later as field notes for logging (F-019).
- **Limits**: data is only as fresh as the last Pocket Query (archived or moved caches may still show); no live search; logging only via field notes on geocaching.com; navigation needs the screen on (a web app cannot track position in the background).
- **Offline maps** (F-023, parked): the standard OpenStreetMap tile servers do not allow saving areas for offline use, so the map is streamed for now. Thunderforest with the user's own key is the proposal for later (see BACKLOG.md).
- **Events** (F-024): upcoming events from the imported files, past ones on request.

## 6. Tool catalogue

Grouped the way users think: by what they have in front of them. Each line is a checklist item with its planned version; ticked items are in the app. Items marked (GT) are on geocachingtoolbox.com; the rest are our own additions.

### 6.1 Text
- [x] v1 Caesar shift, all shifts at once, ROT13 (GT)
- [x] v1 ROT47
- [x] v1 Atbash (GT)
- [x] v1 Reverse text (GT)
- [x] v1 Vigenère with key (GT)
- [x] v1 Text analysis: letter frequency, counts (GT)
- [x] v2 Affine (GT)
- [x] v2 Bacon (GT)
- [x] v2 Rail fence (GT)
- [x] v2 Playfair (GT)
- [x] v2 Gronsfeld (GT)
- [x] v2 Kamasutra (GT)
- [x] v2 Kenny code (GT)
- [x] v2 Substitution helper (manual, with frequency hints) (GT)
- [x] v3 Vigenère decoder without key (GT)
- [x] v3 Automatic substitution solver
- [x] v3 ADFGX / ADFGVX (GT)
- [x] v3 Bifid (GT)
- [x] v3 Trifid (GT)
- [x] v3 Four-square (GT)
- [x] v3 One-time pad (GT)
- [x] v3 Burrows–Wheeler transform (GT)

### 6.2 Numbers
- [x] v1 Numbers ↔ letters (A=1), with Swedish alphabet option (GT)
- [x] v1 ASCII / Unicode (GT)
- [x] v1 Base conversion: binary, octal, hex, any base (GT)
- [x] v1 Roman numerals (GT)
- [x] v1 Digit sum and digital root (GT, as word value)
- [x] v1 Phone keypad / T9 and vanity code (GT)
- [x] v1 Prime numbers: check, nth prime, factors (GT)
- [x] v1 Number words → digits in English and Swedish ("forty-two", "fyrtiotvå" → 42)
- [x] v2 Digits → number words in English and Swedish (42 → "forty-two", "fyrtiotvå")
- [x] v2 Angle unit conversion (GT)
- [x] v2 Digits of π, e, φ, γ: digit at position n, search (GT)
- [x] v2 Fibonacci and Lucas numbers (GT)
- [x] v2 Dates: day of year, weekday, Julian date
- [x] v3 Sudoku solver (GT): tap or paste the grid; says when there is no solution or more than one (F-017)

### 6.3 Symbols and alphabets
Picked by tapping the symbol you see; v2 adds **search by appearance**.
- [x] v1 Morse, text in and out (GT)
- [x] v1 NATO phonetic alphabet
- [x] v2 Braille (GT)
- [x] v2 Semaphore flags (GT)
- [x] v2 Signal flags (GT)
- [x] v2 Pigpen
- [x] v2 Templar cipher, Moon type, dancing men, finger alphabet (ASL), Maya numerals – tap the symbols to decode, type text to see it in symbols; all drawn for this project (F-009)
- [x] v2 Search by appearance across all symbol alphabets, and a cheat sheet with every alphabet (F-009)
- [x] v2 Hexahue (GT) (F-030)
- [x] v2 Segment display (GT): tap segments or characters, text in segments (F-030)
- [x] v2 Resistor colour code (GT): 3–6 bands both ways (F-030)
- [x] v2 Colour conversion: hex, RGB, HSL, 148 CSS names, nearest name (GT); no Swedish names (F-030)
- [x] v2 Keyboard layouts, e.g. Dvorak shift (GT): QWERTY, Dvorak, Colemak, Swedish, and one-key shifts (F-030)
- [x] v2 Runes (Elder Futhark)
- [ ] v2–v3 Code table library (GT has 67), grown over time
- [ ] v3 Brainfuck and Ook! (GT)

### 6.4 Image and audio
- [x] v3 Image information / EXIF (GT)
- [x] v3 Colour layers, contrast and hidden text (steganography) (GT)
- [x] v3 QR code and barcode reader (GT)
- [x] v3 Spectrogram for audio files
- [x] v3 DTMF tones
- [x] v3 Morse from audio or microphone

### 6.5 Coordinates
- [x] v1 Coordinate notation parser: understands any common way of writing a coordinate (GT)
- [x] v1 Conversion: DD, DMM, DMS, UTM, SWEREF 99 TM, RT90 (GT)
- [x] v1 Projection (GT)
- [x] v1 Distance, bearing and midpoint (GT)
- [x] v1 Incomplete coordinates, as part of the formula workspace (GT)
- [x] v2 Antipodes (GT)
- [x] v2 Intersection of lines (GT)
- [x] v2 Intersection of circles (GT)
- [x] v2 GC code ↔ GC ID (GT)
- [x] v3 Dutch grid (RD) conversion (GT), in Convert coordinates (F-017)
- Not planned: what3words conversion (GT) – left out on purpose, it needs their paid service and key (Q10, 2026-12-11)

### 6.6 Words
- [x] v1 Word value (A=1 for whole words) (GT)
- [x] v2 Pattern search with wildcards, e.g. `S?L??`, English and Swedish
- [x] v2 Anagrams, English and Swedish

### 6.7 Cheat sheets
- [x] v1 Morse, NATO, Roman numerals, phone keypad
- [x] v2 Periodic table (cheat sheet and element numbers ↔ symbols tool, F-030), Braille, semaphore (symbol alphabets)

### 6.8 Other
- [x] v2 Chains: send a result straight into the next tool (e.g. Morse → numbers → letters)
- [x] v3 QR code generator (GT): own encoder, error correction L/M/Q/H, saved as SVG or PNG (F-017)
- [x] v3 Log sheet generator (GT): lines, table, stamp boxes or strips to roll up; A4, Letter or A5; printed or saved as SVG (F-017)
- [x] v2 Events overview from imported files: upcoming events, past events on request (GT has an event calendar)
- Not planned: track builder (GT) – not a solving tool.

## 7. Versions

| Version | Scope |
|---|---|
| **v1** | App shell (PWA, offline, navigation, theme), auto-solver layers 1–3, spoiler guard, cache folders with backup, formula workspace (both modes), coordinate basics, v1 tools above, tools page with search |
| **v2** | Symbol alphabets with search by appearance, more ciphers, chains, live field navigation, word tools, more coordinate tools |
| **v3** | Image and audio tools, hard ciphers and automatic solvers, extras |

## 8. Design: "Field notebook"

Chosen 2026-11-28 from three sketched directions. Sketches: [design canvas](https://claude.ai/artifact/SM9KWGEc5naJVdvRjXnFhe) (row A), with a copy and screenshots of every screen in [docs/design/](design/README.md).

- **Look**: paper background, ink-dark text, faint topographic contour rings (perfect circles, always behind content), forest green and orange accents, hard offset shadow on cards.
- **Colours**: paper `#F3EEE2`, card `#FBF8F0`, ink `#1E2A22`, muted text `#545C4E`, green `#2F5D3A`, orange accent `#C4621D` (orange text `#9A4A12`), lines `#B9B09A` / `#D9D1BE`.
- **Type**: Bitter (headings), Inter (body), IBM Plex Mono (codes, coordinates; 0/O and 1/l must be easy to tell apart). All three are open-licence fonts.
- **Usability outdoors**: touch targets at least 44 px, strong contrast in sunlight, a dark mode for night caching.
- **Web basics** from the shared agent rules (WEB.md): no blue tap highlight, focus ring only for keyboard users, own pressed state, own SVG arrow in dropdowns.
- **Buttons** (F-035, UI-12): **green** = the most important thing on the screen, at most one per screen; **orange with shadow** = make or bring in something new (New cache, Import); **outlined** = everything else; **dashed** = optional or hidden (Paste, Just a hint, Show the hint); **link text with ↗** = opens another website (geocaching.com).
- **Type and spacing** (F-035, UI-14): six text sizes as tokens in `css/app.css` – 28 main page titles (34 on desktop), 20 sub-page titles and big coordinates, 17 section headings and card titles, 16 body text and inputs, 14 help texts and small buttons, 12 labels in capitals, tab names and chips. Only the navigation distance and the map's own controls are outside the scale. Spacing uses the scale 4, 8, 12, 16, 24, 32 (`--sp-1` … `--sp-6`).
- **Dark mode** (F-035, UI-11, UI-21): large surfaces stay dark – main buttons and selected options are dark green with light text, the final card is dark with a green edge and green text – and the hard offset shadow is a muted grey-green (`#46524A`) so it still shows on the dark paper.
- **Empty states** (F-035, UI-15): a small drawing of contour rings and a pin, one sentence about what the page is for, and the way on (a button) inside the box – the same pattern wherever a list can be empty.
- **Status on cards** (F-035, UI-17): no label for "not started"; in progress (orange), solved (green) and did not find (neutral) as badges; found as a slightly tilted stamp.
- **Motion** (F-035, UI-25): small and short – a stamp on a finished final, answers and hints that sharpen up when shown, a short buzz when a cache is marked found. All of it is off with "reduce motion".

## 9. Data, privacy and law (to confirm)

- Cache folders and settings are stored only on the device (browser storage). This is needed for the app to work; whether a notice is needed should be checked against PTS guidance on cookies and similar storage.
- Location (GPS) is used only on the device and never sent anywhere.
- Third parties that may see the user's IP address: map tiles, web fonts if loaded from Google. (what3words is left out, Q10.)
- Word lists and code tables must have licences that allow use; credit them on the About page.
- Optional Claude solver (F-021): text the user chooses to send goes to Anthropic under the user's own API account and terms. Nothing is sent without the per-request confirmation. The key is stored only on the device; a key in browser storage could be read by malicious code on the page, so the app loads no third-party scripts and uses a strict Content Security Policy.
- Image and audio tools (F-015): chosen pictures and sounds are read only on the device. The camera (QR and barcodes) and the microphone (DTMF, Morse) are asked for only when the user taps, are used only while that page is open and in front (they stop when the page is left, the app is hidden or a code is found), and nothing is recorded, saved or sent. The browser shows its own permission prompt. QR codes are read with the vendored jsQR 1.4.0 (Apache License 2.0, licence file in `vendor/jsqr/`, credited on the About page) where the browser has no built-in BarcodeDetector.
- Imported listings are shown without loading anything from other sites: owner HTML is rebuilt from a list of harmless elements, scripts never run, and pictures become links the user can open. The app shows a trademark notice (Geocaching is a registered trademark of Groundspeak, Inc.; Pocket Brain is not connected to Geocaching HQ).
- Pocket Queries by e-mail and listing pictures (F-020, F-038): only for the owner, with a personal key kept on the device (never in backups). The owner's Cloudflare Worker (`worker/`) keeps the name, date and geocaching.com download link of e-mailed Pocket Query notices for 7 days in the owner's own Cloudflare account (no files: the download needs the owner's own login, so the app opens the link in the browser and the owner imports the file), and hands them to the app only with the key; it also fetches a listing's pictures when the owner taps "Search for hidden clues" or "Examine the picture" (nothing is fetched automatically, nothing is cached on the server). Pictures are then kept only on the phone. The Worker logs only whether a mail was kept, forwarded or dropped.
- Geocaching.com data (F-018): only from GPX files the user downloads with their own Premium account. Pocket Query data is licensed for the member's personal use, so imported files stay on the device and are never uploaded, shared or bundled with the app. No scraping or automated login (Terms of Use). Not legal advice; check the current Geocaching.com Terms of Use and Pocket Query licence.

## 10. Open questions

Tracked with recommendations in the run proposal in [BACKLOG.md](../BACKLOG.md).
