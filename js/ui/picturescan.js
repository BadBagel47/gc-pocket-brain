// Listing pictures for the hidden-clue search (F-038): fetch a picture through the owner's
// e-mail Worker (only on a tap, only with the key), keep it on the device, and check it with
// the image tools' own readers – EXIF and other text in the file (GPS, comments, XMP), data
// glued on after the picture, text in the lowest bits, and QR codes and barcodes.

import { readImageInfo } from '../lib/exif.js';
import { lsbText } from '../lib/imagefx.js';
import { formatDMM, parseCoordinate } from '../lib/coords.js';
import { fetchListingPicture } from '../lib/pqapi.js';
import { getPicture, savePicture } from '../lib/store.js';
import { getPqKey } from '../settings.js';
import { readPicture, paint, formatBytes, setPendingPicture } from './mediabase.js';
import { detectCodes } from './imagetools.js';
import { t } from '../i18n.js';

export const MAX_PICTURES = 30; // per cache (decision Q19)

/** The listing's pictures, each address once, at most MAX_PICTURES: [{ url, name }]. */
export function picturesOf(images) {
  const seen = new Set();
  const out = [];
  for (const img of images) {
    if (!img?.url || seen.has(img.url)) continue;
    seen.add(img.url);
    let file = '';
    try { file = decodeURIComponent(new URL(img.url).pathname.split('/').pop() || ''); } catch { /* keep empty */ }
    out.push({ url: img.url, name: (img.alt || file || t('Picture {n}', { n: out.length + 1 })).slice(0, 80) });
    if (out.length >= MAX_PICTURES) break;
  }
  return out;
}

/**
 * The kept copy of a picture, or a fresh one from the Worker. A fresh one is kept only when
 * keep is true – only for the listing's first MAX_PICTURES pictures (Q19); the store also
 * keeps at most MAX_PICTURES per cache. Returns { blob, type, stored } – stored is true when
 * no network was needed. Throws ApiError.
 */
export async function loadPicture(code, pic, { keep = true } = {}) {
  const kept = await getPicture(code, pic.url).catch(() => null);
  if (kept?.blob) return { blob: kept.blob, type: kept.type, stored: true };
  const blob = await fetchListingPicture(getPqKey(), pic.url);
  if (keep) await savePicture({ code, url: pic.url, name: pic.name, type: blob.type, blob }, { maxPerCache: MAX_PICTURES }).catch(() => {});
  return { blob, type: blob.type, stored: false };
}

