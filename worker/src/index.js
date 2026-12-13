// Cloudflare Worker "pocketbrain" for Pocket Brain (F-020, F-038). Only for the owner.
//
// email(): mail to pocketbrain-pq@trythis.one. The Worker is thin on purpose: it reads only
// the header block (at most 64 KB), never decodes the body, and decides from the headers:
//   - the mail must be at most 25 MB, name pocketbrain-pq@trythis.one as its only To (a
//     replayed mail keeps its first To and is dropped), carry a DKIM-Signature with d=
//     geocaching.com or a subdomain that signs To, and the top Authentication-Results
//     header from Cloudflare (authserv-id AUTHSERV_ID) must say dkim=pass for that domain;
//   - a Pocket Query (subject "Pocket Query"): the raw mail is streamed into KV (binding PQ)
//     as it came, for 7 days, under an id made from the signature's body hash (bh=), so the
//     same mail sent again adds nothing; at most PQ_MAX are kept ("full" beyond that). A
//     Pocket Query without an attachment (too large to attach) gets a small "link-only"
//     record (name and date, not the link);
//   - any other such geocaching.com mail is forwarded to FORWARD_TO (a secret), at most
//     FORWARD_MAX a day ("rate" beyond that).
// Everything else is dropped silently (no reject). Only the outcome and a reason are logged.
// These header checks only keep junk out: the app verifies the DKIM signature itself
// (js/lib/dkim.js) before it imports anything.
//
// fetch(): the app's API on pocketbrain-api.trythis.one, only for the origin
// https://pocketbrain.trythis.one and only with Authorization: Bearer <API_KEY>:
//   GET /pq            the stored Pocket Queries (metadata only)
//   GET /pq/<id>       one stored mail as it came (message/rfc822)
//   DELETE /pq/<id>    remove one (the app does this once it is imported or refused)
//   GET /picture?url=  a listing picture (F-038): http(s) only, image/* only, at most 5 MB,
//                      no private addresses or the owner's own hosts (also after
//                      redirects), never cached.

import {
  HEADER_MAX, PQ_ADDRESS, PQ_SUBJECT, bytesToBinary, headerEnd, parseHeaders, headerValues, parseAuthResults,
  dkimPassFor, isGeocachingDomain, parseTagList, signedHeaders, addressesOf, pqName, decodeEncodedWords,
} from './mail.js';

export const ALLOWED_ORIGIN = 'https://pocketbrain.trythis.one';
export const PQ_TTL = 7 * 24 * 60 * 60; // seconds a Pocket Query is kept
export const MAX_RAW = 25 * 1024 * 1024; // the largest mail kept (Email Routing and a KV value: 25 MiB)
export const PQ_MAX = 20; // Pocket Queries kept at a time
export const FORWARD_MAX = 5; // forwards in 24 hours
export const PICTURE_MAX = 5 * 1024 * 1024;
export const PICTURE_TIMEOUT = 15000;
const FORWARD_KEY = 'fwd:times';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REDIRECTS = 3;
const ID = /^[a-z0-9]{8,40}$/;

// ---------- Mail ----------

/**
 * Read a mail's header block from its raw stream. Returns { header (binary string),
 * chunks, reader, done } – the chunks read so far and the reader for the rest, so the
 * mail can be passed on without reading it twice – or { error }.
 */
export async function readHeader(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let head = new Uint8Array(0);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      // A mail without a body: all of it is header.
      return { header: bytesToBinary(head), chunks, reader, done: true };
    }
    chunks.push(value);
    if (head.length < HEADER_MAX + 3) {
      const room = HEADER_MAX + 3 - head.length;
      const add = value.subarray(0, room);
      const next = new Uint8Array(head.length + add.length);
      next.set(head);
      next.set(add, head.length);
      head = next;
    }
    const end = headerEnd(head);
    if (end >= 0) return { header: bytesToBinary(head.subarray(0, end)), chunks, reader, done: false };
    if (head.length >= HEADER_MAX + 3) {
      await reader.cancel().catch(() => {});
      return { error: 'header_too_large' };
    }
  }
}

