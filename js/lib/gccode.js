// GC code ↔ GC ID (F-014). Geocaching codes up to GCFFFF are the ID in hex.
// Longer codes are base 31 (0-9 and the letters without I, L, O, S, U) with
// an offset of 411120, so GCG000 (the first base-31 code) is ID 65536.

export const GC_ALPHABET = '0123456789ABCDEFGHJKMNPQRTVWXYZ';
const OFFSET = 411120;
const HEX_LIMIT = 0xFFFF;
// The highest ID with at most eight characters after GC, the longest code gcCodeToId reads.
const MAX_ID = 31 ** 8 - 1 - OFFSET;

/** True if the characters after GC are only hex digits and at most four of them. */
function isHexCode(body) { return body.length <= 4 && /^[0-9A-F]+$/.test(body); }

/** "GC1A2B3" (the GC is optional) → ID, or null if it is not a valid code. */
export function gcCodeToId(code) {
  const body = String(code).trim().toUpperCase().replace(/^GC/, '');
  if (!body || body.length > 8) return null;
  if (isHexCode(body)) return parseInt(body, 16) || null; // GC0 is not a cache
  let value = 0;
  for (const ch of body) {
    const i = GC_ALPHABET.indexOf(ch);
    if (i === -1) return null;
    value = value * 31 + i;
  }
  const id = value - OFFSET;
  // Base-31 codes start at GCG000 (ID 65536); anything lower is not a real code.
  return id > HEX_LIMIT ? id : null;
}

/** ID → "GC…" code, or null if it is not a positive whole number. */
export function gcIdToCode(id) {
  const n = typeof id === 'string' ? Number(id.trim()) : id;
  if (!Number.isInteger(n) || n < 1 || n > MAX_ID) return null;
  if (n <= HEX_LIMIT) return `GC${n.toString(16).toUpperCase()}`;
  let value = n + OFFSET;
  let out = '';
  while (value > 0) { out = GC_ALPHABET[value % 31] + out; value = Math.floor(value / 31); }
  return `GC${out}`;
}
