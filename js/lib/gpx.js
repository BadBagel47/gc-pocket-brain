// Reads geocaching.com GPX files: Pocket Query zips (caches + a separate
// waypoints file) and single GPX files downloaded from a list. Format notes:
// docs/PQ-FORMAT.md. Everything stays on the device.

import { parseXml, child, children, childText } from './xml.js';
import { isZip, unzip } from './unzip.js';
import { t } from '../i18n.js';

const MAX_TEXT = 200000;

/** Cache type names as shown in the app, from geocaching.com's type names. */
const TYPE_NAMES = [
  [/^traditional/i, 'Traditional'],
  [/^multi/i, 'Multi'],
  [/^(unknown|mystery)/i, 'Mystery'],
  [/^letterbox/i, 'Letterbox'],
  [/^wherigo/i, 'Wherigo'],
  [/^earth ?cache/i, 'Earthcache'],
  [/^virtual/i, 'Virtual'],
  [/^webcam/i, 'Webcam'],
  [/^mega/i, 'Mega-Event'],
  [/^giga/i, 'Giga-Event'],
  [/^cache in trash out|^cito/i, 'CITO'],
  [/event/i, 'Event'],
  [/^(lab|adventure)/i, 'Lab'],
];

/** "Geocache|Unknown (Mystery) Cache" or "Unknown Cache" → "Mystery". */
export function cacheTypeName(raw) {
  const part = String(raw || '').split('|').pop().trim();
  for (const [re, name] of TYPE_NAMES) if (re.test(part)) return name;
  return part ? 'Other' : 'Other';
}

/** True for every kind of event (event, mega, giga, CITO). */
export function isEventType(type) {
  return ['Event', 'Mega-Event', 'Giga-Event', 'CITO'].includes(type);
}

const clip = (s, max = 500) => String(s ?? '').slice(0, max);
const bool = (v, fallback) => (v == null ? fallback : String(v).toLowerCase() === 'true');

function coordOf(el) {
  const lat = Number(el.attrs.lat);
  const lon = Number(el.attrs.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null; // hidden coordinates
  return { lat, lon };
}

function readCache(wpt, gs) {
  const code = childText(wpt, 'name').toUpperCase();
  const at = coordOf(wpt);
  const typeRaw = childText(gs, 'type') || childText(wpt, 'type');
  const desc = (name) => {
    const el = child(gs, name);
    return { text: clip(el?.text ?? '', MAX_TEXT), html: bool(el?.attrs.html, false) };
  };
  const shortD = desc('short_description');
  const longD = desc('long_description');
  const logs = children(child(gs, 'logs'), 'log').map((log) => {
    const finder = child(log, 'finder');
    return {
      id: clip(log.attrs.id, 30),
      date: clip(childText(log, 'date'), 30),
      type: clip(childText(log, 'type'), 60),
      finder: clip(finder?.text.trim(), 100),
      finderId: clip(finder?.attrs.id, 30),
      text: clip(child(log, 'text')?.text ?? '', 20000),
    };
  });
  const attributes = children(child(gs, 'attributes'), 'attribute').map((a) => ({
    id: clip(a.attrs.id, 10), name: clip(a.text.trim(), 100), yes: a.attrs.inc !== '0',
  }));
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null;
  };
  return {
    summary: {
      code,
      name: clip(childText(gs, 'name') || childText(wpt, 'urlname') || code, 200),
      type: cacheTypeName(typeRaw),
      typeRaw: clip(typeRaw, 80),
      lat: at?.lat ?? null,
      lon: at?.lon ?? null,
      difficulty: num(childText(gs, 'difficulty')),
      terrain: num(childText(gs, 'terrain')),
      container: clip(childText(gs, 'container'), 40),
      owner: clip(childText(gs, 'placed_by') || childText(gs, 'owner'), 100),
      placed: clip(childText(wpt, 'time'), 30),
      published: publishedDate(logs),
      country: clip(childText(gs, 'country'), 80),
      state: clip(childText(gs, 'state'), 80),
      available: bool(gs.attrs.available, true),
      archived: bool(gs.attrs.archived, false),
      foundInFile: /found/i.test(childText(wpt, 'sym')),
      waypoints: [],
    },
    detail: {
      code,
      shortDesc: shortD.text,
      shortHtml: shortD.html,
      longDesc: longD.text,
      longHtml: longD.html,
      hint: clip(childText(gs, 'encoded_hints'), 5000),
      attributes,
      logs,
    },
  };
}

/** The date of the "Publish Listing" log, when it is among the logs in the file (F-040). */
export function publishedDate(logs) {
  const log = (logs || []).find((l) => /^publish listing$/i.test(String(l.type || '').trim()));
  return /^\d{4}-\d{2}-\d{2}/.test(log?.date || '') ? log.date.slice(0, 10) : '';
}

/**
 * Newest first (F-040): by the publish date when the file has it, otherwise the placed date.
 * Caches without either come last; equal dates by name.
 */
export function compareNewest(a, b) {
  const day = (c) => {
    const d = c.published || c.placed || '';
    return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : '';
  };
  const x = day(a); const y = day(b);
  if (x !== y) return !x ? 1 : !y ? -1 : y.localeCompare(x);
  return String(a.name || '').localeCompare(String(b.name || ''), 'sv');
}

