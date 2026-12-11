// Picture information (F-015): reads the metadata of a JPEG, PNG, WebP or GIF file
// without any library – EXIF (camera, dates, GPS position, comments), XMP, PNG text
// chunks, GIF comments and JPEG comments – and lists the readable text in the file,
// since puzzle owners hide clues in all of these places. Also notices data appended
// after the end of the picture (a zip or text glued to a JPEG is a classic).
// No DOM: works on a Uint8Array, unit-tested with Node.

const utf8 = new TextDecoder('utf-8');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('latin1');
const utf16le = new TextDecoder('utf-16le');
const utf16be = new TextDecoder('utf-16be');

const MAX_TEXT = 20000; // longer text fields are cut (a picture can hold megabytes of XMP)
const MAX_NUMBERS = 64; // longest list of numbers read from one EXIF tag
const MAX_INFLATE = 1 << 20; // most bytes unpacked from one compressed PNG text chunk
const MAX_INFLATE_TOTAL = 8 << 20; // most bytes unpacked from all chunks of one file
export const MAX_SCAN_BYTES = 100 * 1024 * 1024; // larger files are not searched for readable text

/** Bytes as text: UTF-8 when valid, else Latin-1. Trailing NULs and spaces are dropped. */
function bytesToText(bytes) {
  let s;
  try { s = utf8Strict.decode(bytes); } catch { s = latin1.decode(bytes); }
  return s.replace(/\0+$/g, '').replace(/\0/g, ' ').trim().slice(0, MAX_TEXT);
}

const ascii = (bytes, start, len) => String.fromCharCode(...bytes.subarray(start, start + len));

// ---------- TIFF / EXIF ----------

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

/** EXIF tags shown by name. The label is English UI text (translated where shown). */
const TAGS = {
  0x010E: 'Description', 0x010F: 'Camera make', 0x0110: 'Camera model', 0x0131: 'Software', 0x0132: 'Changed',
  0x013B: 'Artist', 0x8298: 'Copyright', 0x9C9B: 'Title (Windows)', 0x9C9C: 'Comment (Windows)', 0x9C9D: 'Author (Windows)',
  0x9C9E: 'Keywords (Windows)', 0x9C9F: 'Subject (Windows)',
  0x9003: 'Taken', 0x9004: 'Digitised', 0x9286: 'User comment', 0xA434: 'Lens', 0xA433: 'Lens make', 0xA430: 'Camera owner',
  0xA431: 'Camera serial number', 0xA420: 'Image ID', 0x829A: 'Exposure', 0x829D: 'Aperture', 0x8827: 'ISO', 0x920A: 'Focal length',
};
const DATE_TAGS = new Set([0x0132, 0x9003, 0x9004]);
const XP_TAGS = new Set([0x9C9B, 0x9C9C, 0x9C9D, 0x9C9E, 0x9C9F]);
const POINTERS = new Set([0x8769, 0x8825, 0xA005, 0x014A]);

/**
 * Read a TIFF structure (the body of an EXIF block). Returns
 * { ifd0, exif, gps } as Maps of tag → value, or null when it is not TIFF.
 */
