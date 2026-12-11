// Colour layers and hidden text (F-015): filters that make hidden things in a picture
// visible – single colour channels, bit planes (the lowest bit hides text best),
// inverted colours, levels and contrast, histogram equalisation and false-colour
// maps that turn nearly equal shades into clearly different colours.
// Works on RGBA pixel arrays ({ data, width, height }, like the canvas ImageData), no DOM.

const CH = { r: 0, g: 1, b: 2, a: 3 };

/** Grey value of a pixel (Rec. 601 luma, as most viewers use). */
const luma = (d, i) => (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;

function map(img, fn) {
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) fn(src, i, out);
  return { data: out, width: img.width, height: img.height };
}

/** One channel (r, g, b, a) as a grey picture. */
export function channel(img, c) {
  const k = CH[c];
  return map(img, (s, i, o) => { o[i] = o[i + 1] = o[i + 2] = s[i + k]; o[i + 3] = 255; });
}

/** One channel shown in its own colour (red layer in red, …). */
export function channelColour(img, c) {
  const k = CH[c];
  return map(img, (s, i, o) => { o[i] = o[i + 1] = o[i + 2] = 0; o[i + k] = s[i + k]; o[i + 3] = 255; });
}

/** Grey picture. */
export function grey(img) {
  return map(img, (s, i, o) => { o[i] = o[i + 1] = o[i + 2] = luma(s, i); o[i + 3] = 255; });
}

/**
 * Bit plane: pixels whose bit `bit` (0 = lowest) is set in channel c become white,
 * the others black. c = 'rgb' shows the bit of all three channels in colour.
 */
export function bitPlane(img, c, bit) {
  const mask = 1 << bit;
  if (c === 'rgb') {
    return map(img, (s, i, o) => {
      o[i] = s[i] & mask ? 255 : 0; o[i + 1] = s[i + 1] & mask ? 255 : 0; o[i + 2] = s[i + 2] & mask ? 255 : 0; o[i + 3] = 255;
    });
  }
  const k = CH[c];
  return map(img, (s, i, o) => { o[i] = o[i + 1] = o[i + 2] = s[i + k] & mask ? 255 : 0; o[i + 3] = 255; });
}

/** Inverted colours. */
export function invert(img) {
  return map(img, (s, i, o) => { o[i] = 255 - s[i]; o[i + 1] = 255 - s[i + 1]; o[i + 2] = 255 - s[i + 2]; o[i + 3] = 255; });
}

/** Stretch the range black…white (0–255) to the full range, with a gamma (1 = linear). */
export function levels(img, black = 0, white = 255, gamma = 1) {
  const lo = Math.max(0, Math.min(254, black));
  const hi = Math.max(lo + 1, Math.min(255, white));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v += 1) {
    const x = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    lut[v] = Math.round(255 * x ** (1 / gamma));
  }
  return map(img, (s, i, o) => { o[i] = lut[s[i]]; o[i + 1] = lut[s[i + 1]]; o[i + 2] = lut[s[i + 2]]; o[i + 3] = 255; });
}

/** Histogram equalisation of the grey picture: faint differences become strong. */
export function equalise(img) {
  const n = img.width * img.height;
  const hist = new Uint32Array(256);
  const g = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p += 1, i += 4) { g[p] = luma(img.data, i); hist[g[p]] += 1; }
  const lut = new Uint8ClampedArray(256);
  let sum = 0;
  let first = 0;
  while (first < 255 && !hist[first]) first += 1;
  const base = hist[first];
  for (let v = 0; v < 256; v += 1) {
    sum += hist[v];
    lut[v] = n > base ? Math.round(((sum - base) / (n - base)) * 255) : v;
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0, i = 0; p < n; p += 1, i += 4) { out[i] = out[i + 1] = out[i + 2] = lut[g[p]]; out[i + 3] = 255; }
  return { data: out, width: img.width, height: img.height };
}

/** A fixed "random" colour for every grey value: neighbouring shades get unlike colours. */
export function randomPalette(seed = 7) {
  const pal = new Uint8Array(256 * 3);
  let x = seed >>> 0 || 1;
  for (let v = 0; v < 256 * 3; v += 1) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    pal[v] = x & 255;
  }
  return pal;
}

