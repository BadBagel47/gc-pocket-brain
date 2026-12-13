// The owner's e-mail Worker (F-020, F-038) on pocketbrain-api.trythis.one: Pocket Queries
// that came by e-mail, and listing pictures fetched for the hidden-clue search. Every
// call carries the personal key; nothing is sent until the app opens (with a key saved)
// or the user taps. A stored Pocket Query is the raw mail; the app verifies its DKIM
// signature itself (js/lib/dkim.js) with the key looked up here over DNS-over-HTTPS.
// No DOM: unit-tested with Node (fetch is passed in).

export const API_BASE = 'https://pocketbrain-api.trythis.one';
export const DOH_URL = 'https://cloudflare-dns.com/dns-query';
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;
export const MAIL_MAX_BYTES = 26 * 1024 * 1024;

/** A failed call. code is one of the keys of ERROR_TEXT. */
export class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/** Plain words for each error (English; translated where shown). */
export const ERROR_TEXT = {
  no_key: 'No key saved. Add it in Settings.',
  offline: 'No connection. Try again when you have coverage.',
  unreachable: 'Could not reach the Pocket Query service. Check the connection. The service only answers in Sweden.',
  timeout: 'The Pocket Query service did not answer in time. Try again.',
  unauthorized: 'The key was not accepted. Check the key in Settings.',
  blocked: 'The Pocket Query service refused the request. It only answers in Sweden.',
  not_configured: 'The Pocket Query service is not set up yet.',
  not_found: 'That Pocket Query is no longer stored. They are kept for 7 days.',
  link_only: 'This Pocket Query came only as a link. Download it on geocaching.com.',
  not_verified: 'This Pocket Query could not be verified and was not imported.',
  dns_failed: 'Could not check that the Pocket Query really came from geocaching.com. Try again when you have coverage.',
  too_large: 'The picture is larger than 5 MB.',
  not_an_image: 'That address is not a picture.',
  bad_url: 'That picture address cannot be fetched.',
  picture_failed: 'The picture server did not give the picture.',
  server: 'The Pocket Query service had a problem. Try again later.',
  bad_answer: 'The Pocket Query service gave an answer the app could not read.',
};

const BY_ERROR = {
  unauthorized: 'unauthorized', not_configured: 'not_configured', not_found: 'not_found', link_only: 'link_only',
  too_large: 'too_large', not_an_image: 'not_an_image', bad_url: 'bad_url', url_not_allowed: 'bad_url',
  timeout: 'timeout', upstream_unreachable: 'picture_failed', upstream_status: 'picture_failed', too_many_redirects: 'picture_failed',
  origin_not_allowed: 'blocked',
};

function codeFor(status, error) {
  if (BY_ERROR[error]) return BY_ERROR[error];
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'blocked';
  if (status === 404) return 'not_found';
  return 'server';
}

/**
 * A signal that aborts after ms milliseconds, and whether that happened. AbortSignal.timeout
 * is missing before iOS 16, so a plain AbortController and a timer stand in for it.
 */
export function timeoutSignal(ms) {
  const controller = new AbortController();
  const state = { timedOut: false };
  const timer = setTimeout(() => { state.timedOut = true; controller.abort(); }, ms);
  return { signal: controller.signal, timedOut: () => state.timedOut, done: () => clearTimeout(timer) };
}

async function call(path, key, { fetchImpl = globalThis.fetch, timeout = 20000, online = globalThis.navigator?.onLine, method = 'GET' } = {}) {
  if (!key) throw new ApiError('no_key');
  if (online === false) throw new ApiError('offline');
  let res;
  const limit = timeoutSignal(timeout);
  try {
    res = await fetchImpl(`${API_BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${String(key).trim()}` },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: limit.signal,
    });
  } catch (e) {
    limit.done();
    // Outside Sweden the address answers with a block page without CORS headers: to the
    // browser that looks the same as no network at all.
    throw new ApiError(limit.timedOut() || e?.name === 'TimeoutError' ? 'timeout' : 'unreachable');
  }
  // The timer keeps running while the body is read (a stalled download ends as a timeout).
  res.finishTimer = limit.done;
  res.timedOut = limit.timedOut;
  if (!res.ok) {
    let error = '';
    try { error = String((await res.json())?.error || ''); } catch { /* not JSON */ }
    limit.done();
    throw new ApiError(codeFor(res.status, error), res.status);
  }
  return res;
}

const ID = /^[a-z0-9]{8,40}$/;

