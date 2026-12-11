// QR code generator (F-017): our own encoder after ISO/IEC 18004.
// Byte mode (text as UTF-8), versions 1–40, error correction L/M/Q/H and
// automatic mask choice by the standard penalty rules. No DOM: the result is a
// matrix of modules, and qrPath() / qrSvg() turn it into SVG.

export const ECC_LEVELS = ['L', 'M', 'Q', 'H'];
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
export const MAX_VERSION = 40;

// Error correction codewords per block and number of blocks, per level and version (index 0 unused).
const ECC_PER_BLOCK = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const ECC_BLOCKS = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

/** Modules that can hold data (after finder, timing, alignment, format and version areas). */
function rawDataModules(ver) {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

/** Number of data codewords (bytes) a version and level hold. */
export function dataCodewords(ver, ecc) {
  return Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ecc][ver] * ECC_BLOCKS[ecc][ver];
}

/** Bits for the byte count in byte mode. */
const countBits = (ver) => (ver <= 9 ? 8 : 16);

/** The most bytes of text a version and level can hold in byte mode. */
export function byteCapacity(ver, ecc) {
  return Math.floor((dataCodewords(ver, ecc) * 8 - 4 - countBits(ver)) / 8);
}

// ---------- Reed–Solomon over GF(256), polynomial 0x11D ----------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** Generator polynomial of the given degree (coefficients, highest first, leading 1 left out). */
function rsGenerator(degree) {
  const poly = new Array(degree).fill(0);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      poly[j] = gfMul(poly[j], root);
      if (j + 1 < degree) poly[j] ^= poly[j + 1];
    }
    root = gfMul(root, 2);
  }
  return poly;
}

/** Error correction codewords for one block of data. */
export function rsRemainder(data, degree) {
  const gen = rsGenerator(degree);
  const result = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    for (let i = 0; i < degree; i++) result[i] ^= gfMul(gen[i], factor);
  }
  return result;
}

// ---------- Data codewords ----------

/** Text → UTF-8 bytes. */
export function utf8Bytes(text) {
  return Array.from(new TextEncoder().encode(String(text)));
}

/** Smallest version (from minVersion) that holds n bytes at this level, or 0. */
export function chooseVersion(n, ecc, minVersion = 1, maxVersion = MAX_VERSION) {
  for (let v = Math.max(1, minVersion); v <= maxVersion; v++) if (byteCapacity(v, ecc) >= n) return v;
  return 0;
}

/** Mode, count, data, terminator and padding: the data codewords for a version. */
function makeDataCodewords(bytes, ver, ecc) {
  const bits = [];
  const put = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, countBits(ver));
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(ver, ecc) * 8;
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < capacity / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Split into blocks, add error correction and interleave: the final codeword sequence. */
export function addEccAndInterleave(data, ver, ecc) {
  const numBlocks = ECC_BLOCKS[ecc][ver];
  const eccLen = ECC_PER_BLOCK[ecc][ver];
  const rawCodewords = Math.floor(rawDataModules(ver) / 8);
  const numShort = numBlocks - (rawCodewords % numBlocks);
  const shortLen = Math.floor(rawCodewords / numBlocks); // data + ecc of a short block
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const len = shortLen - eccLen + (i < numShort ? 0 : 1);
    const dat = data.slice(k, k + len);
    k += len;
    blocks.push({ dat, ecc: rsRemainder(dat, eccLen) });
  }
  const out = [];
  for (let i = 0; i <= shortLen - eccLen; i++) {
    for (const b of blocks) if (i < b.dat.length) out.push(b.dat[i]);
  }
  for (let i = 0; i < eccLen; i++) for (const b of blocks) out.push(b.ecc[i]);
  return out;
}

// ---------- The matrix ----------

/** Centre positions of the alignment patterns (rows and columns). */
export function alignmentPositions(ver) {
  if (ver === 1) return [];
  const numAlign = Math.floor(ver / 7) + 2;
  const step = Math.floor((ver * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2;
  const size = ver * 4 + 17;
  const result = [6];
  for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

function emptyMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

/** Format bits: 2 bits level + 3 bits mask, BCH(15,5), XOR 0x5412. */
export function formatBits(ecc, mask) {
  const data = (FORMAT_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** Version bits (versions 7+): 6 bits version, BCH(18,6). */
export function versionBits(ver) {
  let rem = ver;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (ver << 12) | rem;
}

const bit = (x, i) => ((x >>> i) & 1) === 1;

class Grid {
  constructor(ver) {
    this.ver = ver;
    this.size = ver * 4 + 17;
    this.dark = emptyMatrix(this.size); // dark[y][x]
    this.fixed = emptyMatrix(this.size); // function modules (not data)
  }

  set(x, y, dark) {
    this.dark[y][x] = dark;
    this.fixed[y][x] = true;
  }

  drawFunctionPatterns() {
    const { size } = this;
    for (let i = 0; i < size; i++) {
      this.set(6, i, i % 2 === 0);
      this.set(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(size - 4, 3);
    this.drawFinder(3, size - 4);
    const pos = alignmentPositions(this.ver);
    const n = pos.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        // Skip the three corners with finder patterns.
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
        this.drawAlignment(pos[i], pos[j]);
      }
    }
    this.drawFormat(0); // reserves the area; drawn again with the real mask
    this.drawVersion();
  }

  drawFinder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < this.size && y >= 0 && y < this.size) this.set(x, y, d !== 2 && d !== 4);
      }
    }
  }

  drawAlignment(cx, cy) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) this.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  drawFormat(bits) {
    const { size } = this;
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(bits, i));
    this.set(8, 7, bit(bits, 6));
    this.set(8, 8, bit(bits, 7));
    this.set(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) this.set(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) this.set(8, size - 15 + i, bit(bits, i));
    this.set(8, size - 8, true); // the dark module
  }

  drawVersion() {
    if (this.ver < 7) return;
    const bits = versionBits(this.ver);
    for (let i = 0; i < 18; i++) {
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.set(a, b, bit(bits, i));
      this.set(b, a, bit(bits, i));
    }
  }

  drawCodewords(codewords) {
    const { size } = this;
    let i = 0;
    const total = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // skip the vertical timing column
      const upward = ((right + 1) & 2) === 0;
      for (let vert = 0; vert < size; vert++) {
        const y = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          if (this.fixed[y][x]) continue;
          // Remainder bits (after the last codeword) stay light.
          this.dark[y][x] = i < total && bit(codewords[i >>> 3], 7 - (i & 7));
          i++;
        }
      }
    }
  }

  applyMask(mask) {
    const test = MASKS[mask];
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) if (!this.fixed[y][x] && test(x, y)) this.dark[y][x] = !this.dark[y][x];
    }
  }
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/**
 * Penalty score of a finished matrix (lower is better), ISO/IEC 18004 rules:
 * runs of 5+ same-colour modules, 2×2 blocks, finder-like 1:1:3:1:1 patterns
 * with four light modules on one side, and the share of dark modules.
 */
