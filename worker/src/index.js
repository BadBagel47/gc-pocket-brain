// Cloudflare Worker "pocketbrain" for Pocket Brain (F-020, F-038). Only for the owner.
//
// email(): mail to pocketbrain-pq@trythis.one. geocaching.com e-mails only a notice with a
// download link (no file since 2014), and the link needs the owner's login, so the Worker
// stores no files. Only mail of at most 1 MB, addressed to this address alone, whose top
// Authentication-Results header (from the trusted receiving server) says dkim=pass for
// geocaching.com (header.d exactly geocaching.com or a subdomain of it) counts:
//   - a Pocket Query notice: its name, the date and the download link are kept in KV
//     (binding PQ) for 7 days, one entry per link GUID, at most 20 entries. Only a link
//     that is exactly https://www.geocaching.com/pocket/downloadpq.ashx?g=<GUID> is kept,
//     rebuilt from the GUID;
//   - any other geocaching.com mail (e.g. the confirmation when the address is added) is
//     forwarded to FORWARD_TO (a secret), at most 5 per 24 hours.
// Everything else is dropped silently (no reject). Only the outcome and a reason are logged.
//
// fetch(): the app's API on pocketbrain-api.trythis.one, only for the origin
// https://pocketbrain.trythis.one and only with Authorization: Bearer <API_KEY>:
//   GET /pq            the stored Pocket Query notices: name, date, download link
//   GET /picture?url=  a listing picture (F-038): http(s) only, image/* only, at most 5 MB,
//                      no private or own addresses (also after redirects), never cached.

import {
  bytesToBinary, splitHeaderBody, parseHeaders, parseAuthResults, dkimPassForGeocaching, firstAuthResults,
  subjectOf, classifyGeocachingMail, addressedToUs, pqDownloadLink, GUID, PQ_ADDRESS, headerValues,
} from './mail.js';

export const ALLOWED_ORIGIN = 'https://pocketbrain.trythis.one';
export const PQ_TTL = 7 * 24 * 60 * 60; // seconds a notice is kept
export const MAX_ENTRIES = 20; // notices kept at most; the oldest goes first
export const MAX_RAW_SIZE = 1024 * 1024; // larger mail is dropped unread (notices are small)
const MAX_HEADER = 64 * 1024; // header blocks above this cost too much CPU and are never a notice
export const READ_MAX = 256 * 1024; // at most this much of a mail is read
export const REFRESH_AFTER = 12 * 60 * 60 * 1000; // the same link again after this counts as a new run
export const FORWARD_LIMIT = 5; // forwards per FORWARD_WINDOW
export const FORWARD_WINDOW = 24 * 60 * 60 * 1000;
export const PICTURE_MAX = 5 * 1024 * 1024;
export const PICTURE_TIMEOUT = 15000;
const MAX_REDIRECTS = 3;
const FORWARD_KEY = 'fwd:window';

// ---------- Reading streams ----------

/**
 * Read a stream into one buffer of at most max bytes. With truncate, stops quietly at max
 * (the rest is not read); otherwise throws 'too_large'. Stops with 'aborted' when the signal
 * fires, even while a read is waiting.
 */
async function readStream(stream, max, { truncate = false, signal = null } = {}) {
  const reader = stream.getReader();
  let buf = new Uint8Array(Math.min(max, 64 * 1024));
  let size = 0;
  let onAbort;
  const aborted = signal ? new Promise((_, reject) => {
    onAbort = () => reject(new Error('aborted'));
    if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
  }) : null;
  aborted?.catch(() => {});
  try {
    for (;;) {
      const { value, done } = await (aborted ? Promise.race([reader.read(), aborted]) : reader.read());
      if (done) break;
      const room = max - size;
      if (value.byteLength > room) {
        if (!truncate) throw new Error('too_large');
        if (room > 0) { buf = grow(buf, max); buf.set(value.subarray(0, room), size); size = max; }
        break;
      }
      if (size + value.byteLength > buf.length) buf = grow(buf, Math.min(max, Math.max(buf.length * 2, size + value.byteLength)));
      buf.set(value, size);
      size += value.byteLength;
      if (size >= max && truncate) break;
    }
  } finally {
    signal?.removeEventListener?.('abort', onAbort);
    reader.cancel().catch(() => {});
  }
  return buf.subarray(0, size);
}

function grow(buf, length) {
  if (length <= buf.length) return buf;
  const next = new Uint8Array(length);
  next.set(buf);
  return next;
}

// ---------- Mail ----------

