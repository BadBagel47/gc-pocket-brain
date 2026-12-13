// Reading incoming mail for the Pocket Query address (F-020): the DKIM result from the
// receiving server's Authentication-Results header, a small MIME parser (headers,
// multipart, base64 and quoted-printable) and the test for a Pocket Query.
// No dependencies; works on bytes, unit-tested with Node (tests/unit/worker.test.mjs).

/**
 * Bytes as a "binary string" (one character per byte), so string search works on any mail.
 * (TextDecoder('latin1') is really windows-1252 and would change bytes 0x80–0x9F.)
 */
export function bytesToBinary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return s;
}

/** A binary string back to bytes. */
export function binaryToBytes(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

// ---------- Authentication-Results (RFC 8601) ----------

/** Remove (comments), which may nest, outside "quoted strings". */
function stripComments(s) {
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) {
      if (depth === 0) out += c;
      if (c === '\\' && i + 1 < s.length) { if (depth === 0) out += s[i + 1]; i += 1; } else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"' && depth === 0) { quoted = true; out += c; continue; }
    if (c === '(') { depth += 1; continue; }
    if (c === ')' && depth > 0) { depth -= 1; if (depth === 0) out += ' '; continue; }
    if (depth === 0) out += c;
  }
  return out;
}

/** Split on a separator character outside "quoted strings". */
function splitOutsideQuotes(s, sep) {
  const parts = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted && c === '\\' && i + 1 < s.length) { cur += c + s[i + 1]; i += 1; continue; }
    if (c === '"') quoted = !quoted;
    if (!quoted && (sep === ' ' ? /\s/.test(c) : c === sep)) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const unquote = (v) => (v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v);

/**
 * Parse one Authentication-Results header value:
 * { authservId, results: [{ method, result, props: { 'header.d': 'geocaching.com', … } }] }.
 */
export function parseAuthResults(value) {
  const parts = splitOutsideQuotes(stripComments(String(value || '').replace(/\r?\n[ \t]+/g, ' ')), ';');
  const head = splitOutsideQuotes(parts.shift() || '', ' ');
  const out = { authservId: (head[0] || '').toLowerCase(), results: [] };
  for (const part of parts) {
    const tokens = splitOutsideQuotes(part, ' ');
    const first = tokens.shift() || '';
    const eq = first.indexOf('=');
    if (eq < 1) continue; // e.g. "none"
    const method = first.slice(0, eq).toLowerCase().replace(/\/\d+$/, '');
    const result = unquote(first.slice(eq + 1)).toLowerCase();
    const props = {};
    for (const tok of tokens) {
      const i = tok.indexOf('=');
      if (i < 1) continue;
      const key = tok.slice(0, i).toLowerCase();
      if (!(key in props)) props[key] = unquote(tok.slice(i + 1));
    }
    out.results.push({ method, result, props });
  }
  return out;
}

/**
 * True for geocaching.com itself or a subdomain of it ("mail.geocaching.com"), and
 * nothing else: "evilgeocaching.com" and "geocaching.com.evil.example" are refused.
 */
export function isGeocachingDomain(domain) {
  const d = String(domain || '').trim().toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]+$/.test(d) || d.includes('..')) return false;
  return d === 'geocaching.com' || d.endsWith('.geocaching.com');
}

/** True when the header holds dkim=pass with header.d = geocaching.com or one of its subdomains. */
export function dkimPassForGeocaching(parsed) {
  return parsed.results.some((r) => r.method === 'dkim' && r.result === 'pass' && isGeocachingDomain(r.props['header.d']));
}

// ---------- Headers and MIME ----------

/** Split a message (binary string) into its header block and body. */
export function splitHeaderBody(s) {
  const empty = /^\r?\n/.exec(s); // no headers at all
  if (empty) return { header: '', body: s.slice(empty[0].length) };
  const m = /\r?\n\r?\n/.exec(s);
  if (!m) return { header: s, body: '' };
  return { header: s.slice(0, m.index), body: s.slice(m.index + m[0].length) };
}