/** Read a response's body; a body that stops coming in time is a timeout. */
async function body(res, read) {
  try {
    return await read();
  } catch {
    throw new ApiError(res.timedOut?.() ? 'timeout' : 'unreachable');
  } finally {
    res.finishTimer?.();
  }
}

/**
 * The stored Pocket Queries: [{ id, kind: 'mail' | 'link', name, received, size }], newest first.
 * Entries that do not look right are left out.
 */
export async function listPocketQueries(key, opts = {}) {
  const res = await call('/pq', key, opts);
  let data;
  try { data = await body(res, () => res.json()); } catch (e) { throw e?.code === 'timeout' ? e : new ApiError('bad_answer'); }
  if (!data || !Array.isArray(data.items)) throw new ApiError('bad_answer');
  return data.items
    .filter((i) => i && ID.test(String(i.id)) && (i.kind === 'mail' || i.kind === 'link'))
    .map((i) => ({
      id: String(i.id),
      kind: i.kind,
      name: String(i.name || 'Pocket Query').replace(/[\u0000-\u001f]/g, ' ').slice(0, 120),
      received: /^\d{4}-\d{2}-\d{2}T/.test(String(i.received)) ? String(i.received) : '',
      size: Math.max(0, Number(i.size) || 0),
    }))
    .sort((a, b) => b.received.localeCompare(a.received));
}

/** One stored Pocket Query: the raw mail as it came, as bytes (not verified yet). */
export async function downloadPocketQuery(key, id, opts = {}) {
  if (!ID.test(String(id))) throw new ApiError('not_found');
  const res = await call(`/pq/${id}`, key, { timeout: 90000, ...opts });
  const bytes = new Uint8Array(await body(res, () => res.arrayBuffer()));
  if (bytes.byteLength > MAIL_MAX_BYTES) throw new ApiError('bad_answer');
  return bytes;
}

/** Remove a stored Pocket Query from the service (once imported or refused). */
export async function deletePocketQuery(key, id, opts = {}) {
  if (!ID.test(String(id))) throw new ApiError('not_found');
  const res = await call(`/pq/${id}`, key, { method: 'DELETE', ...opts });
  res.finishTimer?.();
}

/** Text of a TXT record in a DNS-over-HTTPS JSON answer: "a" "b" → ab (escapes undone). */
export function txtData(data) {
  const s = String(data || '');
  if (!s.startsWith('"')) return s;
  let out = '';
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(s))) out += m[1].replace(/\\(\d{3}|.)/g, (_, x) => (x.length === 3 ? String.fromCharCode(Number(x)) : x));
  return out;
}

/**
 * The TXT records of a DNS name, looked up over HTTPS (Cloudflare's resolver, JSON API).
 * A name that does not exist gives []; no answer at all throws ApiError('dns_failed').
 */
export async function lookupTxt(name, { fetchImpl = globalThis.fetch, timeout = 15000 } = {}) {
  const limit = timeoutSignal(timeout);
  try {
    const res = await fetchImpl(`${DOH_URL}?name=${encodeURIComponent(name)}&type=TXT`, {
      method: 'GET',
      headers: { Accept: 'application/dns-json' },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: limit.signal,
    });
    if (!res.ok) throw new Error('status');
    const data = await res.json();
    if (data?.Status === 3) return []; // NXDOMAIN
    if (data?.Status !== 0) throw new Error('dns');
    return (Array.isArray(data.Answer) ? data.Answer : []).filter((a) => a && a.type === 16).map((a) => txtData(a.data));
  } catch {
    throw new ApiError('dns_failed');
  } finally {
    limit.done();
  }
}

/** True for an address the Worker may be asked to fetch (http or https). */
export function isPictureUrl(url) {
  try {
    const u = new URL(String(url));
    return (u.protocol === 'https:' || u.protocol === 'http:') && String(url).length <= 2048;
  } catch {
    return false;
  }
}

/** A listing picture fetched through the Worker, as a Blob of at most 5 MB. */
export async function fetchListingPicture(key, url, opts = {}) {
  if (!isPictureUrl(url)) throw new ApiError('bad_url');
  const res = await call(`/picture?url=${encodeURIComponent(url)}`, key, { timeout: 30000, ...opts });
  const type = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!type.startsWith('image/')) { res.finishTimer?.(); throw new ApiError('not_an_image'); }
  const bytes = await body(res, () => res.arrayBuffer());
  if (bytes.byteLength > PICTURE_MAX_BYTES) throw new ApiError('too_large');
  return new Blob([bytes], { type });
}

/** The English text for an error from this module (anything else counts as "unreachable"). */
export function apiErrorText(err) {
  return ERROR_TEXT[err?.code] || ERROR_TEXT.unreachable;
}
