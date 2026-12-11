// Symbol alphabets (F-009): look-up, text ↔ symbols and search by appearance. No DOM.
// The shapes themselves are in symboldata.js.

import { buildAlphabets, FLAG_COLOURS } from './symboldata.js';

export { FLAG_COLOURS };

// ---------- Appearance tags ----------

export const TAG_GROUPS = [
  { id: 'kind', label: 'What it shows' },
  { id: 'made', label: 'Made of' },
  { id: 'shape', label: 'Shapes' },
  { id: 'direction', label: 'Direction and slant', more: true },
  { id: 'count', label: 'How many' },
  { id: 'look', label: 'Other traits' },
  { id: 'dotpos', label: 'Dot patterns', more: true },
  { id: 'figure', label: 'Figures', more: true },
  { id: 'hand', label: 'Hands', more: true },
  { id: 'flag', label: 'Flags and colours', more: true },
];

export const TAGS = [
  ['figure', 'kind', 'Person or figure'], ['hand', 'kind', 'Hand'], ['flag', 'kind', 'Flag'],
  ['dots', 'made', 'Dots'], ['lines', 'made', 'Straight lines'], ['curves', 'made', 'Curves'], ['bars', 'made', 'Thick bars'], ['colour', 'made', 'Colours'], ['onlydots', 'made', 'Only dots'],
  ['closed', 'shape', 'Closed shape'], ['circle', 'shape', 'Circle or ring'], ['triangle', 'shape', 'Triangle'], ['square', 'shape', 'Square'],
  ['rightangle', 'shape', 'Right angle'], ['angle', 'shape', 'Pointed angle, like V or <'], ['cross', 'shape', 'Crossing lines'],
  ['diamond', 'shape', 'Diamond'], ['shell', 'shape', 'Shell or eye'],
  ['pointup', 'direction', 'Points up'], ['pointdown', 'direction', 'Points down'], ['pointleft', 'direction', 'Points left'], ['pointright', 'direction', 'Points right'],
  ['opentop', 'direction', 'Open at the top'], ['openbottom', 'direction', 'Open at the bottom'], ['openleft', 'direction', 'Open to the left'], ['openright', 'direction', 'Open to the right'],
  ['slash', 'direction', 'Slanting line like /'], ['backslash', 'direction', 'Slanting line like \\'], ['stem', 'direction', 'Long upright line'], ['twostems', 'direction', 'Two upright lines'],
  ['lines1', 'count', '1 line'], ['lines2', 'count', '2 lines'], ['lines3', 'count', '3 lines'], ['lines4', 'count', '4 or more lines'],
  ['dots1', 'count', '1 dot'], ['dots2', 'count', '2 dots'], ['dots3', 'count', '3 dots'], ['dots4', 'count', '4 dots'], ['dots5', 'count', '5 dots'],
  ['bars1', 'count', '1 bar'], ['bars2', 'count', '2 bars'], ['bars3', 'count', '3 bars'],
  ['symmetric', 'look', 'Mirror symmetric'],
  ['onecolumn', 'dotpos', 'Dots in one column'], ['toprowfull', 'dotpos', 'Top row full'], ['bottom0', 'dotpos', 'Bottom row empty'],
  ['bottom1', 'dotpos', '1 dot in the bottom row'], ['bottom2', 'dotpos', '2 dots in the bottom row'],
  ['armsup', 'figure', 'Both arms up'], ['onearmup', 'figure', 'One arm up'], ['noarms', 'figure', 'No arms'], ['armbent', 'figure', 'Bent arm'],
  ['armup', 'figure', 'Arm straight up'], ['armdiagup', 'figure', 'Arm slanting up'], ['armlevel', 'figure', 'Arm straight out'],
  ['armdiagdown', 'figure', 'Arm slanting down'], ['armdown', 'figure', 'Arm straight down'], ['oneside', 'figure', 'Both arms on one side'],
  ['kneesbent', 'figure', 'Bent knee'], ['bothknees', 'figure', 'Both knees bent'], ['legside', 'figure', 'Leg out to the side'], ['headdown', 'figure', 'Upside down'],
  ['fist', 'hand', 'Fist'], ['fingers1', 'hand', '1 finger up'], ['fingers2', 'hand', '2 fingers up'], ['fingers3', 'hand', '3 fingers up'],
  ['fingers4', 'hand', '4 fingers up'], ['indexup', 'hand', 'Index finger up'], ['pinkyup', 'hand', 'Little finger up'],
  ['thumbout', 'hand', 'Thumb out'], ['thumbside', 'hand', 'Thumb along the side'], ['thumbfront', 'hand', 'Thumb across the front'],
  ['thumbunder', 'hand', 'Thumb tip between fingers'], ['tipsdown', 'hand', 'Fingertips bent down'], ['spread', 'hand', 'Fingers spread'], ['crossed', 'hand', 'Crossed fingers'],
  ['hook', 'hand', 'Hooked finger'], ['round', 'hand', 'Round hand shape'], ['sideways', 'hand', 'Pointing sideways'], ['handdown', 'hand', 'Pointing down'],
  ['motion', 'hand', 'Moves (drawn with an arrow)'],
  ['stripes', 'flag', 'Stripes'], ['halves', 'flag', 'Two halves'], ['quarters', 'flag', 'Quarters'], ['checks', 'flag', 'Checks'],
  ['diagonal', 'flag', 'Diagonal'], ['diagonalcross', 'flag', 'Diagonal cross'], ['swallowtail', 'flag', 'Swallowtail'], ['onecolour', 'flag', 'One colour'],
  ['red', 'flag', 'Red'], ['blue', 'flag', 'Blue'], ['yellow', 'flag', 'Yellow'], ['black', 'flag', 'Black'], ['white', 'flag', 'White'],
].map(([id, group, label]) => ({ id, group, label }));