export function readTiff(bytes) {
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4D4D) return null;
  const le = order === 0x4949;
  if (view.getUint16(2, le) !== 42) return null;
  const seen = new Set();

  const value = (type, count, at) => {
    const size = TYPE_SIZE[type] || 1;
    if (at < 0 || at + size * count > bytes.length) return undefined;
    switch (type) {
      case 1: case 2: case 6: case 7: return bytes.subarray(at, at + count); // a view, no copy
      case 3: return Array.from({ length: count }, (_, i) => view.getUint16(at + 2 * i, le));
      case 8: return Array.from({ length: count }, (_, i) => view.getInt16(at + 2 * i, le));
      case 4: return Array.from({ length: count }, (_, i) => view.getUint32(at + 4 * i, le));
      case 9: return Array.from({ length: count }, (_, i) => view.getInt32(at + 4 * i, le));
      case 5: return Array.from({ length: count }, (_, i) => [view.getUint32(at + 8 * i, le), view.getUint32(at + 8 * i + 4, le)]);
      case 10: return Array.from({ length: count }, (_, i) => [view.getInt32(at + 8 * i, le), view.getInt32(at + 8 * i + 4, le)]);
      default: return undefined;
    }
  };

  // Bytes and text are views into the file and cost nothing; lists of numbers are only
  // built for tags that are shown or followed, and only short ones (a crafted file
  // could ask for a million numbers in each of a thousand tags).
  const readIfd = (offset, gpsIfd = false) => {
    const map = new Map();
    if (!offset || seen.has(offset) || offset + 2 > bytes.length) return map;
    seen.add(offset);
    const count = view.getUint16(offset, le);
    if (count > 1000 || offset + 2 + count * 12 > bytes.length) return map;
    for (let i = 0; i < count; i += 1) {
      const e = offset + 2 + i * 12;
      const tag = view.getUint16(e, le);
      const type = view.getUint16(e + 2, le);
      const n = view.getUint32(e + 4, le);
      if (!TYPE_SIZE[type]) continue;
      const bytesType = type === 1 || type === 2 || type === 6 || type === 7;
      if (!bytesType && (n > MAX_NUMBERS || !(gpsIfd ? tag <= 0x1F : TAGS[tag] || POINTERS.has(tag)))) continue;
      const size = TYPE_SIZE[type] * n;
      const at = size <= 4 ? e + 8 : view.getUint32(e + 8, le);
      const v = value(type, n, at);
      if (v !== undefined) map.set(tag, { type, value: v });
    }
    return map;
  };

  const ifd0 = readIfd(view.getUint32(4, le));
  const ptr = (map, tag) => map.get(tag)?.value?.[0];
  const exif = readIfd(ptr(ifd0, 0x8769));
  const gps = readIfd(ptr(ifd0, 0x8825), true);
  return { ifd0, exif, gps, littleEndian: le };
}

/** A rational [numerator, denominator] as a number; NaN for anything else. */
const ratio = (r) => (Array.isArray(r) && r[1] ? r[0] / r[1] : NaN);
/** A rational or a plain number (some cameras store GPS values as whole numbers). */
const num = (r) => (Array.isArray(r) ? ratio(r) : typeof r === 'number' ? r : NaN);
/** The first number of a numeric tag; NaN for text and bytes. */
const firstNumber = (entry) => (entry && ![1, 2, 6, 7].includes(entry.type) ? num(entry.value?.[0]) : NaN);

function gpsAngle(entry, ref) {
  const v = entry?.value;
  if (!Array.isArray(v) || !v.length) return NaN;
  const [d, m = 0, s = 0] = v;
  const deg = num(d) + num(m) / 60 + num(s) / 3600;
  return /^[SW]/i.test(ref) ? -deg : deg;
}

const tagText = (entry) => (entry && (entry.type === 2 || entry.type === 1 || entry.type === 7) ? bytesToText(entry.value) : '');

function userComment(bytes, le) {
  if (bytes.length < 8) return bytesToText(bytes);
  const code = ascii(bytes, 0, 8).replace(/\0/g, '').trim().toUpperCase();
  const body = bytes.subarray(8);
  if (code === 'UNICODE') return (le ? utf16le : utf16be).decode(body).replace(/\0+$/g, '').trim();
  return bytesToText(code === '' || code === 'ASCII' || code === 'JIS' ? body : bytes);
}

const exifDate = (s) => String(s).replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');

function formatNumber(x, digits = 1) {
  if (!Number.isFinite(x)) return '';
  return String(Number(x.toFixed(digits)));
}

