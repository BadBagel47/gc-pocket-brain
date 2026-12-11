// Barcodes (F-015): reads the common one-dimensional barcodes – EAN-13, UPC-A, EAN-8,
// Code 128 and Code 39 – from lines of a picture. Used where the browser has no
// BarcodeDetector (iPhone Safari, desktop browsers). QR codes are read by the vendored
// jsQR library. No DOM: works on grey values.

// EAN/UPC digit patterns as bar/space widths in modules ("L" codes, starting with a space).
const EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map((s) => [...s].map(Number));
const EAN_G = EAN_L.map((p) => [...p].reverse());
const EAN_FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// Code 128 symbols 0–106 as six (stop: seven) bar/space widths.
export const CODE128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
].map((s) => [...s].map(Number));

// Code 39: nine elements per character, a 1 bit is a wide element (first element = highest bit).
export const CODE39_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*';
export const CODE39 = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, 0x109, 0x049, 0x148, 0x019, 0x118, 0x058,
  0x00D, 0x10C, 0x04C, 0x01C, 0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016, 0x181, 0x0C1,
  0x1C0, 0x091, 0x190, 0x0D0, 0x085, 0x184, 0x0C4, 0x0A8, 0x0A2, 0x08A, 0x02A, 0x094,
];

/** Run lengths of a line of grey values: [quiet zone, bar, space, bar, …] (starts with light). */
export function runLengths(line, threshold) {
  let lo = 255; let hi = 0;
  for (const v of line) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 40) return [];
  const t = threshold ?? (lo + hi) / 2;
  const runs = [0];
  let dark = false;
  for (const v of line) {
    const d = v < t;
    if (d === dark) runs[runs.length - 1] += 1;
    else { runs.push(1); dark = d; }
  }
  return runs;
}

/** How far widths are from a pattern (in modules per element); Infinity if far off. */
function patternError(runs, at, pattern, modules) {
  let sum = 0;
  for (let i = 0; i < pattern.length; i += 1) sum += runs[at + i] || 0;
  if (!sum) return Infinity;
  const scale = modules / sum;
  let total = 0;
  for (let i = 0; i < pattern.length; i += 1) {
    const e = Math.abs((runs[at + i] || 0) * scale - pattern[i]);
    if (e > 0.8) return Infinity;
    total += e;
  }
  return total / pattern.length;
}

function bestOf(runs, at, patterns, modules, limit = 0.42) {
  let best = -1; let err = limit;
  for (let p = 0; p < patterns.length; p += 1) {
    const e = patternError(runs, at, patterns[p], modules);
    if (e < err) { err = e; best = p; }
  }
  return best;
}

const sumRuns = (runs, a, n) => { let s = 0; for (let i = 0; i < n; i += 1) s += runs[a + i] || 0; return s; };

function eanChecksumOk(digits) {
  const d = digits.map(Number);
  const last = d.pop();
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === last;
}

function readEan(runs) {
  const found = [];
  for (let i = 1; i + 42 < runs.length; i += 2) {
    const m = sumRuns(runs, i, 3) / 3;
    if (patternError(runs, i, [1, 1, 1], 3) > 0.35 || runs[i - 1] < 3 * m) continue;
    // EAN-13 / UPC-A: 59 runs, 95 modules.
    if (i + 58 < runs.length && patternError(runs, i + 27, [1, 1, 1, 1, 1], 5) < 0.4 && patternError(runs, i + 56, [1, 1, 1], 3) < 0.4) {
      const digits = []; let parity = '';
      for (let j = 0; j < 6; j += 1) {
        const at = i + 3 + 4 * j;
        const l = bestOf(runs, at, EAN_L, 7);
        const g = bestOf(runs, at, EAN_G, 7);
        const el = l >= 0 ? patternError(runs, at, EAN_L[l], 7) : Infinity;
        const eg = g >= 0 ? patternError(runs, at, EAN_G[g], 7) : Infinity;
        if (el === Infinity && eg === Infinity) break;
        if (el <= eg) { digits.push(l); parity += 'L'; } else { digits.push(g); parity += 'G'; }
      }
      for (let j = 0; j < 6 && digits.length >= 6; j += 1) {
        const r = bestOf(runs, i + 32 + 4 * j, EAN_L, 7);
        if (r < 0) break;
        digits.push(r);
      }
      const first = EAN_FIRST.indexOf(parity);
      if (digits.length === 12 && first >= 0) {
        const all = [first, ...digits].map(String);
        if (eanChecksumOk(all)) {
          found.push(first === 0 ? { format: 'UPC-A', text: all.slice(1).join('') } : { format: 'EAN-13', text: all.join('') });
          continue;
        }
      }
    }
    // EAN-8: 43 runs, 67 modules.
    if (patternError(runs, i + 19, [1, 1, 1, 1, 1], 5) < 0.4 && patternError(runs, i + 40, [1, 1, 1], 3) < 0.4) {
      const digits = [];
      for (let j = 0; j < 4; j += 1) { const l = bestOf(runs, i + 3 + 4 * j, EAN_L, 7); if (l < 0) break; digits.push(l); }
      for (let j = 0; j < 4 && digits.length === 4 + j; j += 1) { const r = bestOf(runs, i + 24 + 4 * j, EAN_L, 7); if (r < 0) break; digits.push(r); }
      if (digits.length === 8 && eanChecksumOk(digits.map(String))) found.push({ format: 'EAN-8', text: digits.join('') });
    }
  }
  return found;
}

