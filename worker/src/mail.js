// Reading incoming mail for the Pocket Query address (F-020): the DKIM result from the
// receiving server's Authentication-Results header (parsed strictly, failing closed), the
// recipient, and the Pocket Query notice's download link. geocaching.com e-mails only a
// notice with a link (no file) and the link needs the owner's login, so nothing is
// downloaded: the Worker keeps the name, the date and the link (rebuilt from its GUID).
// No dependencies; works on a "binary string" of the first part of the mail; unit-tested
// with Node (tests/unit/worker.test.mjs).

export const PQ_ADDRESS = 'pocketbrain-pq@trythis.one';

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

// ---------- Comments and quoted strings (RFC 5322 3.2) ----------

const MAX_COMMENT_DEPTH = 8;

/**
 * Remove (comments) as RFC 5322 defines them (they nest; a backslash quotes the next
 * character) outside "quoted strings". FAILS CLOSED: returns null when a comment holds a
 * quote mark or a backslash (the sender's own envelope address can sit in a comment, and
 * quoted-pairs there are where parsers disagree), when brackets or quotes do not match, when
 * a backslash or ")" stands outside a quoted string or comment, or when comments nest too
 * deep. A null answer means the header is not trusted.
 */
export function stripComments(s) {
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (depth > 0) {
      if (c === '"' || c === '\\') return null;
      if (c === '(') {
        depth += 1;
        if (depth > MAX_COMMENT_DEPTH) return null;
      } else if (c === ')') {
        depth -= 1;
        if (depth === 0) out += ' ';
      }
      continue;
    }
    if (quoted) {
      out += c;
      if (c === '\\') {
        if (i + 1 >= s.length) return null;
        out += s[i + 1];
        i += 1;
      } else if (c === '"') quoted = false;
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

// ---------- Authentication-Results (RFC 8601) ----------

/**
 * Parse one Authentication-Results header value:
 * { authservId, results: [{ method, result, props: { 'header.d': 'geocaching.com', … } }] },
 * or null when it cannot be read without doubt (see stripComments; also a property given
 * twice in one result, or a token that is not name=value).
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
    if (eq < 1) {
      if (first.toLowerCase() === 'none' && !tokens.length) continue;
      return null;
    }
    const method = first.slice(0, eq).toLowerCase().replace(/\/\d+$/, '');
    const result = unquote(first.slice(eq + 1)).toLowerCase();
    const props = {};
    for (const tok of tokens) {
      const i = tok.indexOf('=');
      if (i < 1) return null; // every property is name=value; anything else is doubt
      const key = tok.slice(0, i).toLowerCase();
      if (Object.hasOwn(props, key)) return null;
      props[key] = unquote(tok.slice(i + 1));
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

/** True when the parsed header holds dkim=pass with header.d = geocaching.com or one of its subdomains. */
export function dkimPassForGeocaching(parsed) {
  if (!parsed) return false;
  return parsed.results.some((r) => r.method === 'dkim' && r.result === 'pass' && isGeocachingDomain(r.props['header.d']));
}

// ---------- Headers ----------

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
const headerValue = (headers, name) => headerValues(headers, name)[0] ?? '';

/**
 * The addresses in an address header ("Name" <a@b>, c@d), lowercase, or null when it
 * cannot be read without doubt (unbalanced quotes, comments or brackets, groups).
 */
export function addressesOf(value) {
  const clean = stripComments(String(value || ''));
  if (clean === null) return null;
  const noQuotes = clean.replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  if (noQuotes.includes('"') || /[:;]/.test(noQuotes)) return null;
  const out = [];
  for (const piece of noQuotes.split(',')) {
    const p = piece.trim();
    if (!p) continue;
    const angle = p.match(/<[^<>]*>/g);
    if ((angle && angle.length !== 1) || (!angle && /[<>]/.test(p))) return null;
    const addr = (angle ? angle[0].slice(1, -1) : p).trim().toLowerCase();
    if (/[<>\s]/.test(addr) || !/^[^@]+@[^@]+$/.test(addr)) return null;
    out.push(addr);
  }
  return out;
}

/**
 * True when the mail is addressed to the Pocket Query address and nobody else: exactly one
 * To header with exactly that one address. A notice geocaching.com sent to someone else
 * (replayed to this address) names that person in its signed To header and is refused.
 * Delivered-To is not used: the sender can write it.
 */
export function addressedToUs(headers, address = PQ_ADDRESS) {
  const to = headerValues(headers, 'to');
  if (to.length !== 1) return false;
  const list = addressesOf(to[0]);
  return Boolean(list) && list.length === 1 && list[0] === address.toLowerCase();
}

// ---------- MIME (text parts only) ----------

/** "text/plain; charset=utf-8" → { value: 'text/plain', params: { charset } }. */
export function parseParams(value) {
  const parts = splitOutsideQuotes(String(value || ''), ';');
  const out = { value: (parts.shift() || '').toLowerCase(), params: {} };
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i < 1) continue;
    const key = p.slice(0, i).trim().toLowerCase();
    if (!(key in out.params)) out.params[key] = unquote(p.slice(i + 1).trim());
  }
  return out;
}