/** Readable fields, the position and the date from a readTiff() result. */
export function describeTiff(tiff) {
  const fields = [];
  const out = { fields, gps: null, date: '', camera: '' };
  if (!tiff) return out;
  for (const map of [tiff.ifd0, tiff.exif]) {
    for (const [tag, entry] of map) {
      if (POINTERS.has(tag)) continue;
      // One odd tag must not hide the rest of the file's information.
      try {
        const first = entry.value?.[0];
        let text = '';
        if (XP_TAGS.has(tag)) text = utf16le.decode(entry.value instanceof Uint8Array ? entry.value : new Uint8Array(entry.value)).replace(/\0+$/g, '').trim();
        else if (tag === 0x9286) text = userComment(entry.value, tiff.littleEndian);
        else if (tag === 0x829A && entry.type === 5) {
          const [n, d] = Array.isArray(first) ? first : [0, 0];
          text = n && d ? (n < d ? `1/${Math.round(d / n)} s` : `${formatNumber(n / d)} s`) : '';
        } else if (tag === 0x829D && entry.type === 5) text = Number.isFinite(ratio(first)) ? `f/${formatNumber(ratio(first))}` : '';
        else if (tag === 0x920A && entry.type === 5) text = Number.isFinite(ratio(first)) ? `${formatNumber(ratio(first))} mm` : '';
        else if (tag === 0x8827) text = typeof first === 'number' ? String(first) : '';
        else if (entry.type === 2) text = tagText(entry);
        else continue;
        if (!text) continue;
        if (DATE_TAGS.has(tag)) text = exifDate(text);
        const label = TAGS[tag] || `EXIF tag 0x${tag.toString(16).toUpperCase().padStart(4, '0')}`;
        fields.push({ label, value: text, tag });
      } catch {
        // Skip this tag.
      }
    }
  }
  const make = fields.find((f) => f.tag === 0x010F)?.value || '';
  const model = fields.find((f) => f.tag === 0x0110)?.value || '';
  out.camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : [make, model].filter(Boolean).join(' ');
  out.date = (fields.find((f) => f.tag === 0x9003) || fields.find((f) => f.tag === 0x9004) || fields.find((f) => f.tag === 0x0132))?.value || '';

  const g = tiff.gps;
  if (g?.size) {
    try {
      const latRef = tagText(g.get(1));
      const lonRef = tagText(g.get(3));
      const lat = gpsAngle(g.get(2), latRef);
      const lon = gpsAngle(g.get(4), lonRef);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        out.gps = { lat, lon };
        const extra = [];
        try {
          const a = firstNumber(g.get(6)) * (g.get(5)?.value?.[0] === 1 ? -1 : 1);
          if (Number.isFinite(a)) { out.gps.alt = a; extra.push({ label: 'Altitude', value: `${formatNumber(a)} m` }); }
        } catch { /* no altitude */ }
        try {
          const dir = firstNumber(g.get(0x11));
          if (Number.isFinite(dir)) extra.push({ label: 'Camera direction', value: `${formatNumber(dir)}°` });
        } catch { /* no direction */ }
        try {
          const day = tagText(g.get(0x1D));
          const time = g.get(7)?.value;
          const parts = Array.isArray(time) && time.length === 3 ? time.map(num) : [];
          const hms = parts.length && parts.every(Number.isFinite) ? parts.map((x) => String(Math.floor(x)).padStart(2, '0')).join(':') : '';
          if (day || hms) extra.push({ label: 'GPS time (UTC)', value: [exifDate(day), hms].filter(Boolean).join(' ') });
        } catch { /* no time */ }
        fields.push(...extra);
      }
    } catch {
      out.gps = null;
    }
  }
  return out;
}

// ---------- XMP ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** The values in an XMP packet as [name, value] pairs (attributes and element text). */
export function xmpFields(xml) {
  const out = [];
  const stack = [];
  const skipAttr = /^(xmlns(:|$)|rdf:|xml:|x:xmptk|stEvt:|stRef:)/;
  const nameOf = () => {
    for (let i = stack.length - 1; i >= 0; i -= 1) if (!/^(rdf|x):/.test(stack[i])) return stack[i];
    return '';
  };
  const re = /<(\/?)([\w.-]+(?::[\w.-]+)?)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of String(xml).matchAll(re)) {
    if (m[5] !== undefined) {
      const v = decodeEntities(m[5]).trim();
      const name = nameOf();
      if (v && name) out.push([name, v]);
      continue;
    }
    const [, close, name, attrs, self] = m;
    if (close) {
      const at = stack.lastIndexOf(name);
      if (at >= 0) stack.length = at;
      continue;
    }
    for (const a of attrs.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const v = decodeEntities(a[2] ?? a[3] ?? '').trim();
      if (v && !skipAttr.test(a[1])) out.push([a[1], v]);
    }
    if (!self) stack.push(name);
  }
  return out.slice(0, 500);
}

/** XMP writes GPS as "59,51.787N" or "59,51,47.2N". */
export function parseXmpAngle(s) {
  const m = String(s).trim().match(/^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?([NSEW])$/i);
  if (!m) return NaN;
  const deg = Number(m[1]) + Number(m[2]) / 60 + Number(m[3] || 0) / 3600;
  return /[SW]/i.test(m[4]) ? -deg : deg;
}

// ---------- Readable text anywhere in the file ----------

/**
 * Runs of readable characters (ASCII and UTF-8 letters such as å ä ö) of at least
 * minLength characters that look like text rather than picture data.
 * A run keeps at most maxRun characters (the rest of a very long run is skipped) and
 * at most maxTotal characters are collected in all. Returns [{ offset, text }].
 */