/** Header lines in order, unfolded: [[lowercase name, value]]. */
export function parseHeaders(header) {
  const out = [];
  for (const line of header.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) { out[out.length - 1][1] += ` ${line.trim()}`; continue; }
    const i = line.indexOf(':');
    if (i < 1) continue;
    out.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
  }
  return out;
}

const headerValue = (headers, name) => headers.find(([n]) => n === name)?.[1] ?? '';

/** "text/plain; charset=utf-8; name=\"a.zip\"" → { value: 'text/plain', params: { charset, name } }. */
export function parseParams(value) {
  const parts = splitOutsideQuotes(String(value || ''), ';');
  const out = { value: (parts.shift() || '').toLowerCase(), params: {} };
  const continued = {};
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i < 1) continue;
    const key = p.slice(0, i).trim().toLowerCase();
    const val = unquote(p.slice(i + 1).trim());
    // RFC 2231: filename*=utf-8''a%20b.zip, or continuations filename*0*=…, filename*1*=…
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(key);
    if (m) {
      (continued[m[1]] ||= []).push({ n: Number(m[2] || 0), val, enc: Boolean(m[3]) || (!m[2] && key.endsWith('*')) });
      continue;
    }
    out.params[key] = val;
  }
  for (const [key, pieces] of Object.entries(continued)) {
    pieces.sort((a, b) => a.n - b.n);
    let charset = 'utf-8';
    const text = pieces.map((p, idx) => {
      let v = p.val;
      if (p.enc) {
        if (idx === 0) {
          const q = /^([^']*)'[^']*'(.*)$/.exec(v);
          if (q) { charset = q[1] || 'utf-8'; v = q[2]; }
        }
        return v.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      }
      return v;
    }).join('');
    out.params[key] = decodeCharset(binaryToBytes(text), charset);
  }
  return out;
}

function decodeCharset(bytes, charset) {
  try { return new TextDecoder(String(charset || 'utf-8').toLowerCase()).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

/** RFC 2047 encoded words in a header ("=?utf-8?Q?Pocket_Query?=") as text. */
export function decodeEncodedWords(value) {
  return String(value || '')
    .replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?[^?\s]*\?=)/gi, '$1')
    .replace(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi, (whole, charset, enc, text) => {
      try {
        const bin = enc.toLowerCase() === 'b'
          ? bytesToBinary(decodeBase64(text))
          : text.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
        return decodeCharset(binaryToBytes(bin), charset.replace(/\*.*$/, ''));
      } catch {
        return whole;
      }
    });
}

const B64 = new Int16Array(256).fill(-1);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
B64['-'.charCodeAt(0)] = 62;
B64['_'.charCodeAt(0)] = 63;

/** Base64 (whitespace and line breaks allowed) as bytes. Characters outside the alphabet are skipped. */
export function decodeBase64(s) {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) + 3);
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c === 61) break; // "=" padding: the end
    const v = c < 256 ? B64[c] : -1;
    if (v < 0) continue;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[n] = (acc >> bits) & 0xff; n += 1; }
  }
  return out.subarray(0, n);
}

