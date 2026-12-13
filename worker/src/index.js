// Cloudflare Worker "pocketbrain" for Pocket Brain (F-020, F-038). Only for the owner.
//
// email(): mail to pocketbrain-pq@trythis.one. Only mail with dkim=pass for geocaching.com
// (header.d exactly geocaching.com or a subdomain of it) counts:
//   - a Pocket Query with its zip attached: the zip is kept as it came in KV (binding PQ)
//     for 7 days, with its name, when it came and its size as metadata;
//   - a Pocket Query mail without a zip (too large to attach): a small "link-only" record
//     (name and date, not the link), so the app can say to download it by hand;
//   - any other geocaching.com mail (e.g. the confirmation when the address is added) is
//     forwarded to FORWARD_TO (a secret, never in the repository).
// Everything else is dropped silently (no reject). Only the outcome is logged.
//
// fetch(): the app's API on pocketbrain-api.trythis.one, only for the origin
// https://pocketbrain.trythis.one and only with Authorization: Bearer <API_KEY>:
//   GET /pq            the stored Pocket Queries (metadata only)
//   GET /pq/<id>       one stored zip
//   GET /picture?url=  a listing picture (F-038): http(s) only, image/* only, at most 5 MB,
//                      no private addresses (also after redirects), never cached.

import {
  bytesToBinary, splitHeaderBody, parseAuthResults, dkimPassForGeocaching, firstAuthResults,
  subjectOf, classifyGeocachingMail,
} from './mail.js';

export const ALLOWED_ORIGIN = 'https://pocketbrain.trythis.one';
export const PQ_TTL = 7 * 24 * 60 * 60; // seconds a Pocket Query is kept
export const KV_MAX = 25 * 1024 * 1024; // the largest value KV takes
export const MAX_RAW = 30 * 1024 * 1024; // larger mail is not read (Email Routing takes 25 MB)
export const PICTURE_MAX = 5 * 1024 * 1024;
export const PICTURE_TIMEOUT = 15000;
const MAX_REDIRECTS = 3;
const ID = /^[a-z0-9]{8,40}$/;

// ---------- Mail ----------