export function findStrings(bytes, { minLength = 8, max = 400, maxRun = 2000, maxTotal = 200000 } = {}) {
  const out = [];
  const seen = new Set();
  let total = 0;
  let start = -1;
  let chars = [];
  const flush = () => {
    if (chars.length >= minLength) {
      const text = chars.join('').trim();
      const solid = text.replace(/\s/g, '');
      const good = (solid.match(/[A-Za-z0-9À-ɏ]/g) || []).length;
      const letters = (solid.match(/[A-Za-zÀ-ɏ]/g) || []).length;
      // Runs of consecutive characters ("456789:CDEFGHIJ…") are the standard JPEG Huffman tables, not text.
      let steps = 0;
      for (let k = 1; k < text.length; k += 1) if (text.charCodeAt(k) - text.charCodeAt(k - 1) === 1) steps += 1;
      const sequence = steps / (text.length - 1) > 0.6;
      if (text.length >= minLength && good >= 4 && letters >= 2 && good / solid.length >= 0.6 && !sequence && !seen.has(text)) {
        seen.add(text);
        if (out.length < max) { out.push({ offset: start, text }); total += text.length; }
      }
    }
    chars = [];
    start = -1;
  };
  const add = (i, ch) => {
    if (start < 0) start = i;
    if (chars.length < maxRun) chars.push(ch);
  };
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if ((b >= 0x20 && b < 0x7F) || b === 9) add(i, String.fromCharCode(b));
    else if ((b & 0xE0) === 0xC0 && i + 1 < bytes.length && (bytes[i + 1] & 0xC0) === 0x80) {
      const cp = ((b & 0x1F) << 6) | (bytes[i + 1] & 0x3F);
      if (cp >= 0xC0 && cp <= 0x24F) {
        add(i, String.fromCharCode(cp));
        i += 1;
      } else flush();
    } else flush();
    if (out.length >= max || total >= maxTotal) return out;
  }
  flush();
  return out;
}

/** What appended data looks like, from its first bytes. */
export function sniffData(bytes) {
  const head = ascii(bytes, 0, Math.min(8, bytes.length));
  if (head.startsWith('PK\x03\x04')) return 'a zip file';
  if (head.startsWith('%PDF')) return 'a PDF file';
  if (head.startsWith('Rar!')) return 'a RAR file';
  if (head.startsWith('7z\xBC\xAF')) return 'a 7z file';
  if (bytes[0] === 0xFF && bytes[1] === 0xD8) return 'another JPEG picture';
  if (head.startsWith('\x89PNG')) return 'another PNG picture';
  if (head.startsWith('GIF8')) return 'a GIF picture';
  if (head.startsWith('ID3') || (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0)) return 'MP3 audio';
  if (head.startsWith('RIFF')) return 'a RIFF file (WAV or WebP)';
  if (head.startsWith('OggS')) return 'Ogg audio';
  const sample = bytes.subarray(0, 512);
  const printable = sample.filter((b) => (b >= 0x20 && b < 0x7F) || b === 9 || b === 10 || b === 13).length;
  if (sample.length && printable / sample.length > 0.9) return 'text';
  return '';
}

// ---------- File formats ----------

function jpegParts(bytes, out) {
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xFF) { i += 1; continue; }
    const marker = bytes[i + 1];
    if (marker === 0xFF) { i += 1; continue; }
    if (marker === 0xD9) { out.end = i + 2; return; }
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return;
    const body = bytes.subarray(i + 4, Math.min(bytes.length, i + 2 + len));
    if (marker === 0xE1 && ascii(body, 0, 6) === 'Exif\0\0') out.tiffs.push(body.subarray(6));
    // Multi-Picture Format: phones store a second picture (depth map, preview) after the first.
    else if (marker === 0xE2 && ascii(body, 0, 4) === 'MPF\0') out.mpf = true;
    else if (marker === 0xE1 && ascii(body, 0, 29) === 'http://ns.adobe.com/xap/1.0/\0') out.xmp.push(bytesToText(body.subarray(29)));
    else if (marker === 0xFE) out.comments.push(bytesToText(body));
    else if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker) && body.length >= 5) {
      out.height = (body[1] << 8) | body[2];
      out.width = (body[3] << 8) | body[4];
    }
    i += 2 + len;
    if (marker === 0xDA) {
      // Entropy-coded data: runs until a marker that is not a stuffed 0xFF00 or a restart marker.
      while (i + 1 < bytes.length && !(bytes[i] === 0xFF && bytes[i + 1] !== 0 && !(bytes[i + 1] >= 0xD0 && bytes[i + 1] <= 0xD7))) i += 1;
    }
  }
}

