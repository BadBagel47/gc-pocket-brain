# Design record

What Pocket Brain looks like, kept in the repo so it is not lost if the design canvas on claude.ai is removed. The design rules (colours, fonts, contour rings) are in [docs/PROJECT.md](../PROJECT.md) section 8.

## Sketches (2026-11-28 – 2026-12-07)

The first sketches of three styles from the design canvas on claude.ai ([open the canvas](https://claude.ai/artifact/SM9KWGEc5naJVdvRjXnFhe)). Row A, "Field notebook", is the chosen style. The files in [sketches/](sketches/) are a copy of the canvas's own files (same content as the canvas on 2026-12-08); they open in Claude's design canvas, and `canvas.json` holds their layout.

| File | Screen |
|---|---|
| `Main.dc.html` | A · Solve |
| `A-Formula.dc.html` | A · Formula (fill in) |
| `A-Paste.dc.html` | A · Formula (paste text) |
| `A-Caches.dc.html` | A · My caches |
| `A-Tools.dc.html` | A · Tools |
| `A-Field.dc.html` | A · Go to a point |
| `A-Desktop.dc.html` | A · Desktop |
| `A-AskClaude.dc.html` | A · Ask Claude (hint ladder) |
| `B-*.dc.html`, `C-*.dc.html` | The two styles that were not chosen |

## The app as built (interface lift F-035, parts 1 and 2, 2026-12-12)

Screenshots of every screen with made-up caches, on a phone (390 × 844) in English and Swedish, on a phone in dark mode, and on a desktop (1280 × 800). The interface review that led to F-035 (UI-01 – UI-25, with before and after sketches) is in [review/](review/index.html). Make them again after design changes with `python3 tests/design_screens.py`.

| Screen | | | | |
|---|---|---|---|---|
| Solve: the auto-solver with one answer shown | [phone](screens/phone-en/01-solve.png) | [phone, Swedish](screens/phone-sv/01-solve.png) | [phone, dark](screens/phone-en-dark/01-solve.png) | [desktop](screens/desktop-en/01-solve.png) |
| Tools: groups and cheat sheets | [phone](screens/phone-en/02-tools.png) | [phone, Swedish](screens/phone-sv/02-tools.png) | [phone, dark](screens/phone-en-dark/02-tools.png) | [desktop](screens/desktop-en/02-tools.png) |
| A tool page (Vigenère) | [phone](screens/phone-en/03-tool-vigenere.png) | [phone, Swedish](screens/phone-sv/03-tool-vigenere.png) | [phone, dark](screens/phone-en-dark/03-tool-vigenere.png) | [desktop](screens/desktop-en/03-tool-vigenere.png) |
| A cheat sheet (Morse) | [phone](screens/phone-en/04-cheat-sheet-morse.png) | [phone, Swedish](screens/phone-sv/04-cheat-sheet-morse.png) | [phone, dark](screens/phone-en-dark/04-cheat-sheet-morse.png) | [desktop](screens/desktop-en/04-cheat-sheet-morse.png) |
| My folders | [phone](screens/phone-en/05-caches.png) | [phone, Swedish](screens/phone-sv/05-caches.png) | [phone, dark](screens/phone-en-dark/05-caches.png) | [desktop](screens/desktop-en/05-caches.png) |
| A cache folder with the formula workspace | [phone](screens/phone-en/06-folder-formula.png) | [phone, Swedish](screens/phone-sv/06-folder-formula.png) | [phone, dark](screens/phone-en-dark/06-folder-formula.png) | [desktop](screens/desktop-en/06-folder-formula.png) |
| Imported caches | [phone](screens/phone-en/07-imported.png) | [phone, Swedish](screens/phone-sv/07-imported.png) | [phone, dark](screens/phone-en-dark/07-imported.png) | [desktop](screens/desktop-en/07-imported.png) |
| An imported cache: coordinate, hint, description, waypoints, then My log (desktop: two columns) | [phone](screens/phone-en/08-cache-page.png) | [phone, Swedish](screens/phone-sv/08-cache-page.png) | [phone, dark](screens/phone-en-dark/08-cache-page.png) | [desktop](screens/desktop-en/08-cache-page.png) |
| A multi with waypoints in route order | [phone](screens/phone-en/09-multi-waypoints.png) | [phone, Swedish](screens/phone-sv/09-multi-waypoints.png) | [phone, dark](screens/phone-en-dark/09-multi-waypoints.png) | [desktop](screens/desktop-en/09-multi-waypoints.png) |
| Events overview | [phone](screens/phone-en/10-events.png) | [phone, Swedish](screens/phone-sv/10-events.png) | [phone, dark](screens/phone-en-dark/10-events.png) | [desktop](screens/desktop-en/10-events.png) |
| Map with a cache's route (map tiles are blank in the screenshots) | [phone](screens/phone-en/11-map-route.png) | [phone, Swedish](screens/phone-sv/11-map-route.png) | [phone, dark](screens/phone-en-dark/11-map-route.png) | [desktop](screens/desktop-en/11-map-route.png) |
| Navigation: compass ring, arrow on the ring, distance in the middle | [phone](screens/phone-en/12-navigate.png) | [phone, Swedish](screens/phone-sv/12-navigate.png) | [phone, dark](screens/phone-en-dark/12-navigate.png) | [desktop](screens/desktop-en/12-navigate.png) |
| Ask Claude: hint ladder and the marked full reveal (made-up answer) | [phone](screens/phone-en/13-ask-claude.png) | [phone, Swedish](screens/phone-sv/13-ask-claude.png) | [phone, dark](screens/phone-en-dark/13-ask-claude.png) | [desktop](screens/desktop-en/13-ask-claude.png) |
| Settings | [phone](screens/phone-en/14-settings.png) | [phone, Swedish](screens/phone-sv/14-settings.png) | [phone, dark](screens/phone-en-dark/14-settings.png) | [desktop](screens/desktop-en/14-settings.png) |
| Imported caches before any import (an empty state) | [phone](screens/phone-en/15-empty-imported.png) | [phone, Swedish](screens/phone-sv/15-empty-imported.png) | [phone, dark](screens/phone-en-dark/15-empty-imported.png) | [desktop](screens/desktop-en/15-empty-imported.png) |
| Imported caches: the filters behind the Filter button | [phone](screens/phone-en/16-imported-filter.png) | [phone, Swedish](screens/phone-sv/16-imported-filter.png) | [phone, dark](screens/phone-en-dark/16-imported-filter.png) | [desktop](screens/desktop-en/16-imported-filter.png) |