export function penalty(m) {
  const n = m.length;
  let score = 0;
  const line = (get) => {
    let s = 0;
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) s += run - 2;
        run = 1;
      }
    }
    // 1:1:3:1:1 with four light modules before or after, inside the symbol.
    for (let i = 0; i + 10 < n; i++) {
      const core = get(i + 4) && !get(i + 5) && get(i + 6) && get(i + 7) && get(i + 8) && !get(i + 9) && get(i + 10);
      const before = core && !get(i) && !get(i + 1) && !get(i + 2) && !get(i + 3);
      const core2 = get(i) && !get(i + 1) && get(i + 2) && get(i + 3) && get(i + 4) && !get(i + 5) && get(i + 6);
      const after = core2 && !get(i + 7) && !get(i + 8) && !get(i + 9) && !get(i + 10);
      if (before) s += 40;
      if (after) s += 40;
    }
    return s;
  };
  for (let y = 0; y < n; y++) score += line((i) => m[y][i]);
  for (let x = 0; x < n; x++) score += line((i) => m[i][x]);
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
    }
  }
  let dark = 0;
  for (const row of m) for (const c of row) if (c) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

/**
 * Encode text as a QR code.
 * options: ecc ('L' | 'M' | 'Q' | 'H', default 'M'), mask (0–7, default: the best),
 * minVersion / maxVersion (default 1 / 40).
 * Returns { modules (rows of booleans, true = dark), size, version, ecc, mask, bytes }
 * or { error: 'empty' | 'too-long', bytes, max }.
 */
export function encodeQR(text, { ecc = 'M', mask = null, minVersion = 1, maxVersion = MAX_VERSION } = {}) {
  if (!FORMAT_BITS.hasOwnProperty(ecc)) throw new Error(`Unknown error correction level ${ecc}`);
  const bytes = utf8Bytes(text);
  if (!bytes.length) return { error: 'empty', bytes: 0, max: byteCapacity(maxVersion, ecc) };
  const ver = chooseVersion(bytes.length, ecc, minVersion, maxVersion);
  if (!ver) return { error: 'too-long', bytes: bytes.length, max: byteCapacity(maxVersion, ecc) };
  const codewords = addEccAndInterleave(makeDataCodewords(bytes, ver, ecc), ver, ecc);
  const grid = new Grid(ver);
  grid.drawFunctionPatterns();
  grid.drawCodewords(codewords);

  const build = (k) => {
    grid.applyMask(k);
    grid.drawFormat(formatBits(ecc, k));
    const copy = grid.dark.map((row) => row.slice());
    grid.applyMask(k); // undo (XOR)
    return copy;
  };
  let best = null;
  if (Number.isInteger(mask) && mask >= 0 && mask < 8) best = { mask, modules: build(mask) };
  else {
    for (let k = 0; k < 8; k++) {
      const modules = build(k);
      const p = penalty(modules);
      if (!best || p < best.penalty) best = { mask: k, modules, penalty: p };
    }
  }
  return { modules: best.modules, size: grid.size, version: ver, ecc, mask: best.mask, bytes: bytes.length };
}

// ---------- Output ----------

/** SVG path data for the dark modules, one rectangle per run in a row; quiet zone offset included. */
export function qrPath(modules, quiet = 4) {
  const parts = [];
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < row.length && row[end + 1]) end++;
      parts.push(`M${x + quiet} ${y + quiet}h${end - x + 1}v1h${-(end - x + 1)}z`);
      x = end;
    }
  });
  return parts.join('');
}

/** A complete SVG document (string) with a light background and quiet zone. */
export function qrSvg(modules, { quiet = 4, moduleSize = 8, dark = '#000000', light = '#ffffff', title = '' } = {}) {
  const n = modules.length + quiet * 2;
  const px = n * moduleSize;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges">`
    + `${title ? `<title>${esc(title)}</title>` : ''}<rect width="${n}" height="${n}" fill="${esc(light)}"/><path fill="${esc(dark)}" d="${qrPath(modules, quiet)}"/></svg>\n`;
}
