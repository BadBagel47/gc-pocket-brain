# HANDOFF

Rules version: v1.14
Inventory: 2026-11-28
Project language: English (product text and README)

## Current state
- Planning only. No app code yet.
- Project description, tool catalogue and version plan: [docs/PROJECT.md](docs/PROJECT.md).
- Design sketches (design canvas, outside the repo): https://claude.ai/artifact/SM9KWGEc5naJVdvRjXnFhe – row A is the chosen style and covers Solve, formula (both modes), My caches, Tools, Go to a point and a desktop layout.

## Next steps
- The user picks runs from "Proposed runs" in [BACKLOG.md](BACKLOG.md) and answers the open questions there.
- First run builds the app shell (F-001).

## Publishing
- Not set up yet. The repo is private and has no GitHub Pages site. See the publishing question in BACKLOG.md.

## Inventory (2026-11-28)
- Repo was empty: no commits, branches (other than the default `main`), pull requests or Issues.
- No existing documentation. No sensitive information found.
- Legal review: notes in docs/PROJECT.md section 9 and as questions in BACKLOG.md.

## Decisions
- 2026-11-28: Web app (PWA), mobile first but good on desktop; works offline; runs entirely in the browser.
- 2026-11-28: Decoding in English and Swedish from the start (Swedish alphabet option with Å, Ä, Ö); more languages later.
- 2026-11-28: Auto-solver that tries all methods and scores the results; formula workspace with a "fill in" mode and a "paste text" mode.
- 2026-11-28: No AI key; parsing and solving are rule-based and run on the device.
- 2026-11-28: Spoiler guard with "just a hint" is on by default and can be turned off in Settings.
- 2026-11-28: Design style "Field notebook" (row A of the sketches). Contour rings are perfect circles and always drawn behind content.
- 2026-11-28: geocachingtoolbox.com is used as a checklist of tools; all code and text are our own.
- 2026-11-28: The repo is public and is published with GitHub Pages (nothing secret in this project).
- 2026-11-28: Font files are hosted in the repo, not loaded from Google (privacy).

## Environment notes
- 2026-11-28 (cloud session): can push to the repo; GitHub GraphQL and some REST paths (e.g. Pages settings) are blocked through the session proxy, so repo settings may need manual steps.

## One-time actions
- Pending: publishing setup (see BACKLOG.md).

## Pending adaptation
None.