/** The part of a joined header value before the first comma outside quotes and comments. */
export function firstOfJoined(value) {
  let depth = 0;
  let quoted = false;
  const s = String(value || '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) { if (c === '\\') i += 1; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === '(') depth += 1;
    else if (c === ')' && depth > 0) depth -= 1;
    else if (c === ',' && depth === 0) return s.slice(0, i);
  }
  return s;
}

const drop = (reason) => ({ outcome: 'dropped', reason });

/** Keep a notice: one entry per GUID, at most MAX_ENTRIES (the oldest goes), 7 days. */
async function keepNotice(env, { guid, name }, now) {
  const key = `pq:${guid}`;
  const existing = await env.PQ.getWithMetadata(key);
  const isNew = existing?.value === null || existing?.value === undefined;
  if (!isNew) {
    // The same link again: a replay or a new run of the same Pocket Query. Only a run at
    // least REFRESH_AFTER later counts (and moves the date), so replays cannot flood KV.
    const before = Date.parse(existing.metadata?.received || '') || 0;
    if (now - before < REFRESH_AFTER) return drop('duplicate');
  } else {
    const page = await env.PQ.list({ prefix: 'pq:' });
    const old = page.keys
      .map((k) => ({ name: k.name, at: Date.parse(k.metadata?.received || '') || 0 }))
      .sort((a, b) => a.at - b.at);
    for (let i = 0; i <= old.length - MAX_ENTRIES; i += 1) await env.PQ.delete(old[i].name);
  }
  await env.PQ.put(key, '1', { expirationTtl: PQ_TTL, metadata: { name, received: new Date(now).toISOString() } });
  return { outcome: 'kept', reason: isNew ? 'notice' : 'refreshed' };
}

/** Count one forward; false when FORWARD_LIMIT forwards were made in the current window. */
async function forwardAllowed(env, now) {
  let state = null;
  try { state = JSON.parse((await env.PQ.get(FORWARD_KEY)) || 'null'); } catch { state = null; }
  if (!state || typeof state.start !== 'number' || now - state.start >= FORWARD_WINDOW || now < state.start) state = { start: now, n: 0 };
  if (state.n >= FORWARD_LIMIT) return false;
  state.n += 1;
  await env.PQ.put(FORWARD_KEY, JSON.stringify(state), { expirationTtl: Math.ceil(FORWARD_WINDOW / 1000) + 60 });
  return true;
}

/**
 * Decide what to do with one mail and do it. Returns { outcome: 'kept' | 'forwarded' |
 * 'dropped', reason } – the only thing that is logged (never sender, subject or content).
 */
export async function handleEmail(message, env, now = Date.now()) {
  const size = Number(message.rawSize);
  if (!Number.isFinite(size) || size > MAX_RAW_SIZE) return drop('too_large');
  if (message.to && String(message.to).trim().toLowerCase() !== PQ_ADDRESS) return drop('recipient');
  let s;
  try {
    s = bytesToBinary(await readStream(message.raw, READ_MAX, { truncate: true }));
  } catch {
    return drop('unreadable');
  }
  const { header } = splitHeaderBody(s);
  // Long header blocks cost CPU on the free plan and are never a real notice.
  if (header.length > MAX_HEADER) return drop('too_large');
  // A first line that starts with white space would be glued onto the header above it,
  // possibly onto the receiving server's own result line (folded-line injection).
  if (/^[ \t]/.test(header)) return drop('ambiguous');
  // Only the top Authentication-Results header counts: the receiving server (Cloudflare)
  // adds it above anything the sender may have written into the mail.
  const authValue = firstAuthResults(header) || firstOfJoined(message.headers?.get?.('authentication-results'));
  const auth = parseAuthResults(authValue);
  if (!auth) return drop('ambiguous');
  const want = String(env.AUTHSERV_ID ?? 'mx.cloudflare.net').trim().toLowerCase();
  if (!want || auth.authservId !== want) return drop('authserv');
  if (!dkimPassForGeocaching(auth)) return drop('not_verified');
  // When the receiving server also wrote an ARC result (i=1), it must agree: a sender
  // cannot reach both lines with one trick.
  const arc = firstArcResults(header, want);
  if (arc !== null) {
    const arcParsed = parseAuthResults(arc);
    if (!arcParsed || !dkimPassForGeocaching(arcParsed)) return drop('not_verified');
  }
  if (!addressedToUs(parseHeaders(header))) return drop('recipient');
  if (!env.PQ) return drop('no_storage');

  const found = classifyGeocachingMail(s, subjectOf(header));
  if (found.kind === 'ambiguous') return drop('ambiguous_link');
  if (found.kind === 'notice') {
    try {
      return await keepNotice(env, found, now);
    } catch {
      return drop('storage_failed');
    }
  }
  if (!env.FORWARD_TO) return drop('no_forward_address');
  try {
    if (!(await forwardAllowed(env, now))) return drop('rate');
  } catch {
    return drop('storage_failed');
  }
  try {
    await message.forward(env.FORWARD_TO);
  } catch {
    return drop('forward_failed');
  }
  return { outcome: 'forwarded', reason: 'geocaching' };
}

// ---------- API ----------

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** The server's key without spaces or line breaks around it (pasting into the dashboard can add them). */
export const serverKey = (secret) => (typeof secret === 'string' ? secret.trim() : '');

/**
 * True when the request carries "Authorization: Bearer <key>" with the right key (both
 * trimmed). Both are hashed first, then compared byte by byte without stopping early, so
 * the time taken says nothing about the key (nor its length).
 */
export async function keyMatches(header, secret) {
  const m = /^\s*Bearer[ \t]+(\S+)\s*$/.exec(String(header || ''));
  const given = m ? m[1].trim() : '';
  const want = serverKey(secret);
  const [a, b] = await Promise.all([sha256(given), sha256(want)]);
  let diff = given && want ? 0 : 1;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function listPqs(env, cors) {
  const items = [];
  const page = await env.PQ.list({ prefix: 'pq:' });
  for (const k of page.keys) {
    const guid = k.name.slice(3);
    if (!GUID.test(guid)) continue;
    const m = k.metadata || {};
    items.push({
      id: guid,
      name: String(m.name || 'Pocket Query').slice(0, 120),
      received: String(m.received || ''),
      link: pqDownloadLink(guid),
      expires: k.expiration ? new Date(k.expiration * 1000).toISOString() : '',
    });
  }
  items.sort((x, y) => y.received.localeCompare(x.received));
  return json({ items: items.slice(0, MAX_ENTRIES) }, 200, cors);
}

// ---------- Pictures (F-038) ----------

// Local and private name endings, and the Worker's own domain. Names that resolve to a
// private address in public DNS (e.g. a made-up name pointing at 10.0.0.1) are not caught
// here: Cloudflare's edge does not connect from Workers to private addresses.
const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.intranet', '.corp', '.private'];
// Our own zone (the Worker must never call itself or other trythis.one services) and
// wildcard-DNS services that turn any address written in the name into a host.
const BLOCKED_DOMAINS = ['trythis.one', 'nip.io', 'sslip.io', 'xip.io', 'localtest.me', 'lvh.me'];

/** True for an IPv4 address in a private, local, shared or reserved range. */
export function isPrivateIPv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) // shared address space (CGNAT)
    || (a === 169 && b === 254) // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2))
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113);
}