/** The whole mail again as one stream: the chunks already read, then the rest. No copying. */
function restOf({ chunks, reader, done }) {
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (i < chunks.length) { controller.enqueue(chunks[i]); chunks[i] = null; i += 1; return; }
      if (done) { controller.close(); return; }
      const r = await reader.read();
      if (r.done) controller.close(); else controller.enqueue(r.value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The header checks (see the top of this file). Returns { ok: true, sig, subject,
 * hasAttachment } or { ok: false, reason }.
 */
export function checkHeaders(header, env, envelopeTo = '') {
  const headers = parseHeaders(header);
  if (envelopeTo && String(envelopeTo).trim().toLowerCase() !== PQ_ADDRESS) return { ok: false, reason: 'to' };
  const tos = headerValues(headers, 'to');
  if (tos.length !== 1) return { ok: false, reason: 'to' };
  const addrs = addressesOf(tos[0]);
  if (!addrs || addrs.length !== 1 || addrs[0] !== PQ_ADDRESS) return { ok: false, reason: 'to' };
  // Delivered-To lines from a mailbox the mail passed through before: a replay.
  for (const v of headerValues(headers, 'delivered-to')) {
    const a = addressesOf(v);
    if (!a || a.length !== 1 || a[0] !== PQ_ADDRESS) return { ok: false, reason: 'to' };
  }
  const sigs = headerValues(headers, 'dkim-signature').map(parseTagList)
    .filter((t) => t && isGeocachingDomain(t.d) && t.bh && signedHeaders(t).includes('to'));
  if (!sigs.length) return { ok: false, reason: 'no_signature' };
  // Only the top Authentication-Results header counts: the receiving server (Cloudflare)
  // adds it above anything the sender wrote. It must be readable without doubt.
  const auth = parseAuthResults(headerValues(headers, 'authentication-results')[0] || '');
  if (!auth) return { ok: false, reason: 'auth_unreadable' };
  const want = String(env.AUTHSERV_ID || '').trim().toLowerCase();
  if (want && auth.authservId !== want) return { ok: false, reason: 'authserv' };
  const sig = sigs.find((t) => dkimPassFor(auth, t.d));
  if (!sig) return { ok: false, reason: 'not_verified' };
  const subject = headerValues(headers, 'subject')[0] || '';
  const type = (headerValues(headers, 'content-type')[0] || '').toLowerCase();
  return { ok: true, sig, subject, hasAttachment: /^\s*multipart\/mixed\b/.test(type) };
}

/** Room for one more forward today? Counts it when there is. */
async function forwardAllowed(env, now) {
  let times = [];
  try {
    const list = JSON.parse((await env.PQ.get(FORWARD_KEY)) || '[]');
    if (Array.isArray(list)) times = list.filter((n) => typeof n === 'number' && now - n < DAY_MS);
  } catch { /* start again */ }
  if (times.length >= FORWARD_MAX) return false;
  times.push(now);
  await env.PQ.put(FORWARD_KEY, JSON.stringify(times), { expirationTtl: DAY_MS / 1000 + 60 });
  return true;
}

/**
 * Decide what to do with one mail and do it. Returns { outcome: 'kept' | 'forwarded' |
 * 'dropped', reason? } – the only thing that is logged (never sender, subject or content).
 */
export async function handleEmail(message, env) {
  const size = Number(message.rawSize);
  if (!Number.isFinite(size) || size > MAX_RAW) return { outcome: 'dropped', reason: 'too_large' };
  let read;
  try {
    read = await readHeader(message.raw);
  } catch {
    return { outcome: 'dropped', reason: 'unreadable' };
  }
  if (read.error) return { outcome: 'dropped', reason: read.error };
  const drop = (reason) => { read.reader.cancel().catch(() => {}); return { outcome: 'dropped', reason }; };
  const check = checkHeaders(read.header, env, message.to);
  if (!check.ok) return drop(check.reason);
  if (!env.PQ) return drop('no_storage');

  if (PQ_SUBJECT.test(decodeEncodedWords(check.subject))) {
    const id = (await sha256Hex(`${check.sig.d.toLowerCase()}|${check.sig.bh}`)).slice(0, 32);
    const key = `pq:${id}`;
    let page;
    try {
      page = await env.PQ.list({ prefix: 'pq:' });
    } catch {
      return drop('storage_failed');
    }
    if (page.keys.some((k) => k.name === key)) return drop('duplicate');
    if (page.keys.length >= PQ_MAX) return drop('full');
    const received = new Date().toISOString();
    const name = pqName(check.subject);
    try {
      if (check.hasAttachment) {
        await env.PQ.put(key, restOf(read), { expirationTtl: PQ_TTL, metadata: { kind: 'mail', name, received, size } });
      } else {
        read.reader.cancel().catch(() => {});
        await env.PQ.put(key, 'link-only', { expirationTtl: PQ_TTL, metadata: { kind: 'link', name, received } });
      }
    } catch {
      return { outcome: 'dropped', reason: 'storage_failed' };
    }
    return { outcome: 'kept', reason: check.hasAttachment ? 'mail' : 'link' };
  }

  if (!env.FORWARD_TO) return drop('no_forward_address');
  try {
    if (!(await forwardAllowed(env, Date.now()))) return drop('rate');
  } catch {
    return drop('storage_failed');
  }
  read.reader.releaseLock();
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
    'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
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

/** The server's key without the spaces or line break a pasted secret may carry. */
export const serverKey = (env) => (typeof env.API_KEY === 'string' ? env.API_KEY.trim() : '');

/**
 * True when the request carries "Authorization: Bearer <key>" with the right key (both
 * trimmed). Both are hashed first, then compared byte by byte without stopping early, so
 * the time taken says nothing about the key (nor its length).
 */
export async function keyMatches(header, secret) {
  const m = /^\s*Bearer[ ]+(\S+)\s*$/.exec(String(header || ''));
  const given = m ? m[1] : '';
  const want = String(secret ?? '').trim();
  const [a, b] = await Promise.all([sha256(given), sha256(want)]);
  let diff = given && want ? 0 : 1;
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
        kind: m.kind === 'mail' ? 'mail' : 'link',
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
  const { value, metadata } = await env.PQ.getWithMetadata(`pq:${id}`, { type: 'stream' });
  if (value === null) return json({ error: 'not_found' }, 404, cors);
  if (metadata?.kind !== 'mail') {
    await value.cancel?.().catch(() => {});
    return json({ error: 'link_only' }, 404, cors);
  }
  return new Response(value, {
    status: 200,
    headers: {
      'Content-Type': 'message/rfc822',
      'Content-Disposition': 'attachment',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...cors,
    },
  });
}

async function deletePq(id, env, cors) {
  if (!ID.test(id)) return json({ error: 'bad_request' }, 400, cors);
  await env.PQ.delete(`pq:${id}`);
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...cors } });
}

