// The route of an imported cache (F-022): its waypoints in the user's order
// (or guessed from the prefixes), waypoints the user added, and the final.

import { compareWaypoints } from './gpx.js';
import { parseCoordinate } from './coords.js';

/** Waypoints that are not stages (no number on the map, not on the route line). */
export function isStage(w) {
  return w.source === 'extra' || !/parking|trailhead|reference/i.test(w.type || '');
}

/**
 * All waypoints of a cache in order: the user's saved order first, then the
 * rest (file waypoints by prefix, then the user's own ones).
 * Each item: { id, prefix, name, type, lat, lon, note, source: 'file' | 'extra' }.
 */
export function orderedWaypoints(cache) {
  const user = cache.user || {};
  const file = [...(cache.waypoints || [])].sort(compareWaypoints).map((w) => ({ ...w, source: 'file' }));
  const extra = (user.extra || []).map((x) => ({ id: x.id, prefix: '', name: x.name, type: '', lat: x.lat, lon: x.lon, note: '', source: 'extra' }));
  const all = [...file, ...extra];
  const byId = new Map(all.map((w) => [w.id, w]));
  const out = [];
  for (const id of user.order || []) {
    if (byId.has(id)) { out.push(byId.get(id)); byId.delete(id); }
  }
  for (const w of all) if (byId.has(w.id)) out.push(w);
  return out;
}

/** Move one waypoint up (-1) or down (+1); returns the new list of ids. */
export function moveWaypoint(cache, id, step) {
  const ids = orderedWaypoints(cache).map((w) => w.id);
  const i = ids.indexOf(id);
  const j = i + step;
  if (i === -1 || j < 0 || j >= ids.length) return ids;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}

/**
 * Points to draw for a cache:
 * - listed: where the cache is listed (null if unknown, e.g. corrected without a typed listed coordinate)
 * - final: the user's final (folder final, or the corrected position), or null
 * - stages: numbered waypoints with coordinates, in order
 * - others: waypoints with coordinates that are not stages (parking …)
 * - hidden: waypoints without coordinates
 */
export function routeOf(cache, { folderFinal = '' } = {}) {
  const user = cache.user || {};
  const position = cache.lat != null ? { lat: cache.lat, lon: cache.lon } : null;
  const fromFolder = folderFinal ? parseCoordinate(folderFinal) : null;
  let listed = position;
  let final = fromFolder;
  if (user.corrected) {
    final = fromFolder || position;
    listed = user.listed ? parseCoordinate(user.listed) : null;
  }
  const wpts = orderedWaypoints(cache);
  const withCoord = wpts.filter((w) => w.lat != null && w.lon != null);
  let n = 0;
  const stages = withCoord.filter(isStage).map((w) => ({ ...w, number: (n += 1) }));
  return {
    listed,
    final,
    stages,
    others: withCoord.filter((w) => !isStage(w)),
    hidden: wpts.filter((w) => w.lat == null || w.lon == null),
  };
}