function code128Text(values) {
  let set = values[0] === 103 ? 'A' : values[0] === 104 ? 'B' : 'C';
  let out = '';
  let shift = false;
  for (const v of values.slice(1)) {
    const cur = shift ? (set === 'A' ? 'B' : 'A') : set;
    shift = false;
    if (cur === 'C') {
      if (v < 100) out += String(v).padStart(2, '0');
      else if (v === 100) set = 'B';
      else if (v === 101) set = 'A';
      continue; // 102 = FNC1: nothing to show
    }
    if (v < 96) out += String.fromCharCode(cur === 'A' ? (v < 64 ? v + 32 : v - 64) : v + 32);
    else if (v === 98) shift = true;
    else if (v === 99) set = 'C';
    else if (v === 100 && cur === 'A') set = 'B';
    else if (v === 101 && cur === 'B') set = 'A';
  }
  return out;
}

function readCode128(runs) {
  const found = [];
  for (let i = 1; i + 6 * 3 + 7 <= runs.length; i += 2) {
    const start = bestOf(runs, i, CODE128.slice(103, 106), 11, 0.3);
    if (start < 0 || runs[i - 1] < 4 * (sumRuns(runs, i, 6) / 11)) continue;
    const values = [103 + start];
    let at = i + 6;
    let ok = false;
    while (at + 7 <= runs.length + 1 && values.length < 80) {
      if (patternError(runs, at, CODE128[106], 13) < 0.42) { ok = true; break; }
      const v = bestOf(runs, at, CODE128.slice(0, 106), 11);
      if (v < 0) break;
      values.push(v);
      at += 6;
    }
    if (!ok || values.length < 3) continue;
    const check = values.pop();
    const sum = values.reduce((s, v, k) => s + v * (k || 1), 0);
    if (sum % 103 === check) found.push({ format: 'Code 128', text: code128Text(values) });
  }
  return found;
}

function code39At(runs, at) {
  const w = runs.slice(at, at + 9);
  if (w.length < 9) return -1;
  const sorted = [...w].sort((a, b) => b - a);
  const wide = sorted[2]; const narrow = sorted[3];
  if (wide < narrow * 1.6) return -1;
  const cut = (wide + narrow) / 2;
  let bits = 0;
  for (const x of w) bits = (bits << 1) | (x > cut ? 1 : 0);
  return CODE39.indexOf(bits);
}

function readCode39(runs) {
  const found = [];
  const star = CODE39_CHARS.length - 1;
  for (let i = 1; i + 19 < runs.length; i += 2) {
    if (code39At(runs, i) !== star || runs[i - 1] < 3 * Math.min(...runs.slice(i, i + 9))) continue;
    let at = i + 10;
    let text = '';
    let ok = false;
    while (at + 9 <= runs.length) {
      const c = code39At(runs, at);
      if (c < 0) break;
      if (c === star) { ok = true; break; }
      text += CODE39_CHARS[c];
      at += 10;
    }
    if (ok && text) found.push({ format: 'Code 39', text });
  }
  return found;
}

/** Barcodes on one line of grey values (read both ways). */
export function readLine(line) {
  const out = [];
  for (const l of [line, Array.from(line).reverse()]) {
    const runs = runLengths(l);
    if (runs.length < 20) continue;
    out.push(...readEan(runs), ...readCode128(runs), ...readCode39(runs));
  }
  return out;
}

/**
 * Barcodes in a picture ({ data: RGBA, width, height }): reads lines across the middle
 * part, both across and down. Returns [{ format, text }], most often seen first.
 */
export function readBarcodes(img, { lines = 15 } = {}) {
  const { data, width, height } = img;
  const grey = (x, y) => { const i = (y * width + x) * 4; return (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000; };
  const counts = new Map();
  const add = (r) => { const k = `${r.format}\n${r.text}`; counts.set(k, (counts.get(k) || 0) + 1); };
  for (let k = 0; k < lines; k += 1) {
    const y = Math.round(height * (0.1 + (0.8 * k) / Math.max(1, lines - 1)));
    const row = new Uint8Array(width);
    for (let x = 0; x < width; x += 1) row[x] = grey(x, Math.min(height - 1, y));
    readLine(row).forEach(add);
    const x = Math.round(width * (0.1 + (0.8 * k) / Math.max(1, lines - 1)));
    const col = new Uint8Array(height);
    for (let yy = 0; yy < height; yy += 1) col[yy] = grey(Math.min(width - 1, x), yy);
    readLine(col).forEach(add);
  }
  // Code 39 has no check digit: trust it only when two lines agree.
  return [...counts].filter(([k, n]) => !k.startsWith('Code 39') || n >= 2)
    .sort((a, b) => b[1] - a[1]).map(([k]) => { const [format, text] = k.split('\n'); return { format, text }; });
}