/**
 * Unpack compressed PNG text, reading at most `limit` bytes: a tiny chunk can unpack
 * to gigabytes, so the stream is read piece by piece and cancelled at the limit.
 */
async function inflate(data, format, limit = MAX_INFLATE) {
  if (typeof DecompressionStream === 'undefined' || limit <= 0) return null;
  let reader = null;
  try {
    reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    const parts = [];
    let n = 0;
    while (n < limit) {
      const { done, value } = await reader.read();
      if (done) { reader = null; break; }
      parts.push(value);
      n += value.length;
    }
    reader?.cancel().catch(() => {});
    const buf = new Uint8Array(Math.min(n, limit));
    let at = 0;
    for (const p of parts) {
      if (at >= buf.length) break;
      const piece = p.subarray(0, buf.length - at);
      buf.set(piece, at);
      at += piece.length;
    }
    return buf;
  } catch {
    reader?.cancel().catch(() => {});
    return null;
  }
}

async function pngParts(bytes, out) {
  let budget = MAX_INFLATE_TOTAL;
  const unpack = async (data) => {
    const raw = await inflate(data, 'deflate', Math.min(MAX_INFLATE, budget));
    if (raw) budget -= raw.length;
    return raw;
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 8;
  while (i + 12 <= bytes.length) {
    const len = view.getUint32(i);
    const type = ascii(bytes, i + 4, 4);
    const body = bytes.subarray(i + 8, Math.min(bytes.length, i + 8 + len));
    if (type === 'IHDR' && body.length >= 8) { out.width = view.getUint32(i + 8); out.height = view.getUint32(i + 12); }
    else if (type === 'tEXt') {
      const z = body.indexOf(0);
      const key = latin1.decode(body.subarray(0, z < 0 ? body.length : z));
      const text = z < 0 ? '' : latin1.decode(body.subarray(z + 1)).slice(0, MAX_TEXT);
      if (key === 'XML:com.adobe.xmp') out.xmp.push(text); else out.texts.push({ label: key, value: text });
    } else if (type === 'zTXt') {
      const z = body.indexOf(0);
      if (z > 0) {
        const raw = await unpack(body.subarray(z + 2));
        out.texts.push({ label: latin1.decode(body.subarray(0, z)), value: raw ? latin1.decode(raw).slice(0, MAX_TEXT) : '(compressed text that could not be read)' });
      }
    } else if (type === 'iTXt') {
      const z = body.indexOf(0);
      if (z > 0 && z + 3 <= body.length) {
        const key = latin1.decode(body.subarray(0, z));
        const compressed = body[z + 1] === 1;
        const langEnd = body.indexOf(0, z + 3);
        const transEnd = langEnd < 0 ? -1 : body.indexOf(0, langEnd + 1);
        if (transEnd >= 0) {
          let data = body.subarray(transEnd + 1);
          if (compressed) data = (await unpack(data)) || new Uint8Array();
          const text = utf8.decode(data).slice(0, MAX_TEXT);
          if (key === 'XML:com.adobe.xmp') out.xmp.push(text); else out.texts.push({ label: key, value: text });
        }
      }
    } else if (type === 'eXIf') out.tiffs.push(body);
    else if (type === 'IEND') { out.end = i + 12 + len; return; }
    i += 12 + len;
  }
}

function webpParts(bytes, out) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  out.end = Math.min(bytes.length, view.getUint32(4, true) + 8);
  let i = 12;
  while (i + 8 <= out.end) {
    const type = ascii(bytes, i, 4);
    const len = view.getUint32(i + 4, true);
    const body = bytes.subarray(i + 8, Math.min(bytes.length, i + 8 + len));
    if (type === 'VP8X' && body.length >= 10) {
      out.width = 1 + (body[4] | (body[5] << 8) | (body[6] << 16));
      out.height = 1 + (body[7] | (body[8] << 8) | (body[9] << 16));
    } else if (type === 'VP8 ' && body.length >= 10 && !out.width) {
      out.width = (body[6] | (body[7] << 8)) & 0x3FFF;
      out.height = (body[8] | (body[9] << 8)) & 0x3FFF;
    } else if (type === 'VP8L' && body.length >= 5 && !out.width) {
      const b = body[1] | (body[2] << 8) | (body[3] << 16) | (body[4] << 24);
      out.width = (b & 0x3FFF) + 1;
      out.height = ((b >> 14) & 0x3FFF) + 1;
    } else if (type === 'EXIF') out.tiffs.push(ascii(body, 0, 6) === 'Exif\0\0' ? body.subarray(6) : body);
    else if (type === 'XMP ') out.xmp.push(bytesToText(body));
    i += 8 + len + (len & 1);
  }
}

