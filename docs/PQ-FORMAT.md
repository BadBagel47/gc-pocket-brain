# Pocket Query file format (findings)

Notes for F-018 (GPX import), from inspecting a real Pocket Query zip on 2026-12-07 (1000 caches around Uppsala). The file itself is **not** in the repo: Pocket Query data is licensed for the member's personal use. Use synthetic test files with the same structure.

## The zip

- Two files: `<id>_<name>.gpx` (the caches, ~8.5 MB for 1000 caches) and `<id>_<name>-wpts.gpx` (additional waypoints).
- The user can also choose LOC output on geocaching.com; that zip holds one `.loc` file with only code, name, coordinate and link. We do not support LOC – show a clear message telling the user to pick GPX.

## Main file

- GPX **1.0** (`http://www.topografix.com/GPX/1/0`), `creator="Groundspeak Pocket Query"`, with the Groundspeak extension `http://www.groundspeak.com/cache/1/0/1`.
- Header: `name`, `desc`, `author`, `time`, `bounds`.
- One `wpt` per cache (`lat`, `lon` attributes) with: `time` (placed date), `name` (GC code), `desc` ("Name by Owner, Type (D/T)"), `url`, `urlname`, `sym`, `type`, and `groundspeak:cache`.
- **Found status**: `sym` is `Geocache Found` for caches the user has found, otherwise `Geocache`.
- `type` values seen: `Geocache|Traditional Cache`, `Geocache|Unknown (Mystery) Cache`, `Geocache|Multi-cache`, `Geocache|Wherigo Cache`, `Geocache|Event Cache`, `Geocache|Earthcache`, `Geocache|Virtual Cache`, `Geocache|Letterbox Hybrid`.
- `groundspeak:cache` attributes `id`, `archived`, `available` (False = temporarily disabled), and children: `name`, `placed_by`, `owner` (with `id`), `type`, `container`, `attributes` (each `attribute` has `id` and `inc` 1/0 = yes/no), `difficulty`, `terrain`, `country`, `state`, `short_description` and `long_description` (attribute `html="True"/"False"`), `encoded_hints`, `logs`.
- **Hints are plain text** despite the name `encoded_hints` – the app must hide them (spoiler guard), not decode them.
- **Logs**: the 5 most recent logs, plus the user's own logs appended at the end (found caches usually have 6). Each `log` has `id`, `date`, `type`, `finder` (with `id`) and `text` (`encoded="False"`). The user's own finder id is the one present in every `Geocache Found` cache.
- Log types seen: Found it, Didn't find it, Write note, Owner Maintenance, Needs Maintenance, Enable Listing, Temporarily Disable Listing, Attended, Will Attend, Publish Listing, Post Reviewer Note, Update Coordinates, Unarchive.
- Descriptions are HTML from cache owners: sanitise before showing (no scripts, no remote loading without consent; images are remote URLs and will not work offline).

## Waypoints file (`-wpts.gpx`)

- Same GPX 1.0 namespace; one `wpt` per waypoint with `time`, `name`, `desc` (waypoint title), `url`, `urlname`, `sym`, `type`, `cmt` (the owner's note or question for that waypoint, often empty).
- **Link to its cache**: `name` = 2-character prefix + the GC code without "GC" (e.g. prefix `S1` + `3KFXD` belongs to `GC3KFXD`).
- **Order**: prefixes are usually numbered (`01`, `02`…, `S1`, `S2`…, `P0`, `PK`, `T0`, `R0`); sort stages by prefix, and let the user reorder.
- `type` values seen: `Waypoint|Virtual Stage`, `Waypoint|Physical Stage`, `Waypoint|Parking Area`, `Waypoint|Reference Point`, `Waypoint|Trailhead`, `Waypoint|Final Location`.
- Waypoints whose coordinates the owner has hidden are not in the file at all (all listed ones had coordinates).
- In the sample, 165 of 1000 caches had waypoints, up to 14 per cache.

## List GPX ("Download GPX" from a list, checked 2026-12-07)

A file the user downloads straight from a geocaching.com list (not a Pocket Query) differs a little; the importer must accept both:

- **One single `.gpx` file, not a zip.** Caches and their waypoints are in the same file; waypoints are told apart by having no `groundspeak:cache` and by their 2-character prefix + code name (all waypoints' parent caches were in the file).
- Header: `name` "Cache Listing Generated from Geocaching.com", `creator` "Groundspeak, Inc. …"; no `bounds`. The `groundspeak` namespace is declared on the root.
- **Type names differ**: `Geocache|Unknown Cache` here vs `Geocache|Unknown (Mystery) Cache` in a PQ. Map types by the part after `|`, with both spellings.
- Same `groundspeak:cache` content, 5 logs per cache (no extra own logs in this sample, since none were found), corrected coordinates in `lat`/`lon` as in a PQ.
- Use: the user's "solved" list (search filter "Solved coordinates only" + "I haven't found", all results added to a list, list downloaded as GPX) marks those caches as solved in the app. The map search on geocaching.com cannot be saved as a Pocket Query, so this list route is the way.

## Corrected coordinates (confirmed 2026-12-07)

- When the user has set corrected coordinates on geocaching.com, the cache's `lat`/`lon` in the main file **are the corrected coordinates**. There is no marker and the listed (original) coordinates are not in the file, so the app cannot tell from the file alone that a position is corrected.
- Consequence: a solved mystery simply shows at its final. The "dashed line to the listed position" (F-022) only works for finals solved or entered in Pocket Brain, where we keep both positions. Let the user mark a cache as "coordinates are my corrected final" by hand.
- To know which caches are solved: import the user's "solved" list GPX (see above); every cache in it is marked solved (matched by GC code), also in other imported files.
- Personal waypoints added on geocaching.com were not seen in the waypoints file.