/** Quoted-printable body as a binary string. */
export function decodeQuotedPrintable(s) {
  return s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

const MAX_PARTS = 60;
const MAX_DEPTH = 6;

/**
 * The leaf parts of a message (binary string): [{ type, filename, bytes(), text() }].
 * Multipart bodies are split on their boundary; nested multiparts are followed.
 */
export function mimeParts(raw) {
  const parts = [];
  const walk = (s, depth, inheritedType = 'text/plain') => {
    if (parts.length >= MAX_PARTS) return;
    const { header, body } = splitHeaderBody(s);
    const headers = parseHeaders(header);
    const ct = parseParams(headerValue(headers, 'content-type') || inheritedType);
    if (ct.value.startsWith('multipart/') && ct.params.boundary && depth < MAX_DEPTH) {
      const delim = `--${ct.params.boundary}`;
      const pieces = body.split(new RegExp(`(?:^|\\r?\\n)${delim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*(?=\\r?\\n|$)`));
      // split() with a capture group gives [preamble, end?, part, end?, part, …]
      for (let i = 2; i < pieces.length; i += 2) {
        if (pieces[i - 1] === '--') break; // the closing delimiter: the rest is epilogue
        const piece = pieces[i].replace(/^\r?\n/, '');
        walk(piece, depth + 1, ct.value === 'multipart/digest' ? 'message/rfc822' : 'text/plain');
      }
      return;
    }
    const cd = parseParams(headerValue(headers, 'content-disposition'));
    const cte = headerValue(headers, 'content-transfer-encoding').toLowerCase();
    const filename = decodeEncodedWords(cd.params.filename || ct.params.name || '');
    let decoded = null;
    const binary = () => {
      if (decoded === null) {
        if (cte === 'base64') decoded = bytesToBinary(decodeBase64(body));
        else if (cte === 'quoted-printable') decoded = decodeQuotedPrintable(body);
        else decoded = body;
      }
      return decoded;
    };
    parts.push({
      type: ct.value || 'text/plain',
      filename: filename.slice(0, 200),
      disposition: cd.value,
      bytes: () => binaryToBytes(binary()),
      text: () => decodeCharset(binaryToBytes(binary()), ct.params.charset || 'utf-8'),
    });
  };
  walk(raw, 0);
  return parts;
}

// ---------- Zip files ----------

/** File names in a zip (from its central directory), or null when it is not a zip. */
export function zipNames(bytes) {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const names = [];
  for (let n = 0; n < Math.min(count, 1000); n += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) break;
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    names.push(bytesToBinary(bytes.subarray(at + 46, at + 46 + nameLen)));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// ---------- Pocket Queries ----------

const ZIP_TYPES = new Set(['application/zip', 'application/x-zip-compressed', 'application/x-zip', 'application/octet-stream']);
// geocaching.com's subject for a Pocket Query mail is "[GEO] Pocket Query: <name>".
const PQ_SUBJECT = /\bpocket\s*query\b/i;

/** The Pocket Query's name from the subject ("[GEO] Pocket Query: Uppsala" → "Uppsala"). */
export function pqName(subject, fallback = '') {
  const s = decodeEncodedWords(subject).replace(/\s+/g, ' ').trim();
  const m = /pocket\s*query\s*[:\-–]\s*(.+)$/i.exec(s);
  const name = (m ? m[1] : '') || fallback.replace(/\.zip$/i, '') || 'Pocket Query';
  // Plain text only, short enough for KV metadata (1 kB).
  return name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 120) || 'Pocket Query';
}

/**
 * What a DKIM-verified geocaching.com mail is:
 * { kind: 'zip', name, filename, bytes } – a Pocket Query with its zip attached (a zip
 *   whose central directory lists at least one .gpx file);
 * { kind: 'link', name } – a Pocket Query mail without a zip (too large to attach: the
 *   subject is a Pocket Query subject and the text links to geocaching.com's Pocket
 *   Query pages);
 * { kind: 'other' } – anything else (e.g. the confirmation when the address is added).
 */
export function classifyGeocachingMail(raw, subject = '') {
  const parts = mimeParts(raw);
  for (const p of parts) {
    const looksZip = /\.zip$/i.test(p.filename) || ZIP_TYPES.has(p.type);
    if (!looksZip || p.type.startsWith('text/')) continue;
    const bytes = p.bytes();
    const names = zipNames(bytes);
    if (names && names.some((n) => /\.gpx$/i.test(n))) {
      return { kind: 'zip', name: pqName(subject, p.filename), filename: p.filename, bytes };
    }
  }
  if (PQ_SUBJECT.test(decodeEncodedWords(subject))) {
    const text = parts.filter((p) => p.type.startsWith('text/')).map((p) => p.text()).join('\n');
    if (/geocaching\.com\/pocket/i.test(text)) return { kind: 'link', name: pqName(subject) };
  }
  return { kind: 'other' };
}

/** The first Authentication-Results header of a header block: the one the receiving server added on top. */
export function firstAuthResults(header) {
  return headerValue(parseHeaders(header), 'authentication-results');
}

/** The subject from a header block (still encoded). */
export const subjectOf = (header) => headerValue(parseHeaders(header), 'subject');
