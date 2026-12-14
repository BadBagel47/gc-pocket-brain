// Incomplete coordinates: some digits are unknown (? or a letter, the same letter being the same
// digit everywhere). Lists every coordinate the unknown digits can make.

import { parseCoordinate, inverse } from './coords.js';

export const MAX_CANDIDATES = 1000;
export const MAX_ROWS = 200;

// N S E W V (west) and Ö (east) are hemisphere letters, not unknown digits.
const HEMISPHERE = /[NSEWVÖ]/;

/**
 * Candidates for a coordinate with unknown digits.
 * Returns { slots, total, generated, truncated, list: [{ lat, lon, distance? }] }; the list is
 * sorted by distance when a reference is given, and without points beyond maxDistance (metres).
 */
export function findIncomplete(text, { reference = null, maxDistance = null } = {}) {
  const src = String(text).toUpperCase();
  const slotOf = new Map(); // letter → slot number
  let slots = 0;
  // Pieces of the text: a string, or { slot } for an unknown digit.
  const pieces = [];
  for (const ch of src) {
    if (ch === '?') pieces.push({ slot: slots++ });
    else if (/[A-Z]/.test(ch) && !HEMISPHERE.test(ch)) {
      if (!slotOf.has(ch)) slotOf.set(ch, slots++);
      pieces.push({ slot: slotOf.get(ch) });
    } else pieces.push(ch);
  }
  const total = 10 ** slots;
  const generated = Math.min(total, MAX_CANDIDATES);
  let list = [];
  const seen = new Set();
  for (let n = 0; n < generated; n += 1) {
    // The last unknown digit changes fastest, as when counting.
    const digits = new Array(slots);
    for (let s = slots - 1, rest = n; s >= 0; s -= 1, rest = Math.floor(rest / 10)) digits[s] = rest % 10;
    const p = parseCoordinate(pieces.map((x) => (typeof x === 'string' ? x : digits[x.slot])).join(''));
    if (!p) continue; // minutes of 60 or more, latitude above 90 …
    const key = `${p.lat},${p.lon}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(reference ? { ...p, distance: inverse(reference, p).distance } : p);
  }
  if (reference) {
    if (maxDistance !== null) list = list.filter((c) => c.distance <= maxDistance);
    list.sort((a, b) => a.distance - b.distance);
  }
  return { slots, total, generated, truncated: total > generated, list };
}
