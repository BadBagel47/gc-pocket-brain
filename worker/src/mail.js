// Header-only checks for mail to the Pocket Query address (F-020). The Worker never decodes
// a mail body: it reads the header block (at most HEADER_MAX bytes), decides with the
// helpers here, and passes the raw bytes on untouched. The app verifies the DKIM signature
// itself before it imports anything (js/lib/dkim.js).
// No dependencies; unit-tested with Node (tests/unit/worker.test.mjs).

export const PQ_ADDRESS = 'pocketbrain-pq@trythis.one';
export const HEADER_MAX = 64 * 1024; // a header block larger than this is not read

/** Bytes as a "binary string" (one character per byte). Only used on the header block. */
export function bytesToBinary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return s;
}

/**
 * The end of the header block in bytes: the index just after the empty line (CRLF CRLF or
 * LF LF), or -1 when it is not in these bytes yet.
 */
export function headerEnd(bytes) {
  // A mail that starts with an empty line has no headers.
  if (bytes[0] === 10) return 1;
  if (bytes[0] === 13 && bytes[1] === 10) return 2;
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    if (bytes[i] !== 10) continue;
    if (bytes[i + 1] === 10) return i + 2;
    if (bytes[i + 1] === 13 && i + 2 < bytes.length && bytes[i + 2] === 10) return i + 3;
  }
  return -1;
}

/** Header lines in order, unfolded: [[lowercase name, value]]. */
export function parseHeaders(header) {
  const out = [];
  for (const line of String(header).split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) { out[out.length - 1][1] += ` ${line.trim()}`; continue; }
    const i = line.indexOf(':');
    if (i < 1) continue;
    out.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
  }
  return out;
}

/** Every value of one header, in order. */
export const headerValues = (headers, name) => headers.filter(([n]) => n === name).map(([, v]) => v);

// ---------- Authentication-Results (RFC 8601) ----------

const MAX_COMMENT_DEPTH = 8;

/**
 * Remove (comments) as RFC 5322 defines them (they nest; a backslash quotes the next
 * character) outside "quoted strings". FAILS CLOSED: returns null when a comment holds a
 * quote mark or a backslash (the sender's envelope address can sit in a comment, and
 * escapes there are where parsers disagree), when brackets or quotes do not match, or when
 * comments nest too deep. A null answer means the header is not trusted.
 */
export function stripComments(s) {
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (depth > 0) {
      if (c === '"' || c === '\\') return null;
      if (c === '(') { depth += 1; if (depth > MAX_COMMENT_DEPTH) return null; } else if (c === ')') { depth -= 1; if (depth === 0) out += ' '; }
      continue;
    }
    if (quoted) {
      out += c;
      if (c === '\\') { if (i + 1 >= s.length) return null; out += s[i + 1]; i += 1; } else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') { quoted = true; out += c; continue; }
    if (c === '(') { depth = 1; continue; }
    if (c === ')' || c === '\\') return null;
    out += c;
  }
  return depth || quoted ? null : out;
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
 * { authservId, results: [{ method, result, props: { 'header.d': 'geocaching.com', … } }] },
 * or null when it cannot be read without doubt (see stripComments).
 */
export function parseAuthResults(value) {
  const clean = stripComments(String(value || '').replace(/\r?\n[ \t]+/g, ' '));
  if (clean === null) return null;
  const parts = splitOutsideQuotes(clean, ';');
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

/** True when the parsed header holds dkim=pass for exactly this domain (or, without one, any geocaching.com domain). */
export function dkimPassFor(parsed, domain = '') {
  if (!parsed) return false;
  const want = String(domain).toLowerCase().replace(/\.$/, '');
  return parsed.results.some((r) => r.method === 'dkim' && r.result === 'pass' && isGeocachingDomain(r.props['header.d'])
    && (!want || String(r.props['header.d']).toLowerCase().replace(/\.$/, '') === want));
}

// ---------- DKIM-Signature tags (RFC 6376 3.2) ----------

/** "v=1; d=geocaching.com; …" → { v: '1', d: 'geocaching.com', … } (whitespace removed), or null when a tag repeats or is malformed. */
export function parseTagList(value) {
  const out = {};
  for (const part of String(value || '').split(';')) {
    if (!part.trim()) continue;
    const eq = part.indexOf('=');
    if (eq < 1) return null;
    const name = part.slice(0, eq).trim();
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || Object.hasOwn(out, name)) return null;
    out[name] = part.slice(eq + 1).replace(/[ \t\r\n]+/g, '');
  }
  return out;
}

/** The header names a DKIM signature covers (h=), lowercase. */
export const signedHeaders = (tags) => String(tags?.h || '').split(':').map((n) => n.trim().toLowerCase()).filter(Boolean);

// ---------- Addresses ----------

/**
 * The addresses in an address header ("Name" <a@b>, c@d), lowercase, or null when it
 * cannot be read without doubt (unbalanced quotes, comments or brackets).
 */
export function addressesOf(value) {
  const clean = stripComments(String(value || ''));
  if (clean === null) return null;
  const noQuotes = clean.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  if (noQuotes.includes('"')) return null;
  const out = [];
  for (const piece of noQuotes.split(',')) {
    const p = piece.trim();
    if (!p) continue;
    const angle = p.match(/<([^<>]*)>/g);
    if (angle && angle.length !== 1) return null;
    const addr = (angle ? angle[0].slice(1, -1) : p).trim().toLowerCase();
    if (/[<>\s]/.test(addr) || !/^[^@]+@[^@]+$/.test(addr)) return null;
    out.push(addr);
  }
  return out;
}

// ---------- Pocket Queries ----------

// geocaching.com's subject for a Pocket Query mail is "[GEO] Pocket Query: <name>".
export const PQ_SUBJECT = /\bpocket\s*query\b/i;

function decodeBase64Short(s) {
  try {
    const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

/** RFC 2047 encoded words in a header ("=?utf-8?Q?Pocket_Query?=") as text. */
export function decodeEncodedWords(value) {
  return String(value || '')
    .replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?[^?\s]*\?=)/gi, '$1')
    .replace(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi, (whole, charset, enc, text) => {
      try {
        const bytes = enc.toLowerCase() === 'b'
          ? decodeBase64Short(text)
          : Uint8Array.from(text.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), (c) => c.charCodeAt(0) & 0xff);
        return new TextDecoder(charset.replace(/\*.*$/, '').toLowerCase()).decode(bytes);
      } catch {
        return whole;
      }
    });
}

/** The Pocket Query's name from the subject ("[GEO] Pocket Query: Uppsala" → "Uppsala"). */
export function pqName(subject) {
  const s = decodeEncodedWords(subject).replace(/\s+/g, ' ').trim();
  const m = /pocket\s*query\s*[:\-–]\s*(.+)$/i.exec(s);
  const name = m ? m[1] : '';
  // Plain text only, short enough for KV metadata (1 kB).
  return name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 120) || 'Pocket Query';
}