function gifParts(bytes, out) {
  out.width = bytes[6] | (bytes[7] << 8);
  out.height = bytes[8] | (bytes[9] << 8);
  let i = 13;
  if (bytes[10] & 0x80) i += 3 * (2 << (bytes[10] & 7));
  const subBlocks = () => {
    const parts = [];
    while (i < bytes.length && bytes[i] !== 0) { parts.push(bytes.subarray(i + 1, i + 1 + bytes[i])); i += 1 + bytes[i]; }
    i += 1;
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  };
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0x3B) { out.end = i + 1; return; }
    if (b === 0x21) {
      const label = bytes[i + 1];
      i += 2;
      if (label === 0xFE) out.comments.push(bytesToText(subBlocks()));
      else if (label === 0x01) { i += 1 + bytes[i]; out.texts.push({ label: 'GIF text', value: bytesToText(subBlocks()) }); }
      else subBlocks();
    } else if (b === 0x2C) {
      const packed = bytes[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * (2 << (packed & 7));
      i += 1; // LZW code size
      subBlocks();
    } else return;
  }
}

/**
 * Everything readable about a picture file. Returns
 * { format, width, height, fields: [{label, value}], gps, date, camera, comments, xmp, xmpFields,
 *   texts: [{label, value}], trailing: { offset, length, kind, camera? } | null, strings: [{offset, text}],
 *   stringsSkipped (true when the file was too large to search for text) }.
 */
export async function readImageInfo(bytes, { minLength = 8 } = {}) {
  const out = { format: 'unknown', width: 0, height: 0, tiffs: [], xmp: [], comments: [], texts: [], end: 0 };
  const head = ascii(bytes, 0, Math.min(12, bytes.length));
  try {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) { out.format = 'JPEG'; jpegParts(bytes, out); }
    else if (head.startsWith('\x89PNG\r\n\x1A\n')) { out.format = 'PNG'; await pngParts(bytes, out); }
    else if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') { out.format = 'WebP'; webpParts(bytes, out); }
    else if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) { out.format = 'GIF'; gifParts(bytes, out); }
  } catch {
    // A damaged file: show what was read so far.
  }
  const fields = [];
  let gps = null; let date = ''; let camera = '';
  for (const t of out.tiffs) {
    try {
      const d = describeTiff(readTiff(t));
      fields.push(...d.fields);
      gps = gps || d.gps; date = date || d.date; camera = camera || d.camera;
    } catch {
      // A damaged EXIF block: the other blocks and the rest of the file still count.
    }
  }
  const xmp = out.xmp.filter(Boolean).join('\n');
  const xf = xmp ? xmpFields(xmp) : [];
  if (!gps) {
    const lat = parseXmpAngle(xf.find(([k]) => /GPSLatitude$/.test(k))?.[1] || '');
    const lon = parseXmpAngle(xf.find(([k]) => /GPSLongitude$/.test(k))?.[1] || '');
    if (Number.isFinite(lat) && Number.isFinite(lon)) gps = { lat, lon };
  }
  if (!date) date = exifDate(xf.find(([k]) => /(DateTimeOriginal|DateCreated|CreateDate)$/.test(k))?.[1] || '');
  let trailing = null;
  if (out.end && out.end < bytes.length) {
    const rest = bytes.subarray(out.end);
    // A few padding bytes after the end are common and mean nothing.
    if (rest.some((b) => b !== 0 && b !== 0xFF && b !== 0x0A && b !== 0x0D && b !== 0x20)) {
      trailing = { offset: out.end, length: rest.length, kind: sniffData(rest) };
      // A phone photo with an MPF block: the extra JPEG is the camera's own second picture.
      if (out.mpf && trailing.kind === 'another JPEG picture') { trailing.kind = 'a second picture made by the camera'; trailing.camera = true; }
    }
  }
  const scan = bytes.length <= MAX_SCAN_BYTES;
  return {
    format: out.format, width: out.width, height: out.height, fields, gps, date, camera,
    comments: out.comments.filter(Boolean), xmp, xmpFields: xf, texts: out.texts.filter((x) => x.value),
    trailing, strings: scan ? findStrings(bytes, { minLength }) : [], stringsSkipped: !scan,
  };
}