const TAG_IDS = new Set(TAGS.map((t) => t.id));

// ---------- Tags worked out from the drawing ----------

/** Straight segments, closed sub-paths and curves of an absolute SVG path (M L H V Z, curves Q C A). */
function parsePath(d) {
  const segs = [];
  const subpaths = [];
  let curves = false;
  let cur = null;
  let start = null;
  let sub = null;
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) || [];
  let i = 0;
  let cmd = '';
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'M') { cur = [num(), num()]; start = cur; sub = { segs: [], closed: false }; subpaths.push(sub); cmd = 'L'; continue; }
    let next;
    if (cmd === 'L') next = [num(), num()];
    else if (cmd === 'H') next = [num(), cur[1]];
    else if (cmd === 'V') next = [cur[0], num()];
    else if (cmd === 'Z' || cmd === 'z') { next = start; if (sub) sub.closed = true; }
    else if (cmd === 'Q') { num(); num(); cur = [num(), num()]; curves = true; continue; }
    else if (cmd === 'C') { num(); num(); num(); num(); cur = [num(), num()]; curves = true; continue; }
    else if (cmd === 'A') { num(); num(); num(); num(); num(); cur = [num(), num()]; curves = true; continue; }
    else throw new Error(`Unsupported path command ${cmd} in ${d}`);
    if (next[0] !== cur[0] || next[1] !== cur[1]) {
      const seg = [cur, next];
      segs.push(seg);
      sub.segs.push(seg);
    }
    cur = next;
    if (cmd === 'Z' || cmd === 'z') cmd = '';
  }
  return { segs, subpaths, curves };
}

const angleAt = (p, v, n) => {
  const a = [p[0] - v[0], p[1] - v[1]];
  const b = [n[0] - v[0], n[1] - v[1]];
  return Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b))))) * 180 / Math.PI;
};

function properCross([a, b], [c, d]) {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (Math.abs(den) < 1e-9) return false;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  const m = 0.08;
  return t > m && t < 1 - m && u > m && u < 1 - m;
}

function mirrorSymmetric(segs, points, width) {
  const key = ([x, y]) => [Math.round(x * 2) / 2, Math.round(y * 2) / 2];
  const segKey = ([p, q]) => [key(p), key(q)].map((k) => k.join(',')).sort().join('|');
  const flip = ([x, y]) => [width - x, y];
  const orig = new Set(segs.map(segKey));
  const pts = new Set(points.map((p) => key(p).join(',')));
  return segs.every(([p, q]) => orig.has(segKey([flip(p), flip(q)])))
    && points.every((p) => pts.has(key(flip(p)).join(',')));
}

/**
 * Which way an angle or a closed shape points, or which side a corner or box is open to.
 * Uses the corners of one sub-path and its bounding box.
 */
