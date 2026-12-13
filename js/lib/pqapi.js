// The owner's e-mail Worker (F-020, F-038) on pocketbrain-api.trythis.one: Pocket Query
// notices that came by e-mail (name, date and geocaching.com download link; no files), and
// listing pictures fetched for the hidden-clue search. Every call carries the personal key;
// nothing is sent until the app opens (with a key saved) or the user taps. No DOM:
// unit-tested with Node (fetch is passed in).

export const API_BASE = 'https://pocketbrain-api.trythis.one';
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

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
  too_large: 'The picture is larger than 5 MB.',
  not_an_image: 'That address is not a picture.',
  bad_url: 'That picture address cannot be fetched.',
  picture_failed: 'The picture server did not give the picture.',
  server: 'The Pocket Query service had a problem. Try again later.',
  bad_answer: 'The Pocket Query service gave an answer the app could not read.',
};

const BY_ERROR = {
  unauthorized: 'unauthorized', not_configured: 'not_configured',
  too_large: 'too_large', not_an_image: 'not_an_image', bad_url: 'bad_url', url_not_allowed: 'bad_url',
  timeout: 'timeout', upstream_unreachable: 'picture_failed', upstream_status: 'picture_failed', too_many_redirects: 'picture_failed',
  origin_not_allowed: 'blocked',
};

function codeFor(status, error) {
  if (BY_ERROR[error]) return BY_ERROR[error];
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'blocked';
  return 'server';
}

/**
 * An abort signal that fires after ms. AbortSignal.timeout is missing before iOS 16, so an
 * AbortController and a timer stand in; timedOut() tells a time-out from other errors.
 */
export function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    const signal = AbortSignal.timeout(ms);
    return { signal, timedOut: () => signal.aborted, clear: () => {} };
  }
  const controller = new AbortController();
  let fired = false;
  const timer = setTimeout(() => { fired = true; controller.abort(); }, ms);
  return { signal: controller.signal, timedOut: () => fired, clear: () => clearTimeout(timer) };
}

async function call(path, key, { fetchImpl = globalThis.fetch, timeout = 20000, online = globalThis.navigator?.onLine } = {}) {
  if (!key) throw new ApiError('no_key');
  if (online === false) throw new ApiError('offline');
  let res;
  const limit = timeoutSignal(timeout);
  try {
    res = await fetchImpl(`${API_BASE}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${String(key).trim()}` },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: limit.signal,
    });
  } catch (e) {
    // Outside Sweden the address answers with a block page without CORS headers: to the
    // browser that looks the same as no network at all.
    throw new ApiError(e?.name === 'TimeoutError' || limit.timedOut() ? 'timeout' : 'unreachable');
  } finally {
    limit.clear();
  }
  if (!res.ok) {
    let error = '';
    try { error = String((await res.json())?.error || ''); } catch { /* not JSON */ }
    throw new ApiError(codeFor(res.status, error), res.status);
  }
  return res;
}

// The only links ever shown: exactly geocaching.com's Pocket Query download address with a
// GUID. The app rebuilds the link from the GUID; an entry whose link differs is left out.
export const PQ_LINK_BASE = 'https://www.geocaching.com/pocket/downloadpq.ashx';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The download link for a GUID, or '' when it is not a GUID. */
export function pqDownloadLink(guid) {
  const g = String(guid || '');
  return GUID.test(g) ? `${PQ_LINK_BASE}?g=${g}` : '';
}

/**
 * The stored Pocket Query notices: [{ id, name, received, link }], newest first. id is the
 * download link's GUID; link is rebuilt from it. Entries that do not look right – an id
 * that is not a GUID, or a link that is not exactly the rebuilt one – are left out, so a
 * forged entry can never show anything but a real geocaching.com download link.
 */
export async function listPocketQueries(key, opts = {}) {
  const res = await call('/pq', key, opts);
  let body;
  try { body = await res.json(); } catch { throw new ApiError('bad_answer'); }
  if (!body || !Array.isArray(body.items)) throw new ApiError('bad_answer');
  return body.items
    .filter((i) => i && typeof i.id === 'string' && pqDownloadLink(i.id) && i.link === pqDownloadLink(i.id))
    .slice(0, 50)
    .map((i) => ({
      id: i.id,
      name: String(i.name || 'Pocket Query').replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 120) || 'Pocket Query',
      received: /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(String(i.received)) ? String(i.received) : '',
      link: pqDownloadLink(i.id),
    }))
    .sort((a, b) => b.received.localeCompare(a.received))
    .slice(0, 20);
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
  if (!type.startsWith('image/')) throw new ApiError('not_an_image');
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > PICTURE_MAX_BYTES) throw new ApiError('too_large');
  return new Blob([bytes], { type });
}

/** The English text for an error from this module (anything else counts as "unreachable"). */
export function apiErrorText(err) {
  return ERROR_TEXT[err?.code] || ERROR_TEXT.unreachable;
}