/** Open a picture in an image tool ('exif', 'imagelayers' or 'qrscan'); back returns to the cache. */
export function openInImageTools(blob, name, tool = 'exif', back = '') {
  const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '').slice(0, 5);
  const file = new File([blob], /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.${ext}`, { type: blob.type });
  setPendingPicture(file, back ? `${tool}?_from=${encodeURIComponent(back)}` : tool);
}

// Comments that picture programs write by themselves: not clues.
const NOISE = /^(CREATOR: gd-jpeg|Created with (GIMP|The GIMP)|Optimized by|File source:|LEAD Technologies|Intel\(R\) JPEG|AppleMark|Compressed by|Processed By eBay|Ducky|Adobe ImageReady)/i;
const FREE_TAGS = new Set([0x010E, 0x013B, 0x8298, 0x9286, 0x9C9B, 0x9C9C, 0x9C9D, 0x9C9E, 0x9C9F, 0xA430]);
const XMP_KEYS = /(description|title|subject|comment|creator|rights|keywords?|headline|instructions|caption|label|artist|copyright|credit|source|location|city|sublocation)$/i;
const XMP_SKIP = /^(xmp\.(i|d)id:|uuid:|adobe:docid:)/i;
const TEXT_SKIP = /^(Software|Creation Time|date:|exif:|Raw profile|XML:com\.adobe|icc|signature|Comment$)/i;
const MAX_TEXT = 1000;
const MAX_FINDINGS = 12;

const cut = (s) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s);

/** A coordinate in a code's text (geo: link or written coordinate), or null. */
function pointIn(text) {
  const geo = String(text).match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
  if (geo) {
    const lat = Number(geo[1]);
    const lon = Number(geo[2]);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  }
  if (text.length > 60 || !/[NSEW°]|\d+\.\d+.*\d+\.\d+/i.test(text)) return null;
  return parseCoordinate(text);
}

/**
 * What a picture holds that may be a clue: [{ what, detail, text, tool, point? }].
 * what is an English label (translated where shown), detail an untranslated name (an EXIF
 * or XMP field), tool the image tool that shows it best.
 */
export async function examinePicture(blob) {
  const found = [];
  const add = (f) => { if (found.length < MAX_FINDINGS && f.text && !found.some((x) => x.text === f.text)) found.push({ detail: '', tool: 'exif', ...f, text: cut(String(f.text).trim()) }); };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let info = null;
  try { info = await readImageInfo(bytes, { minLength: 8 }); } catch { info = null; }
  if (info) {
    if (info.gps) add({ what: 'GPS position in the picture', text: formatDMM(info.gps), point: info.gps });
    for (const c of info.comments) if (!NOISE.test(c)) add({ what: 'Comment in the picture', text: c });
    for (const f of info.fields) {
      if (FREE_TAGS.has(f.tag) || /^EXIF tag/.test(f.label)) add({ what: 'Text in the picture details (EXIF)', detail: f.label.startsWith('EXIF tag') ? f.label.replace('EXIF tag', t('EXIF tag')) : t(f.label), text: f.value });
    }
    for (const x of info.texts) if (!TEXT_SKIP.test(x.label) && !NOISE.test(x.value) && x.value !== '(compressed text that could not be read)') add({ what: 'Text in the picture file', detail: x.label, text: x.value });
    for (const x of info.texts) if (/^Comment$/i.test(x.label) && !NOISE.test(x.value)) add({ what: 'Comment in the picture', text: x.value });
    for (const [k, v] of info.xmpFields) if (XMP_KEYS.test(k) && !XMP_SKIP.test(v)) add({ what: 'Text in the picture details (XMP)', detail: k, text: v });
    if (info.trailing && !info.trailing.camera) {
      const after = info.strings.filter((s) => s.offset >= info.trailing.offset).map((s) => s.text).join(' ');
      add({
        what: 'Data after the end of the picture',
        detail: `${formatBytes(info.trailing.length)}${info.trailing.kind ? ` · ${t(info.trailing.kind)}` : ''}`,
        text: after || t('{size} of data that is not text', { size: formatBytes(info.trailing.length) }),
      });
    }
  }
  // The pixels: text in the lowest bits, QR codes and barcodes.
  let pic = null;
  try { pic = await readPicture(blob); } catch { pic = null; }
  if (pic) {
    for (const ch of ['rgb', 'r', 'g', 'b']) {
      const text = lsbText(pic.img, { channels: ch, bit: 0 });
      if (text) { add({ what: 'Text in the lowest bits', text, tool: 'imagelayers' }); break; }
    }
    try {
      const full = document.createElement('canvas');
      paint(full, pic.img);
      const side = Math.max(full.width, full.height);
      const scaled = (max) => {
        const s = Math.min(1, max / side);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(full.width * s));
        c.height = Math.max(1, Math.round(full.height * s));
        c.getContext('2d', { willReadFrequently: true }).drawImage(full, 0, 0, c.width, c.height);
        return c;
      };
      let codes = await detectCodes(scaled(1200));
      if (!codes.length && side > 1200) codes = await detectCodes(scaled(2400));
      for (const c of codes) {
        const point = c.format === 'QR code' ? pointIn(c.text) : null;
        add({ what: c.format === 'QR code' ? 'QR code' : 'Barcode', detail: c.format === 'QR code' ? '' : c.format, text: c.text, tool: 'qrscan', ...(point ? { point } : {}) });
      }
    } catch { /* no codes read */ }
  }
  return found;
}