function decodeCharset(bytes, charset) {
  try { return new TextDecoder(String(charset || 'utf-8').toLowerCase()).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

const B64 = new Int16Array(256).fill(-1);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { B64[c.charCodeAt(0)] = i; });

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

const MAX_PARTS = 20;
const MAX_DEPTH = 4;

/**
 * The text of a message's text/plain and text/html parts (binary string in, strings out).
 * Multipart bodies are split on their boundary; nested multiparts are followed. Other parts
 * (attachments) are skipped without decoding.
 */
export function textParts(raw) {
  const out = [];
  let seen = 0;
  const walk = (s, depth) => {
    if (seen >= MAX_PARTS) return;
    seen += 1;
    const { header, body } = splitHeaderBody(s);
    const headers = parseHeaders(header);
    const ct = parseParams(headerValue(headers, 'content-type') || 'text/plain');
    if (ct.value.startsWith('multipart/')) {
      if (!ct.params.boundary || depth >= MAX_DEPTH) return;
      const delim = `--${ct.params.boundary}`;
      const pieces = body.split(new RegExp(`(?:^|\\r?\\n)${delim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*(?=\\r?\\n|$)`));
      // split() with a capture group gives [preamble, end?, part, end?, part, …]
      for (let i = 2; i < pieces.length; i += 2) {
        if (pieces[i - 1] === '--') break; // the closing delimiter: the rest is epilogue
        walk(pieces[i].replace(/^\r?\n/, ''), depth + 1);
      }
      return;
    }
    if (ct.value !== 'text/plain' && ct.value !== 'text/html') return;
    const cte = headerValue(headers, 'content-transfer-encoding').toLowerCase();
    let bin = body;
    if (cte === 'base64') bin = bytesToBinary(decodeBase64(body));
    else if (cte === 'quoted-printable') bin = decodeQuotedPrintable(body);
    out.push(decodeCharset(binaryToBytes(bin), ct.params.charset || 'utf-8'));
  };
  walk(raw, 0);
  return out;
}

// ---------- The Pocket Query download link ----------

export const PQ_LINK_BASE = 'https://www.geocaching.com/pocket/downloadpq.ashx';
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The one link that is ever stored or shown, rebuilt from a GUID (never echoed from mail). */
export const pqDownloadLink = (guid) => `${PQ_LINK_BASE}?g=${guid}`;

/**
 * The GUID (lowercase) of a geocaching.com Pocket Query download link, or null. Strict:
 * https only, host exactly www.geocaching.com, path exactly /pocket/downloadpq.ashx, no user
 * name, password, port or fragment, exactly one g= that is shaped like a GUID; other query
 * parameters (such as src=mail) must be plain words and are dropped.
 */
export function pqLinkGuid(text) {
  const s = String(text || '');
  if (s.length > 300) return null;
  const m = /^https:\/\/www\.geocaching\.com\/pocket\/downloadpq\.ashx\?([A-Za-z0-9=&_.-]+)$/i.exec(s);
  if (!m) return null;
  let url;
  try { url = new URL(s); } catch { return null; }
  if (url.protocol !== 'https:' || url.hostname !== 'www.geocaching.com' || url.username || url.password || url.port || url.hash
    || url.pathname.toLowerCase() !== '/pocket/downloadpq.ashx') return null;
  let guid = null;
  for (const pair of m[1].split('&')) {
    const bits = pair.split('=');
    if (bits.length !== 2 || !bits[0]) return null;
    const [k, v] = bits;
    if (k.toLowerCase() === 'g') {
      if (guid !== null || !GUID.test(v.toLowerCase())) return null;
      guid = v.toLowerCase();
    } else if (!/^[a-z]{1,20}$/i.test(k) || v.length > 40) return null;
  }
  return guid;
}

/** The distinct GUIDs of the valid download links in some text (plain text or HTML). */
export function pqLinksIn(text) {
  const found = new Set();
  const candidates = String(text).match(/https?:\/\/[^\s"'<>()[\]{}\\]+/gi) || [];
  for (const c of candidates.slice(0, 200)) {
    if (!/downloadpq\.ashx/i.test(c)) continue;
    const guid = pqLinkGuid(c.replace(/&amp;/gi, '&').replace(/[.,;:!?]+$/, ''));
    if (guid) found.add(guid);
  }
  return found;
}

/** The Pocket Query's name from the subject ("[GEO] Pocket Query: Uppsala" → "Uppsala"). */
export function pqName(subject) {
  const s = decodeEncodedWords(subject).replace(/\s+/g, ' ').trim();
  const m = /pocket\s*query\s*[:\-–]\s*(.+)$/i.exec(s);
  const name = m ? m[1] : '';
  // Plain text only, short enough for KV metadata (1 kB).
  // Control and bidi characters (e.g. U+202E) could make a name read differently.
  return name.replace(/[\u0000-\u001f\u007f<>\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120) || 'Pocket Query';
}

/**
 * What a DKIM-verified geocaching.com mail is:
 * { kind: 'notice', guid, name } – a Pocket Query notice with exactly one download link
 *   (the same link may stand in the text and the HTML part);
 * { kind: 'ambiguous' } – links to more than one Pocket Query: not trusted;
 * { kind: 'other' } – anything else (e.g. the confirmation when the address is added).
 */
export function classifyGeocachingMail(raw, subject = '') {
  const guids = new Set();
  for (const text of textParts(raw)) for (const g of pqLinksIn(text)) guids.add(g);
  if (guids.size > 1) return { kind: 'ambiguous' };
  if (guids.size === 1) return { kind: 'notice', guid: [...guids][0], name: pqName(subject) };
  return { kind: 'other' };
}

/** The first Authentication-Results header of a header block: the one the receiving server added on top. */
export function firstAuthResults(header) {
  return headerValue(parseHeaders(header), 'authentication-results');
}

/** The subject from a header block (still encoded). */
export const subjectOf = (header) => headerValue(parseHeaders(header), 'subject');
