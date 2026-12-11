// Field notes export (F-019): a drafts file for geocaching.com ("Upload drafts"),
// in the format Garmin units write (geocache_visits.txt):
//   GC12345,2026-12-11T09:41Z,Found it,"Log text"
// One line per log, UTC time to the minute, UTF-16 little-endian with a byte order mark.
// Each export holds new logs and logs changed since the last export (decision 2026-12-08);
// a Needs maintenance tick adds its own line (decision 2026-12-11).

export const LOG_TYPES = ['found', 'dnf', 'note'];

/** The log type name geocaching.com expects. Events are attended, webcams photographed. */
export function logTypeName(type, cacheType = '') {
  if (type === 'found') {
    if (/event|mega|giga|cito|celebration|block party/i.test(cacheType)) return 'Attended';
    if (/webcam/i.test(cacheType)) return 'Webcam Photo Taken';
    return 'Found it';
  }
  if (type === 'dnf') return "Didn't find it";
  if (type === 'note') return 'Write note';
  if (type === 'nm') return 'Needs Maintenance';
  return null;
}

/** UTC time to the minute: 2026-12-11T09:41Z. */
export function formatLogTime(ms) {
  const d = new Date(Number(ms) || Date.now());
  return `${d.toISOString().slice(0, 16)}Z`;
}

/**
 * The log text, safe inside the file's quotes: double quotes become single ones and
 * line breaks become spaces (as other apps do; the drafts can be edited on the site).
 */
export function cleanLogText(text) {
  return String(text || '').replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 4000);
}

/**
 * The lines one cache's mark gives: [{ code, kind, type, at, text }]. The cache type
 * (for "Attended" at events) comes from the import, else from what the mark kept.
 * foundOnline: geocaching.com already shows the cache as found, so no Found it line.
 */
export function logsFor(mark, cacheType = '', { foundOnline = false } = {}) {
  if (!mark || !/^GC[0-9A-Z]+$/.test(mark.code || '')) return [];
  const type = cacheType || mark.cacheType || '';
  const out = [];
  if (LOG_TYPES.includes(mark.logType) && !(foundOnline && mark.logType === 'found')) {
    out.push({ code: mark.code, kind: mark.logType, type: logTypeName(mark.logType, type), at: mark.logAt || mark.statusAt || mark.updatedAt || Date.now(), text: cleanLogText(mark.note) });
  }
  if (mark.nm) out.push({ code: mark.code, kind: 'nm', type: logTypeName('nm'), at: mark.nmAt || mark.logAt || mark.updatedAt || Date.now(), text: cleanLogText(mark.nmText) });
  return out;
}

/** What the export of one mark depends on: when it changes, the logs are "changed". */
export function logSignature(mark, cacheType = '', opts = {}) {
  return logsFor(mark, cacheType, opts).map((l) => `${l.kind}|${l.at}|${l.text}`).join('\n');
}

/**
 * Pick the marks to export. marks: [{ mark, cacheType }].
 * Returns { fresh, changed, unchanged } (lists of the same objects); with all=true
 * the unchanged ones are exported too (still reported as unchanged).
 */
export function pickForExport(marks) {
  const fresh = [];
  const changed = [];
  const unchanged = [];
  for (const item of marks) {
    const sig = logSignature(item.mark, item.cacheType, item);
    if (!sig) continue;
    if (!item.mark.exportedSig) fresh.push(item);
    else if (item.mark.exportedSig !== sig) changed.push(item);
    else unchanged.push(item);
  }
  return { fresh, changed, unchanged };
}

/** The file's text: one line per log, oldest first. */
export function buildFieldNotes(items) {
  const logs = items.flatMap((item) => logsFor(item.mark, item.cacheType, item));
  logs.sort((a, b) => a.at - b.at || a.code.localeCompare(b.code));
  return logs.map((l) => `${l.code},${formatLogTime(l.at)},${l.type},"${l.text}"`).join('\r\n') + (logs.length ? '\r\n' : '');
}

/** UTF-16 little-endian bytes with a byte order mark, as Garmin units write the file. */
export function encodeUtf16le(text) {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xff; bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i); // code units: characters outside the BMP stay surrogate pairs
    bytes[2 + i * 2] = c & 0xff;
    bytes[3 + i * 2] = c >> 8;
  }
  return bytes;
}