/** Heat map: black → red → yellow → white. */
export function heatPalette() {
  const pal = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v += 1) {
    const t = v / 255;
    pal[v * 3] = Math.round(255 * Math.min(1, t * 3));
    pal[v * 3 + 1] = Math.round(255 * Math.max(0, Math.min(1, t * 3 - 1)));
    pal[v * 3 + 2] = Math.round(255 * Math.max(0, Math.min(1, t * 3 - 2)));
  }
  return pal;
}

/** Rainbow: blue → cyan → green → yellow → red. */
export function rainbowPalette() {
  const pal = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v += 1) {
    const h = (1 - v / 255) * 240;
    const x = 1 - Math.abs(((h / 60) % 2) - 1);
    const [r, g, b] = h < 60 ? [1, x, 0] : h < 120 ? [x, 1, 0] : h < 180 ? [0, 1, x] : [0, x, 1];
    pal[v * 3] = Math.round(r * 255); pal[v * 3 + 1] = Math.round(g * 255); pal[v * 3 + 2] = Math.round(b * 255);
  }
  return pal;
}

/** Grey values (or one channel) shown through a palette of 256 colours. */
export function colourMap(img, palette, c = 'grey') {
  const k = CH[c];
  return map(img, (s, i, o) => {
    const v = k === undefined ? Math.round(luma(s, i)) : s[i + k];
    o[i] = palette[v * 3]; o[i + 1] = palette[v * 3 + 1]; o[i + 2] = palette[v * 3 + 2]; o[i + 3] = 255;
  });
}

/**
 * Hidden bytes in the lowest bits: takes bit `bit` of the given channels, pixel by pixel,
 * row by row, eight bits to a byte (first bit highest). Returns the start as text when
 * it looks like readable text, else ''. A common way to hide a message in a picture.
 */
export function lsbText(img, { channels = 'rgb', bit = 0, maxBytes = 4096 } = {}) {
  const ks = [...channels].map((c) => CH[c]);
  const bytes = [];
  let cur = 0;
  let n = 0;
  const d = img.data;
  outer: for (let i = 0; i < d.length; i += 4) {
    for (const k of ks) {
      cur = (cur << 1) | ((d[i + k] >> bit) & 1);
      n += 1;
      if (n === 8) {
        bytes.push(cur);
        cur = 0; n = 0;
        if (bytes.length >= maxBytes) break outer;
      }
    }
  }
  // Readable from the start: printable ASCII (and line breaks) until a NUL or rubbish.
  let end = 0;
  while (end < bytes.length && ((bytes[end] >= 0x20 && bytes[end] < 0x7F) || bytes[end] === 10 || bytes[end] === 13 || bytes[end] === 9)) end += 1;
  if (end < 4) return '';
  const text = String.fromCharCode(...bytes.slice(0, end));
  return (text.match(/[A-Za-z0-9]/g) || []).length >= Math.min(4, end) * 0.75 ? text : '';
}

/** The views offered by the colour layers tool, in order. */
export const VIEWS = [
  ['original', 'Original'],
  ['r', 'Red channel'], ['g', 'Green channel'], ['b', 'Blue channel'], ['a', 'Transparency (alpha)'],
  ['rc', 'Red in colour'], ['gc', 'Green in colour'], ['bc', 'Blue in colour'],
  ['grey', 'Grey'], ['invert', 'Inverted'], ['equalise', 'Equalised (faint shades stronger)'],
  ['random', 'Random colours (every shade its own colour)'], ['heat', 'Heat map'], ['rainbow', 'Rainbow'],
  ['bits', 'Bit plane'],
];

/** Apply a view by id. opts: { bit, bitChannel, black, white, gamma }. */
export function applyView(img, view, opts = {}) {
  const base = opts.black > 0 || (opts.white ?? 255) < 255 || (opts.gamma ?? 1) !== 1
    ? levels(img, opts.black ?? 0, opts.white ?? 255, opts.gamma ?? 1) : img;
  switch (view) {
    case 'r': case 'g': case 'b': case 'a': return channel(view === 'a' ? img : base, view);
    case 'rc': case 'gc': case 'bc': return channelColour(base, view[0]);
    case 'grey': return grey(base);
    case 'invert': return invert(base);
    case 'equalise': return equalise(base);
    case 'random': return colourMap(base, randomPalette());
    case 'heat': return colourMap(base, heatPalette());
    case 'rainbow': return colourMap(base, rainbowPalette());
    case 'bits': return bitPlane(img, opts.bitChannel || 'r', opts.bit ?? 0);
    default: return base;
  }
}
