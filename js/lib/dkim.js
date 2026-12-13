// Verifying a Pocket Query mail on the phone (F-020). The e-mail Worker only keeps mail
// that looks right from its headers; the app trusts nothing it has not checked itself:
// the DKIM signature (RFC 6376: rsa-sha256, relaxed or simple canonicalization, the body
// hash bh=, the signed headers h=, l= only when it covers the whole body) is verified with
// WebCrypto against the public key from DNS (looked up over HTTPS, see lookupTxt in
// pqapi.js). Only a signature by geocaching.com (or a subdomain) that signs the To header,
// with pocketbrain-pq@trythis.one as the only To, counts.
// No DOM; unit-tested with Node (tests/unit/pqmail.test.mjs) with a key made in the test.

import { bytesToBinary, binaryToBytes, toCrlf, encodeBase64, decodeBase64, findPocketQueryZip } from './mime.js';

export const PQ_ADDRESS = 'pocketbrain-pq@trythis.one';
const MIN_KEY_BITS = 1024;
// Headers that must appear at most once (From and To exactly once), so the copy that was
// signed is the copy that is read.
const SINGLE = ['from', 'to', 'subject', 'content-type', 'content-transfer-encoding', 'mime-version'];

/** A failed check. transient is true when trying again later may help (DNS not reached). */
const fail = (reason, transient = false) => ({ ok: false, reason, transient });

/**
 * True for geocaching.com itself or a subdomain of it ("mail.geocaching.com"), and
 * nothing else: "evilgeocaching.com" and "geocaching.com.evil.example" are refused.
 */
export function isGeocachingDomain(domain) {
  const d = String(domain || '').trim().toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]+$/.test(d) || d.includes('..')) return false;
  return d === 'geocaching.com' || d.endsWith('.geocaching.com');
}

// ---------- The message ----------

/** Header block and body of a CRLF message (binary string). */
function split(s) {
  if (s.startsWith('\r\n')) return { header: '', body: s.slice(2) };
  const i = s.indexOf('\r\n\r\n');
  if (i < 0) return { header: s.endsWith('\r\n') ? s : `${s}\r\n`, body: '' };
  return { header: s.slice(0, i + 2), body: s.slice(i + 4) };
}

/** The header fields exactly as written: [{ name (lowercase), raw (without the last CRLF) }]. */
export function headerFields(header) {
  const out = [];
  for (const line of header.split('\r\n')) {
    if (!line) continue;
    if ((line[0] === ' ' || line[0] === '\t') && out.length) { out[out.length - 1].raw += `\r\n${line}`; continue; }
    const i = line.indexOf(':');
    if (i < 1) { out.push({ name: '', raw: line }); continue; }
    out.push({ name: line.slice(0, i).replace(/[ \t]+$/, '').toLowerCase(), raw: line });
  }
  return out;
}

const fieldValue = (f) => f.raw.slice(f.raw.indexOf(':') + 1).replace(/\r\n/g, '').trim();