function directionTags(sub) {
  const pts = sub.segs.map((sg) => sg[0]);
  if (!sub.closed && sub.segs.length) pts.push(sub.segs[sub.segs.length - 1][1]);
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const near = (a, b) => Math.abs(a - b) < 0.6;
  const level = ([a, b]) => a[0] === b[0] || a[1] === b[1];
  const out = [];
  const sides = { top: (p) => near(p[1], y0), bottom: (p) => near(p[1], y1), left: (p) => near(p[0], x0), right: (p) => near(p[0], x1) };
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  if (sub.closed) {
    // A side touched by one corner, with two corners on the opposite side: the shape points that way.
    for (const [side, on] of Object.entries(sides)) {
      const n = pts.filter(on).length;
      const m = pts.filter(sides[opposite[side]]).length;
      if (n === 1 && m >= 2) out.push(`point${side === 'top' ? 'up' : side === 'bottom' ? 'down' : side}`);
    }
    return out;
  }
  if (sub.segs.length === 2) {
    const v = sub.segs[0][1];
    if (sub.segs.every(level)) {
      // A square corner is open away from its corner point.
      for (const [side, on] of Object.entries(sides)) if (on(v)) out.push(`open${opposite[side]}`);
    } else {
      const mid = (a, b, c) => c > a + (b - a) / 4 && c < b - (b - a) / 4;
      if (near(v[1], y1) && mid(x0, x1, v[0])) out.push('pointdown');
      if (near(v[1], y0) && mid(x0, x1, v[0])) out.push('pointup');
      if (near(v[0], x0) && mid(y0, y1, v[1])) out.push('pointleft');
      if (near(v[0], x1) && mid(y0, y1, v[1])) out.push('pointright');
    }
  } else if (sub.segs.length === 3 && sub.segs.every(level)) {
    // A box with three sides is open on the fourth.
    for (const side of Object.keys(sides)) {
      const along = sub.segs.some(([a, b]) => sides[side](a) && sides[side](b));
      if (!along) out.push(`open${side}`);
    }
  }
  return out;
}

/** Tags for a symbol drawn with lines and dots (pigpen, Templar, Moon, runes). */
function geometryTags(shape, box) {
  const [width] = box;
  const tags = new Set();
  const segs = [];
  const dots = [];
  const rings = [];
  let curves = false;
  for (const step of shape) {
    if (step[0] === 's') {
      const p = parsePath(step[1]);
      segs.push(...p.segs);
      if (p.curves) curves = true;
      for (const sub of p.subpaths) {
        if (sub.closed) {
          tags.add('closed');
          if (sub.segs.length === 3) tags.add('triangle');
          if (sub.segs.length === 4 && sub.segs.every(([a, b]) => a[0] === b[0] || a[1] === b[1])) tags.add('square');
        }
        for (const tg of directionTags(sub)) tags.add(tg);
        const n = sub.segs.length;
        for (let k = 1; k < n + (sub.closed ? 1 : 0); k += 1) {
          const [p0, v] = sub.segs[k - 1];
          const nx = sub.segs[k % n][1];
          const ang = angleAt(p0, v, nx);
          const level = (a, b) => a[0] === b[0] || a[1] === b[1];
          // A square corner along the grid is a right angle; a V or < (also a diagonal 90°) is a pointed angle.
          if (Math.abs(ang - 90) < 4 && level(p0, v) && level(v, nx)) tags.add('rightangle');
          else if (ang < 100 && !sub.closed) tags.add('angle');
        }
      }
    } else if (step[0] === 'o') {
      rings.push(step);
      curves = true;
      tags.add('circle'); tags.add('closed');
    } else if (step[0] === 'd') {
      dots.push([step[1], step[2]]);
    }
  }
  for (const [[x1, y1], [x2, y2]] of segs) {
    if (x1 !== x2 && y1 !== y2) tags.add((x2 - x1) * (y2 - y1) < 0 ? 'slash' : 'backslash');
  }
  const [, height] = box;
  const stems = segs.filter(([[x1, y1], [x2, y2]]) => x1 === x2 && Math.abs(y2 - y1) >= height * 0.7);
  if (stems.length === 1) tags.add('stem');
  if (stems.length >= 2) tags.add('twostems');
  if (segs.length) {
    tags.add('lines');
    tags.add(`lines${Math.min(segs.length, 4)}`);
  }
  if (curves) tags.add('curves');
  for (let a = 0; a < segs.length; a += 1) for (let b = a + 1; b < segs.length; b += 1) if (properCross(segs[a], segs[b])) tags.add('cross');
  if (!curves && mirrorSymmetric(segs, [...dots, ...rings.map((r) => [r[1], r[2]])], width)) tags.add('symmetric');
  return tags;
}

function dotTags(shape) {
  const n = shape.filter((s) => s[0] === 'd').length;
  if (!n) return [];
  const tags = ['dots', `dots${Math.min(n, 5)}`];
  if (shape.every((s) => s[0] === 'd' || s[0] === 'g')) tags.push('onlydots');
  return tags;
}

const GEOMETRIC = new Set(['pigpen', 'templar', 'moon', 'runes']);

function finish(alphabet) {
  const symbols = alphabet.symbols.map((s) => {
    const tags = new Set(s.tags || []);
    if (GEOMETRIC.has(alphabet.id)) for (const t of geometryTags(s.shape, alphabet.box)) tags.add(t);
    for (const t of dotTags(s.shape)) tags.add(t);
    return Object.freeze({ ...s, tags: Object.freeze([...tags].filter((t) => TAG_IDS.has(t)).sort()) });
  });
  const keys = symbols.map((s) => s.ch).sort((a, b) => b.length - a.length);
  return Object.freeze({ ...alphabet, symbols: Object.freeze(symbols), keys, byKey: new Map(symbols.map((s) => [s.ch, s])) });
}