async function readStream(stream, max) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); throw new Error('too_large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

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

function newId() {
  const r = crypto.getRandomValues(new Uint8Array(6));
  return Date.now().toString(36) + [...r].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Decide what to do with one mail and do it. Returns { outcome: 'kept' | 'forwarded' |
 * 'dropped', reason? } – the only thing that is logged (never sender, subject or content).
 */
export async function handleEmail(message, env) {
  let raw;
  try {
    raw = await readStream(message.raw, MAX_RAW);
  } catch {
    return { outcome: 'dropped', reason: 'unreadable' };
  }
  const s = bytesToBinary(raw);
  const { header } = splitHeaderBody(s);
  // Only the top Authentication-Results header counts: the receiving server (Cloudflare)
  // adds it above anything the sender may have written into the mail.
  const authValue = firstAuthResults(header) || firstOfJoined(message.headers?.get?.('authentication-results'));
  const auth = parseAuthResults(authValue);
  const want = String(env.AUTHSERV_ID || '').trim().toLowerCase();
  if (want && auth.authservId !== want) return { outcome: 'dropped', reason: 'authserv' };
  if (!dkimPassForGeocaching(auth)) return { outcome: 'dropped', reason: 'not_verified' };

  const found = classifyGeocachingMail(s, subjectOf(header) || message.headers?.get?.('subject') || '');
  const received = new Date().toISOString();
  if (found.kind === 'zip' || found.kind === 'link') {
    if (!env.PQ) return { outcome: 'dropped', reason: 'no_storage' };
    const fits = found.kind === 'zip' && found.bytes.byteLength <= KV_MAX;
    const metadata = fits
      ? { kind: 'zip', name: found.name, received, size: found.bytes.byteLength }
      : { kind: 'link', name: found.name, received };
    try {
      await env.PQ.put(`pq:${newId()}`, fits ? found.bytes : 'link-only', { expirationTtl: PQ_TTL, metadata });
    } catch {
      return { outcome: 'dropped', reason: 'storage_failed' };
    }
    return { outcome: 'kept', reason: fits ? 'zip' : 'link' };
  }
  if (!env.FORWARD_TO) return { outcome: 'dropped', reason: 'no_forward_address' };
  try {
    await message.forward(env.FORWARD_TO);
  } catch {
    return { outcome: 'dropped', reason: 'forward_failed' };
  }
  return { outcome: 'forwarded' };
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

/**
 * True when the request carries "Authorization: Bearer <key>" with the right key.
 * Both are hashed first, then compared byte by byte without stopping early, so the time
 * taken says nothing about the key (nor its length).
 */
export async function keyMatches(header, secret) {
  const m = /^Bearer[ ]+(\S+)\s*$/.exec(String(header || ''));
  const given = m ? m[1] : '';
  const [a, b] = await Promise.all([sha256(given), sha256(String(secret))]);
  let diff = given ? 0 : 1;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function listPqs(env, cors) {
  const items = [];
  let cursor;
  do {
    const page = await env.PQ.list({ prefix: 'pq:', cursor });
    for (const k of page.keys) {
      const m = k.metadata || {};
      items.push({
        id: k.name.slice(3),
        kind: m.kind === 'zip' ? 'zip' : 'link',
        name: String(m.name || 'Pocket Query').slice(0, 120),
        received: String(m.received || ''),
        size: Number(m.size) || 0,
        expires: k.expiration ? new Date(k.expiration * 1000).toISOString() : '',
      });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && items.length < 1000);
  items.sort((x, y) => y.received.localeCompare(x.received));
  return json({ items }, 200, cors);
}

async function getPq(id, env, cors) {
  if (!ID.test(id)) return json({ error: 'bad_request' }, 400, cors);
  const { value, metadata } = await env.PQ.getWithMetadata(`pq:${id}`, { type: 'arrayBuffer' });
  if (value === null) return json({ error: 'not_found' }, 404, cors);
  if (metadata?.kind !== 'zip') return json({ error: 'link_only' }, 404, cors);
  return new Response(value, {
    status: 200,
    headers: { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors },
  });
}

// ---------- Pictures (F-038) ----------

const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.intranet', '.corp', '.private'];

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
 * https on their normal ports, no user name or password, and no private or local host:
 * localhost, names without a dot, local name endings, private IPv4 ranges and every IPv6
 * address written as a number.
 */
export function checkPictureUrl(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 2048) return { error: 'bad_url' };
  let url;
  try { url = new URL(raw); } catch { return { error: 'bad_url' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'bad_url' };
  if (url.username || url.password || url.port) return { error: 'url_not_allowed' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host.startsWith('[') || host.includes(':')) return { error: 'url_not_allowed' };
  if (host === 'localhost' || !host.includes('.') || PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) return { error: 'url_not_allowed' };
  if (isPrivateIPv4(host)) return { error: 'url_not_allowed' };
  return { url };
}

const STATUS = { bad_url: 400, url_not_allowed: 400, not_an_image: 415, too_large: 413, timeout: 504, upstream_unreachable: 502, upstream_status: 502, too_many_redirects: 502 };

/**
 * Fetch a picture for the app: follows at most three redirects by hand (each new address is
 * checked again), needs an image/* answer and stops reading at PICTURE_MAX bytes.
 * Returns { bytes, type } or { error, status? }.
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
    if (!/^image\/[a-z0-9.+-]{1,60}$/.test(type)) { res.body?.cancel?.().catch(() => {}); return { error: 'not_an_image' }; }
    if (Number(res.headers.get('Content-Length')) > PICTURE_MAX) { res.body?.cancel?.().catch(() => {}); return { error: 'too_large' }; }
    let bytes;
    try {
      bytes = res.body ? await readStream(res.body, PICTURE_MAX) : new Uint8Array(0);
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
  if (typeof env.API_KEY !== 'string' || env.API_KEY.length < 32) return json({ error: 'not_configured' }, 500, cors);
  if (!(await keyMatches(request.headers.get('Authorization'), env.API_KEY))) {
    return json({ error: 'unauthorized' }, 401, { ...cors, 'WWW-Authenticate': 'Bearer' });
  }
  const url = new URL(request.url);
  try {
    if (url.pathname === '/pq') return env.PQ ? await listPqs(env, cors) : json({ error: 'not_configured' }, 500, cors);
    const m = /^\/pq\/([^/]+)$/.exec(url.pathname);
    if (m) return env.PQ ? await getPq(m[1], env, cors) : json({ error: 'not_configured' }, 500, cors);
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
    const result = await handleEmail(message, env).catch(() => ({ outcome: 'dropped', reason: 'error' }));
    // The outcome only: never the sender, subject, addresses or content.
    console.log(JSON.stringify({ mail: result.outcome, reason: result.reason || '' }));
  },
};