/**
 * A picture address the Worker may fetch, as a URL, or { error } with a code. Only http and
 * https on their normal ports, no user name or password, and no private, local or own host:
 * localhost and *.localhost, names without a dot, local name endings, trythis.one and its
 * subdomains, wildcard-DNS services (nip.io, sslip.io …), private IPv4 ranges and every IPv6
 * address written as a number.
 */
/** The receiving server's own ARC-Authentication-Results (i=1) result part, or null when there is none. */
function firstArcResults(header, authservId) {
  for (const v of headerValues(parseHeaders(header), 'arc-authentication-results')) {
    const m = /^\s*i\s*=\s*1\s*;\s*(.*)$/s.exec(v);
    if (m && m[1].trim().toLowerCase().startsWith(authservId)) return m[1];
  }
  return null;
}

export function checkPictureUrl(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 2048) return { error: 'bad_url' };
  let url;
  try { url = new URL(raw); } catch { return { error: 'bad_url' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'bad_url' };
  if (url.username || url.password || url.port) return { error: 'url_not_allowed' };
  const host = url.hostname.toLowerCase().replace(/\.+$/, ''); // all trailing dots (trythis.one.. too)
  if (!host || host.startsWith('[') || host.includes(':')) return { error: 'url_not_allowed' };
  if (host === 'localhost' || !host.includes('.') || PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) return { error: 'url_not_allowed' };
  if (BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return { error: 'url_not_allowed' };
  if (isPrivateIPv4(host)) return { error: 'url_not_allowed' };
  return { url };
}

const STATUS = { bad_url: 400, url_not_allowed: 400, not_an_image: 415, too_large: 413, timeout: 504, upstream_unreachable: 502, upstream_status: 502, too_many_redirects: 502 };

/**
 * Fetch a picture for the app: follows at most three redirects by hand (each new address is
 * checked again), needs an image/* answer and stops reading at PICTURE_MAX bytes. The time
 * limit covers the whole fetch, the body included. Returns { bytes, type } or { error, status? }.
 */
export async function fetchPicture(raw, fetchImpl = fetch, { timeout = PICTURE_TIMEOUT } = {}) {
  let checked = checkPictureUrl(raw);
  if (checked.error) return checked;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    let res;
    for (let hop = 0; ; hop += 1) {
      try {
        res = await fetchImpl(checked.url.href, {
          method: 'GET',
          redirect: 'manual',
          cache: 'no-store',
          signal: controller.signal,
          headers: { Accept: 'image/*', 'User-Agent': 'PocketBrain-picture/1.0' },
        });
      } catch {
        return { error: controller.signal.aborted ? 'timeout' : 'upstream_unreachable' };
      }
      if (res.status < 300 || res.status >= 400) break;
      const location = res.headers.get('Location');
      res.body?.cancel?.().catch(() => {});
      if (!location) return { error: 'upstream_status', status: res.status };
      if (hop >= MAX_REDIRECTS) return { error: 'too_many_redirects' };
      let next;
      try { next = new URL(location, checked.url).href; } catch { return { error: 'bad_url' }; }
      checked = checkPictureUrl(next);
      if (checked.error) return checked;
    }
    if (!res.ok) { res.body?.cancel?.().catch(() => {}); return { error: 'upstream_status', status: res.status }; }
    const type = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    // SVG is no help to the pixel tools and can carry script: refused like other non-pictures.
    if (!/^image\/[a-z0-9.+-]{1,60}$/.test(type) || type === 'image/svg+xml') { res.body?.cancel?.().catch(() => {}); return { error: 'not_an_image' }; }
    if (Number(res.headers.get('Content-Length')) > PICTURE_MAX) { res.body?.cancel?.().catch(() => {}); return { error: 'too_large' }; }
    let bytes;
    try {
      bytes = res.body ? await readStream(res.body, PICTURE_MAX, { signal: controller.signal }) : new Uint8Array(0);
    } catch (e) {
      if (e?.message === 'too_large') return { error: 'too_large' };
      return { error: controller.signal.aborted ? 'timeout' : 'upstream_unreachable' };
    }
    return { bytes, type };
  } finally {
    clearTimeout(timer);
  }
}