function readWaypoint(wpt) {
  const name = childText(wpt, 'name').toUpperCase();
  const at = coordOf(wpt);
  return {
    id: clip(name, 30),
    prefix: name.slice(0, 2),
    parent: `GC${name.slice(2)}`,
    name: clip(childText(wpt, 'desc') || childText(wpt, 'urlname') || name, 200),
    type: clip(childText(wpt, 'type').split('|').pop().trim(), 60),
    lat: at?.lat ?? null,
    lon: at?.lon ?? null,
    note: clip(childText(wpt, 'cmt'), 5000),
  };
}

/**
 * Parse the text of one GPX file.
 * Returns { title, kind, caches: [{ summary, detail }], waypoints: [...], other }.
 * kind: 'pq' (Pocket Query caches), 'list' (downloaded list), 'waypoints' (PQ waypoints file) or 'gpx'.
 */
export function parseGpx(text) {
  if (/^\s*(<\?xml[^>]*>\s*)?<loc[\s>]/i.test(text)) {
    throw new Error('This is a LOC file. On geocaching.com, choose GPX as the output format and download it again.');
  }
  const root = parseXml(text);
  if (root.name !== 'gpx') throw new Error('This file is not a GPX file.');
  const creator = root.attrs.creator || '';
  const title = childText(root, 'name');
  const caches = [];
  const waypoints = [];
  let other = 0;
  for (const wpt of children(root, 'wpt')) {
    const gs = child(wpt, 'cache');
    const name = childText(wpt, 'name').toUpperCase();
    if (gs && /^(GC|TC|LC)[0-9A-Z]+$/.test(name)) caches.push(readCache(wpt, gs));
    else if (!gs && /^[0-9A-Z]{2}[0-9A-Z]{2,}$/.test(name)) waypoints.push(readWaypoint(wpt));
    else other += 1;
  }
  let kind = 'gpx';
  if (/pocket query/i.test(creator) && caches.length) kind = 'pq';
  else if (caches.length) kind = 'list';
  else if (waypoints.length && /waypoint/i.test(title + childText(root, 'desc'))) kind = 'waypoints';
  return { title, kind, caches, waypoints, other };
}

/**
 * Read the files the user picked: zips are opened, GPX files parsed, and
 * waypoints attached to their caches across all files.
 * files: [{ name, bytes: Uint8Array }].
 * Returns { caches: [{ summary, detail }], titles, kinds, skipped, unmatched }.
 */
export async function readImport(files) {
  const decoder = new TextDecoder('utf-8');
  const gpxTexts = [];
  for (const f of files) {
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.loc')) throw new Error('This is a LOC file. On geocaching.com, choose GPX as the output format and download it again.');
    if (isZip(f.bytes)) {
      const inner = await unzip(f.bytes);
      if (inner.some((x) => x.name.toLowerCase().endsWith('.loc'))) {
        throw new Error('This zip holds a LOC file. On geocaching.com, choose GPX as the output format and download it again.');
      }
      // Zips re-packed on a Mac carry "__MACOSX/._name.gpx" copies that are not GPX.
      const gpx = inner.filter((x) => {
        const base = x.name.split('/').pop();
        return base.toLowerCase().endsWith('.gpx') && !base.startsWith('._') && !x.name.startsWith('__MACOSX/');
      });
      if (!gpx.length) throw new Error('There is no GPX file in this zip.');
      for (const x of gpx) gpxTexts.push({ name: x.name, text: decoder.decode(x.bytes) });
    } else {
      gpxTexts.push({ name: f.name, text: decoder.decode(f.bytes) });
    }
  }
  if (!gpxTexts.length) throw new Error('No file to import.');

  const byCode = new Map();
  const waypoints = [];
  const titles = [];
  const kinds = new Set();
  let skipped = 0;
  for (const g of gpxTexts) {
    let parsed;
    try {
      parsed = parseGpx(g.text);
    } catch (e) {
      throw new Error(`${g.name}: ${t(e.message)}`);
    }
    kinds.add(parsed.kind);
    if (parsed.title) titles.push(parsed.title);
    for (const c of parsed.caches) byCode.set(c.summary.code, c);
    waypoints.push(...parsed.waypoints);
    skipped += parsed.other;
  }

  const orphans = [];
  for (const w of waypoints) {
    const owner = byCode.get(w.parent);
    if (!owner) { orphans.push(w); continue; }
    if (!owner.summary.waypoints.some((x) => x.id === w.id)) owner.summary.waypoints.push(w);
  }
  for (const c of byCode.values()) c.summary.waypoints.sort(compareWaypoints);
  // orphans: waypoints whose cache is not in these files (it may already be imported).
  return { caches: [...byCode.values()], titles, kinds: [...kinds], skipped, unmatched: orphans.length, orphans };
}

/** Order waypoints by their prefix: numbers first (01, 02, S1, S2 …), then the rest. */
export function compareWaypoints(a, b) {
  return a.prefix.localeCompare(b.prefix, 'en', { numeric: true }) || a.name.localeCompare(b.name);
}

/**
 * The user's own geocaching.com finder id(s): ids that logged every cache
 * marked as found in the file. Needs at least three found caches to be sure.
 */
export function findOwnFinderIds(caches) {
  const found = caches.filter((c) => c.summary.foundInFile);
  if (found.length < 3) return [];
  let ids = null;
  for (const c of found) {
    const here = new Set(c.detail.logs.map((l) => l.finderId).filter(Boolean));
    ids = ids ? new Set([...ids].filter((id) => here.has(id))) : here;
    if (!ids.size) return [];
  }
  return ids.size <= 2 ? [...ids] : [];
}
