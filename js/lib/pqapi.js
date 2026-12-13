// The owner's e-mail Worker (F-020, F-038) on pocketbrain-api.trythis.one: Pocket Queries
// that came by e-mail, and listing pictures fetched for the hidden-clue search. Every
// call carries the personal key; nothing is sent until the app opens (with a key saved)
// or the user taps. No DOM: unit-tested with Node (fetch is passed in).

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
  not_found: 'That Pocket Query is no longer stored. They are kept for 7 days.',
  link_only: 'This Pocket Query came only as a link. Download it on geocaching.com.',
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

async function call(path, key, { fetchImpl = globalThis.fetch, timeout = 20000, online = globalThis.navigator?.onLine } = {}) {
  if (!key) throw new ApiError('no_key');
  if (online === false) throw new ApiError('offline');
  let res;
  try {
    res = await fetchImpl(`${API_BASE}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    // Outside Sweden the address answers with a block page without CORS headers: to the
    // browser that looks the same as no network at all.
    throw new ApiError(e?.name === 'TimeoutError' ? 'timeout' : 'unreachable');
  }
  if (!res.ok) {
    let error = '';
    try { error = String((await res.json())?.error || ''); } catch { /* not JSON */ }
    throw new ApiError(codeFor(res.status, error), res.status);
  }
  return res;
}

const ID = /^[a-z0-9]{8,40}$/;

/**
 * The stored Pocket Queries: [{ id, kind: 'zip' | 'link', name, received, size }], newest first.
 * Entries that do not look right are left out.
 */
export async function listPocketQueries(key, opts = {}) {
  const res = await call('/pq', key, opts);
  let body;
  try { body = await res.json(); } catch { throw new ApiError('bad_answer'); }
  if (!body || !Array.isArray(body.items)) throw new ApiError('bad_answer');
  return body.items
    .filter((i) => i && ID.test(String(i.id)) && (i.kind === 'zip' || i.kind === 'link'))
    .map((i) => ({
      id: String(i.id),
      kind: i.kind,
      name: String(i.name || 'Pocket Query').replace(/[\u0000-\u001f]/g, ' ').slice(0, 120),
      received: /^\d{4}-\d{2}-\d{2}T/.test(String(i.received)) ? String(i.received) : '',
      size: Math.max(0, Number(i.size) || 0),
    }))
    .sort((a, b) => b.received.localeCompare(a.received));
}

/** One stored Pocket Query zip as a Blob. */
export async function downloadPocketQuery(key, id, opts = {}) {
  if (!ID.test(String(id))) throw new ApiError('not_found');
  const res = await call(`/pq/${id}`, key, { timeout: 60000, ...opts });
  return new Blob([await res.arrayBuffer()], { type: 'application/zip' });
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