async function picture(url, cors, fetchImpl) {
  const r = await fetchPicture(url.searchParams.get('url') || '', fetchImpl);
  if (r.error) return json(r.status ? { error: r.error, status: r.status } : { error: r.error }, STATUS[r.error] || 502, cors);
  return new Response(r.bytes, {
    status: 200,
    headers: {
      'Content-Type': r.type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...cors,
    },
  });
}

/** The API. fetchImpl is the outgoing fetch (replaced in tests). */
export async function handleFetch(request, env, fetchImpl = fetch) {
  if (request.headers.get('Origin') !== ALLOWED_ORIGIN) return json({ error: 'origin_not_allowed' }, 403);
  const cors = corsHeaders();
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { ...cors, Allow: 'GET, OPTIONS' });
  // A missing or short key on the server never lets anyone in.
  if (serverKey(env.API_KEY).length < 32) return json({ error: 'not_configured' }, 500, cors);
  if (!(await keyMatches(request.headers.get('Authorization'), env.API_KEY))) {
    return json({ error: 'unauthorized' }, 401, { ...cors, 'WWW-Authenticate': 'Bearer' });
  }
  const url = new URL(request.url);
  try {
    if (url.pathname === '/pq') return env.PQ ? await listPqs(env, cors) : json({ error: 'not_configured' }, 500, cors);
    if (url.pathname === '/picture') return await picture(url, cors, fetchImpl);
  } catch {
    return json({ error: 'server_error' }, 500, cors);
  }
  return json({ error: 'not_found' }, 404, cors);
}

export default {
  async fetch(request, env) {
    return handleFetch(request, env);
  },
  async email(message, env) {
    const result = await handleEmail(message, env).catch(() => drop('error'));
    // The outcome and a short reason only: never the sender, subject, addresses, link or content.
    console.log(JSON.stringify({ mail: result.outcome, reason: result.reason || '' }));
  },
};