// ---------- Pictures (F-038) ----------

const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.intranet', '.corp', '.private'];
// The owner's own zone (the API itself, the app and anything INFRA runs there) and public
// "wildcard DNS" names that answer with any address written into them (10.0.0.1.nip.io).
const BLOCKED_DOMAINS = ['trythis.one', 'nip.io', 'sslip.io', 'xip.io', 'nip.direct', 'localtest.me', 'lvh.me', 'vcap.me', 'traefik.me', 'localhost.direct'];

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
 * localhost, names without a dot, local name endings, private IPv4 ranges, every IPv6
 * address written as a number, the owner's zone trythis.one (with every subdomain) and
 * wildcard-DNS names such as *.nip.io. A public name whose DNS points at a private address
 * is left to Cloudflare's edge, which does not connect a Worker's fetch to private or
 * internal addresses.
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
  if (BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return { error: 'url_not_allowed' };
  if (isPrivateIPv4(host)) return { error: 'url_not_allowed' };
  return { url };
}

const STATUS = { bad_url: 400, url_not_allowed: 400, not_an_image: 415, too_large: 413, timeout: 504, upstream_unreachable: 502, upstream_status: 502, too_many_redirects: 502 };

/** Read a stream to the end, at most max bytes; gives up as soon as signal aborts. */
async function readStream(stream, max, signal) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(new Error('timeout'));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => {});
  try {
    for (;;) {
      const { value, done } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      size += value.byteLength;
      if (size > max) throw new Error('too_large');
      chunks.push(value);
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw e;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

/**
 * Fetch a picture for the app: follows at most three redirects by hand (each new address is
 * checked again), needs an image/* answer and stops reading at PICTURE_MAX bytes or when the
 * time is up. Returns { bytes, type } or { error, status? }.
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
      bytes = res.body ? await readStream(res.body, PICTURE_MAX, controller.signal) : new Uint8Array(0);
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
  if (request.method !== 'GET' && request.method !== 'DELETE') return json({ error: 'method_not_allowed' }, 405, { ...cors, Allow: 'GET, DELETE, OPTIONS' });
  // A missing or short key on the server never lets anyone in.
  const secret = serverKey(env);
  if (secret.length < 32) return json({ error: 'not_configured' }, 500, cors);
  if (!(await keyMatches(request.headers.get('Authorization'), secret))) {
    return json({ error: 'unauthorized' }, 401, { ...cors, 'WWW-Authenticate': 'Bearer' });
  }
  const url = new URL(request.url);
  try {
    const m = /^\/pq\/([^/]+)$/.exec(url.pathname);
    if (request.method === 'DELETE') {
      if (m) return env.PQ ? await deletePq(m[1], env, cors) : json({ error: 'not_configured' }, 500, cors);
      return json({ error: 'method_not_allowed' }, 405, { ...cors, Allow: 'GET, OPTIONS' });
    }
    if (url.pathname === '/pq') return env.PQ ? await listPqs(env, cors) : json({ error: 'not_configured' }, 500, cors);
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