export const ALPHABETS = Object.freeze(buildAlphabets().map(finish));

export function getAlphabet(id) {
  return ALPHABETS.find((a) => a.id === id) || null;
}

// ---------- Text ↔ symbols ----------

/**
 * Split text into tokens for an alphabet:
 *   { type: 'sym', sym, raw } | { type: 'stack', syms, value, raw } (Maya numbers above 19, top digit first)
 *   { type: 'space', raw } | { type: 'break', raw } | { type: 'other', raw }
 * Letters are matched without regard to case, the longest key first (runes: TH, NG).
 */
export function tokenize(text, alphabet) {
  const out = [];
  const s = String(text ?? '');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { out.push({ type: 'break', raw: c }); i += 1; continue; }
    if (/\s/.test(c)) { out.push({ type: 'space', raw: c }); i += 1; continue; }
    if (alphabet.numeric) {
      const m = s.slice(i).match(/^\d+/);
      // Up to 60 digits are drawn as a stack; whole numbers via BigInt, so no digit is lost.
      if (m && m[0].length > MAX_MAYA_DIGITS) { out.push({ type: 'other', raw: m[0] }); i += m[0].length; continue; }
      if (m) {
        let n = BigInt(m[0]);
        const value = n.toString();
        const digits = [];
        do { digits.unshift(Number(n % 20n)); n /= 20n; } while (n > 0n);
        const syms = digits.map((d) => alphabet.byKey.get(String(d)));
        out.push(syms.length === 1 ? { type: 'sym', sym: syms[0], raw: m[0] } : { type: 'stack', syms, value, raw: m[0] });
        i += m[0].length;
        continue;
      }
      out.push({ type: 'other', raw: c });
      i += 1;
      continue;
    }
    let matched = null;
    for (const key of alphabet.keys) {
      const part = s.slice(i, i + key.length);
      if (part.toUpperCase() === key) { matched = { key, part }; break; }
    }
    if (!matched && alphabet.aliases) {
      const up = c.toUpperCase();
      if (alphabet.aliases[up]) matched = { key: alphabet.aliases[up], part: c };
    }
    if (matched) {
      out.push({ type: 'sym', sym: alphabet.byKey.get(matched.key), raw: matched.part });
      i += matched.part.length;
    } else {
      out.push({ type: 'other', raw: c });
      i += 1;
    }
  }
  return out;
}

const MAX_MAYA_DIGITS = 60;

/** The plain text the tokens stand for (letters in capitals, aliases resolved). */
export function tokensToText(tokens) {
  return tokens.map((t) => {
    if (t.type === 'sym') return t.sym.ch;
    if (t.type === 'stack') return String(t.value);
    return t.type === 'other' ? t.raw.toUpperCase() : t.raw;
  }).join('');
}

/** Text after tapping a symbol: letters are added as they are, Maya numbers with a space between. */
export function appendSymbol(text, sym, alphabet) {
  const s = String(text ?? '');
  if (alphabet.numeric && s && !/\s$/.test(s)) return `${s} ${sym.ch}`;
  return s + sym.ch;
}

/** Text with the last symbol (or space or other character) removed. */
export function removeLast(text, alphabet) {
  const s = String(text ?? '');
  const tokens = tokenize(s, alphabet);
  if (!tokens.length) return '';
  return s.slice(0, s.length - tokens[tokens.length - 1].raw.length);
}

/** Maya digits read as one stacked number (base 20, top digit first). */
export function mayaValue(digits) {
  return digits.reduce((acc, d) => acc * 20 + d, 0);
}

// ---------- Search by appearance ----------

/** Every symbol, in every alphabet, that has all the given tags: [{ alphabet, symbol }]. */
export function findSymbols(tagIds) {
  const want = [...new Set(tagIds)].filter((t) => TAG_IDS.has(t));
  const out = [];
  if (!want.length) return out;
  for (const alphabet of ALPHABETS) {
    for (const symbol of alphabet.symbols) {
      if (want.every((t) => symbol.tags.includes(t))) out.push({ alphabet, symbol });
    }
  }
  return out;
}

/** How many symbols would match if each tag were added to the chosen ones. */
export function tagCounts(tagIds) {
  const chosen = [...new Set(tagIds)].filter((t) => TAG_IDS.has(t));
  const counts = new Map(TAGS.map((t) => [t.id, 0]));
  for (const alphabet of ALPHABETS) {
    for (const symbol of alphabet.symbols) {
      if (!chosen.every((t) => symbol.tags.includes(t))) continue;
      for (const t of symbol.tags) counts.set(t, counts.get(t) + 1);
    }
  }
  return counts;
}