/** "v=1; d=geocaching.com; …" → { v: '1', … } with whitespace removed, or null when malformed or a tag repeats. */
export function parseTags(value) {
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

/**
 * Strip comments outside quoted strings; null when a comment holds a quote mark or a
 * backslash, or when brackets or quotes do not match (the same fail-closed rule as the
 * Worker's).
 */
function stripComments(s) {
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (depth > 0) {
      if (c === '"' || c === '\\') return null;
      if (c === '(') { depth += 1; if (depth > 8) return null; } else if (c === ')') { depth -= 1; if (depth === 0) out += ' '; }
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

/** The addresses in an address header, lowercase, or null when it cannot be read without doubt. */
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

// ---------- Canonicalization (RFC 6376 3.4) ----------

/** One header field, canonicalized, without its CRLF. */
export function canonHeader(raw, mode) {
  if (mode === 'simple') return raw;
  const i = raw.indexOf(':');
  const name = raw.slice(0, i).replace(/[ \t]+$/, '').toLowerCase();
  const value = raw.slice(i + 1).replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').replace(/^ /, '').replace(/ $/, '');
  return `${name}:${value}`;
}

/** Remove empty lines at the end (index of the end of the last line holding something). */
function endOfContent(s) {
  let end = s.length;
  while (end >= 2 && s.charCodeAt(end - 1) === 10 && s.charCodeAt(end - 2) === 13) end -= 2;
  return end;
}

/** The body, canonicalized (binary string). */
export function canonBody(body, mode) {
  if (mode === 'simple') {
    const end = endOfContent(body);
    return `${body.slice(0, end)}\r\n`;
  }
  let s = body.replace(/[ \t]+\r\n/g, '\r\n').replace(/[ \t]+/g, ' ');
  s = s.slice(0, endOfContent(s));
  if (s.endsWith(' ')) s = s.slice(0, -1);
  if (!s) return '';
  // After the trailing empty lines are gone the body ends with a line's content: add its CRLF.
  return `${s}\r\n`;
}

/** The signature header with the value of b= left out (whitespace around it too). */
function withoutSignature(raw) {
  const colon = raw.indexOf(':');
  const parts = raw.slice(colon + 1).split(';');
  for (let i = 0; i < parts.length; i += 1) {
    const eq = parts[i].indexOf('=');
    if (eq >= 0 && parts[i].slice(0, eq).replace(/[ \t\r\n]+/g, '') === 'b') parts[i] = parts[i].slice(0, eq + 1);
  }
  return raw.slice(0, colon + 1) + parts.join(';');
}

// ---------- Keys ----------

function derLength(n) {
  if (n < 0x80) return [n];
  const bytes = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

/** A PKCS#1 RSAPublicKey wrapped as SubjectPublicKeyInfo (some DNS records carry the bare key). */
function pkcs1ToSpki(pkcs1) {
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const bit = [0x03, ...derLength(pkcs1.length + 1), 0x00];
  const inner = algo.length + bit.length + pkcs1.length;
  const out = new Uint8Array([0x30, ...derLength(inner), ...algo, ...bit, ...pkcs1]);
  return out;
}

/** The key record's tags (RFC 6376 3.6.1), or null when it is not a usable rsa key record. */
export function parseKeyRecord(txt) {
  const tags = parseTags(txt);
  if (!tags || !('p' in tags)) return null;
  if ('v' in tags && tags.v !== 'DKIM1') return null;
  if ('k' in tags && tags.k.toLowerCase() !== 'rsa') return null;
  if ('h' in tags && !tags.h.toLowerCase().split(':').includes('sha256')) return null;
  if ('s' in tags && !tags.s.split(':').some((x) => x === 'email' || x === '*')) return null;
  return tags;
}

async function importKey(p) {
  const der = decodeBase64(p);
  const algo = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  try {
    return await crypto.subtle.importKey('spki', der, algo, false, ['verify']);
  } catch {
    return crypto.subtle.importKey('spki', pkcs1ToSpki(der), algo, false, ['verify']);
  }
}

// ---------- Verifying ----------

async function sha256Base64(binary) {
  return encodeBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', binaryToBytes(binary))));
}

/**
 * Verify one DKIM-Signature field. Returns { ok: true, domain, selector } or a failure.
 * bodyCanon(mode) gives the canonicalized body (worked out once per mode).
 */
async function verifyOne(sigField, fields, bodyCanon, { resolveTxt, now }) {
  const tags = parseTags(fieldValue(sigField));
  if (!tags || tags.v !== '1') return fail('bad_signature');
  for (const t of ['a', 'b', 'bh', 'd', 'h', 's']) if (!tags[t]) return fail('bad_signature');
  if (tags.a.toLowerCase() !== 'rsa-sha256') return fail('unsupported');
  const domain = tags.d.toLowerCase().replace(/\.$/, '');
  if (!isGeocachingDomain(domain)) return fail('wrong_domain');
  const selector = tags.s.toLowerCase();
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(selector) || selector.length > 200) return fail('bad_signature');
  if ('i' in tags) {
    const at = tags.i.lastIndexOf('@');
    const idom = tags.i.slice(at + 1).toLowerCase();
    if (at < 0 || (idom !== domain && !idom.endsWith(`.${domain}`))) return fail('bad_signature');
  }
  const signed = tags.h.split(':').map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (!signed.includes('from')) return fail('bad_signature');
  if (!signed.includes('to')) return fail('to_not_signed');
  const [hMode, bMode = 'simple'] = (tags.c || 'simple/simple').toLowerCase().split('/');
  if (!['simple', 'relaxed'].includes(hMode) || !['simple', 'relaxed'].includes(bMode)) return fail('bad_signature');
  if ('x' in tags) {
    const x = Number(tags.x);
    if (!Number.isInteger(x) || x * 1000 < now || ('t' in tags && Number(tags.t) > x)) return fail('expired');
  }

  // The body: the whole body must be signed (an l= shorter than the body would let anyone add to it).
  const body = bodyCanon(bMode);
  if ('l' in tags) {
    if (!/^\d{1,76}$/.test(tags.l) || Number(tags.l) !== body.length) return fail('length_limited');
  }
  if ((await sha256Base64(body)) !== tags.bh) return fail('body_changed');

  // The signed headers: for each name in h=, the last copy not used yet (from the bottom up).
  const used = new Map();
  let data = '';
  for (const name of signed) {
    const copies = fields.filter((f) => f.name === name);
    const n = used.get(name) || 0;
    const f = copies[copies.length - 1 - n];
    if (!f) continue; // a header that is not there is signed as missing
    used.set(name, n + 1);
    data += `${canonHeader(f.raw, hMode)}\r\n`;
  }
  data += canonHeader(withoutSignature(sigField.raw), hMode);

  // The public key from DNS.
  let records;
  try {
    records = await resolveTxt(`${selector}._domainkey.${domain}`);
  } catch {
    return fail('dns_failed', true);
  }
  const keys = (records || []).map(parseKeyRecord).filter(Boolean);
  if (keys.length !== 1 || !keys[0].p) return fail('no_key');
  let key;
  try {
    key = await importKey(keys[0].p);
  } catch {
    return fail('bad_key');
  }
  if ((key.algorithm?.modulusLength || 0) < MIN_KEY_BITS) return fail('bad_key');
  const sig = decodeBase64(tags.b);
  const ok = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sig, binaryToBytes(data)).catch(() => false);
  return ok ? { ok: true, domain, selector } : fail('bad_signature');
}

/**
 * Verify that a raw mail (bytes) is a Pocket Query mail from geocaching.com to the Pocket
 * Query address. resolveTxt(name) gives the TXT records of a DNS name as strings (throws
 * when DNS cannot be reached). Returns { ok: true, mail (CRLF binary string), domain } or
 * { ok: false, reason, transient }.
 */
export async function verifyPocketQueryMail(bytes, { resolveTxt, now = Date.now(), address = PQ_ADDRESS } = {}) {
  const s = toCrlf(bytesToBinary(bytes));
  const { header, body } = split(s);
  const fields = headerFields(header);
  for (const name of SINGLE) {
    const n = fields.filter((f) => f.name === name).length;
    if (n > 1 || ((name === 'from' || name === 'to') && n !== 1)) return fail('duplicate_headers');
  }
  const to = addressesOf(fieldValue(fields.find((f) => f.name === 'to')));
  if (!to || to.length !== 1 || to[0] !== address) return fail('wrong_to');
  const from = addressesOf(fieldValue(fields.find((f) => f.name === 'from')));
  if (!from || from.length !== 1 || !isGeocachingDomain(from[0].slice(from[0].lastIndexOf('@') + 1))) return fail('wrong_from');
  const sigs = fields.filter((f) => f.name === 'dkim-signature');
  if (!sigs.length) return fail('no_signature');
  const canon = {};
  const bodyCanon = (mode) => (canon[mode] ??= canonBody(body, mode));
  let last = fail('wrong_domain');
  for (const f of sigs) {
    const r = await verifyOne(f, fields, bodyCanon, { resolveTxt, now });
    if (r.ok) return { ok: true, mail: s, domain: r.domain };
    // A signature by someone else says nothing; keep the most telling failure.
    if (r.reason !== 'wrong_domain' || last.reason === 'wrong_domain') last = r;
  }
  return last;
}

/**
 * A verified Pocket Query mail's zip: { ok: true, name, filename, bytes }, or
 * { ok: false, reason, transient } – reason 'no_zip' when the mail is genuine but holds no
 * Pocket Query zip.
 */
export async function openPocketQueryMail(bytes, opts = {}) {
  const v = await verifyPocketQueryMail(bytes, opts);
  if (!v.ok) return v;
  const zip = findPocketQueryZip(v.mail);
  return zip ? { ok: true, ...zip } : fail('no_zip');
}
