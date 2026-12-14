// Cache folders and imported geocaching.com caches, stored on the device in
// IndexedDB (with an in-memory fallback when IndexedDB is unavailable, e.g.
// some private modes).

const DB_NAME = 'pocket-brain';
const DB_VERSION = 3;
const STORE = 'caches'; // the user's own folders
const GC = 'gc'; // imported caches: list fields plus the user's status, keyed by GC code
const GC_DETAIL = 'gcdetail'; // imported caches: description, hint, logs (big), keyed by GC code
const GC_USER = 'gcuser'; // the user's marks on imported caches (solved, found, corrected); kept when imports are removed
const GC_PICS = 'gcpics'; // listing pictures fetched for the hidden-clue search (F-038); never in backups
const STORES = [STORE, GC, GC_DETAIL, GC_USER, GC_PICS];

let dbPromise = null;
let memory = null; // { storeName: Map } used when IndexedDB cannot be opened

function useMemory() {
  memory = Object.fromEntries(STORES.map((n) => [n, new Map()]));
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) { useMemory(); resolve(null); return; }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      useMemory(); resolve(null); return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(GC)) db.createObjectStore(GC, { keyPath: 'code' });
      if (!db.objectStoreNames.contains(GC_DETAIL)) db.createObjectStore(GC_DETAIL, { keyPath: 'code' });
      if (!db.objectStoreNames.contains(GC_USER)) db.createObjectStore(GC_USER, { keyPath: 'code' });
      if (!db.objectStoreNames.contains(GC_PICS)) db.createObjectStore(GC_PICS, { keyPath: 'id' }).createIndex('code', 'code');
    };
    req.onsuccess = () => {
      const db = req.result;
      // A closed connection (e.g. iOS after the app was in the background) is reopened next time.
      db.onclose = () => { dbPromise = null; };
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      // A newer version of the app has already upgraded the data: never fall back to
      // memory here, or edits made in this (old) page would be lost.
      if (req.error && req.error.name === 'VersionError') {
        dbPromise = null;
        reject(new Error('A newer version of Pocket Brain is open. Reload this page.'));
        return;
      }
      useMemory(); resolve(null);
    };
    // Another open tab still uses the old version and did not close its connection.
    req.onblocked = () => {
      globalThis.dispatchEvent?.(new CustomEvent('pb-db-blocked'));
    };
  });
  return dbPromise;
}

function tx(db, names, mode, fn) {
  return new Promise((resolve, reject) => {
    let t;
    try {
      t = db.transaction(names, mode);
    } catch (e) {
      reject(e);
      return;
    }
    const stores = Array.isArray(names) ? names.map((n) => t.objectStore(n)) : [t.objectStore(names)];
    let result;
    try {
      Promise.resolve(fn(...stores, (r) => { result = r; })).catch((e) => { try { t.abort(); } catch { /* done */ } reject(e); });
    } catch (e) {
      // Nothing from a half-done change is kept.
      try { t.abort(); } catch { /* already finished */ }
      reject(e);
    }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/**
 * Run a transaction on one store (or several, given as an array); if the
 * connection was lost, reopen it once and retry. fn gets the store(s) and then
 * a done(result) callback.
 */
async function run(mode, fn, names = STORE) {
  const db = await openDb();
  if (!db) return null;
  try {
    return await tx(db, names, mode, fn);
  } catch (e) {
    if (e && e.name === 'QuotaExceededError') throw e;
    dbPromise = null;
    const again = await openDb();
    if (!again) throw e;
    return tx(again, names, mode, fn);
  }
}

/** True when data is only kept in memory for this visit. */
export async function isMemoryOnly() {
  await openDb();
  return memory !== null;
}

export async function listCaches() {
  await openDb();
  let items;
  if (memory) items = [...memory[STORE].values()].map((c) => structuredClone(c));
  else {
    items = await run('readonly', (store, done) => {
      const req = store.getAll();
      req.onsuccess = () => done(req.result);
    });
  }
  return (items || []).map(sanitiseCache).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getCache(id) {
  await openDb();
  if (memory) return sanitiseCache(structuredClone(memory[STORE].get(id) ?? null));
  const item = await run('readonly', (store, done) => {
    const req = store.get(id);
    req.onsuccess = () => done(req.result ?? null);
  });
  return sanitiseCache(item);
}

/**
 * Save a cache folder. The object is stored as it is at the moment of the call
 * (IndexedDB copies it), so the caller can keep editing the same object.
 * keepTime keeps updatedAt (used when restoring a backup).
 */
export async function saveCache(cache, { keepTime = false } = {}) {
  if (!keepTime) cache.updatedAt = Date.now();
  await openDb();
  if (memory) { memory[STORE].set(cache.id, structuredClone(cache)); return cache; }
  await run('readwrite', (store) => { store.put(cache); });
  requestPersistence();
  return cache;
}

export async function deleteCache(id) {
  await openDb();
  if (memory) { memory[STORE].delete(id); return; }
  await run('readwrite', (store) => { store.delete(id); });
}

let persistAsked = false;
/** Ask the browser not to clear the saved caches when space is short (once per visit). */
async function requestPersistence() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  try { await navigator.storage.persist(); } catch { /* not supported */ }
}

/** True if the browser has promised to keep the data. */
export async function isPersisted() {
  try { return Boolean(await navigator.storage?.persisted?.()); } catch { return false; }
}

const STATUS = ['in-progress', 'solved', 'found'];
const str = (v, max = 20000) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Make a stored or imported folder safe to use: right types everywhere. Returns null if unusable. */
export function sanitiseCache(c) {
  if (!isObj(c) || typeof c.id !== 'string' || !c.id) return null;
  return {
    id: c.id.slice(0, 100),
    code: str(c.code, 20),
    name: str(c.name, 200),
    type: str(c.type, 40) || 'Mystery',
    status: STATUS.includes(c.status) ? c.status : 'in-progress',
    notes: str(c.notes),
    listed: str(c.listed, 200),
    formula: str(c.formula, 1000),
    pasteText: str(c.pasteText),
    values: Array.isArray(c.values) ? c.values.filter(isObj).map((v) => ({
      letter: str(v.letter, 1).toUpperCase(), label: str(v.label, 200), value: str(v.value, 40), stage: str(v.stage, 100),
    })).filter((v) => /^[A-ZÅÄÖ]$/.test(v.letter)) : [],
    stages: Array.isArray(c.stages) ? c.stages.filter(isObj).map((s) => ({ id: str(s.id, 100), name: str(s.name, 200) })).filter((s) => s.id) : [],
    photos: Array.isArray(c.photos) ? c.photos.filter((p) => isObj(p) && typeof Blob !== 'undefined' && p.blob instanceof Blob)
      .map((p) => ({ id: str(p.id, 100), type: str(p.type, 40), takenAt: Number(p.takenAt) || 0, blob: p.blob })) : [],
    final: str(c.final, 200),
    createdAt: Number(c.createdAt) || Date.now(),
    updatedAt: Number(c.updatedAt) || 0,
  };
}

/** True for a folder nobody has typed anything into. */
export function isEmptyCache(c) {
  return !c.code && !c.name && !c.notes && !c.listed && !c.formula && !c.pasteText && !c.final
    && !(c.photos || []).length && !(c.values || []).some((v) => v.value || v.label);
}

/** A new, empty cache folder. */
export function newCache(fields = {}) {
  const id = (globalThis.crypto?.randomUUID?.() || `c${Date.now()}${Math.random().toString(36).slice(2)}`);
  return {
    id,
    code: '',
    name: '',
    type: 'Mystery',
    status: 'in-progress', // in-progress | solved | found
    notes: '',
    listed: '', // listed (posted) coordinates as typed
    formula: '',
    values: [], // [{ letter, label, value, stage }]
    stages: [], // [{ id, name }]
    photos: [], // [{ id, blob, type, takenAt }]
    final: '', // final coordinate text, kept when solved
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...fields,
  };
}

// ---------- Imported caches (geocaching.com GPX) ----------

const GC_STATUS = ['none', 'solved', 'found', 'dnf'];

async function getAllFrom(name) {
  await openDb();
  if (memory) return [...memory[name].values()].map((x) => structuredClone(x));
  return (await run('readonly', (store, done) => {
    const req = store.getAll();
    req.onsuccess = () => done(req.result);
  }, name)) || [];
}

async function getFrom(name, key) {
  await openDb();
  if (memory) return structuredClone(memory[name].get(key) ?? null);
  return run('readonly', (store, done) => {
    const req = store.get(key);
    req.onsuccess = () => done(req.result ?? null);
  }, name);
}

function cleanUser(u) {
  if (!isObj(u) || typeof u.code !== 'string' || !/^[A-Z0-9]{3,12}$/.test(u.code)) return null;
  return {
    code: u.code,
    status: GC_STATUS.includes(u.status) ? u.status : '',
    corrected: Boolean(u.corrected),
    // F-022: the user's own field note, the listed coordinate typed in for a
    // corrected cache, the order of the waypoints, and waypoints added by hand.
    note: typeof u.note === 'string' ? u.note.slice(0, 5000) : '',
    listed: typeof u.listed === 'string' ? u.listed.slice(0, 100) : '',
    order: Array.isArray(u.order) ? u.order.filter((x) => typeof x === 'string' && x.length <= 40).slice(0, 200) : [],
    extra: Array.isArray(u.extra) ? u.extra.map(cleanExtra).filter(Boolean).slice(0, 50) : [],
    statusAt: Number(u.statusAt) || 0,
    updatedAt: Number(u.updatedAt) || 0,
    // F-019: field notes. The log type chosen next to the note, a Needs maintenance
    // tick with its own text, when the visit was, and what the last export held.
    logType: LOG_TYPE.includes(u.logType) ? u.logType : '',
    nm: Boolean(u.nm),
    nmText: typeof u.nmText === 'string' ? u.nmText.slice(0, 2000) : '',
    logAt: Number(u.logAt) || 0,
    nmAt: Number(u.nmAt) || 0,
    logManual: Boolean(u.logManual), // the log type was chosen by hand: a status tap leaves it
    cacheType: typeof u.cacheType === 'string' ? u.cacheType.slice(0, 60) : '', // for "Attended" after imports are removed
    exportedSig: typeof u.exportedSig === 'string' ? u.exportedSig.slice(0, 20000) : '',
    exportedAt: Number(u.exportedAt) || 0,
  };
}

const LOG_TYPE = ['found', 'dnf', 'note'];
// The log type a status suggests: marking a cache found or not found picks the log for it.
const STATUS_LOG = { found: 'found', dnf: 'dnf' };

function cleanExtra(w) {
  if (!isObj(w) || typeof w.id !== 'string' || !/^x[0-9a-z]{1,20}$/.test(w.id)) return null;
  const lat = Number(w.lat);
  const lon = Number(w.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { id: w.id, name: typeof w.name === 'string' ? w.name.slice(0, 100) : '', lat, lon };
}

/** True if the user has stored anything about this imported cache. */
function hasUserData(u) {
  return Boolean(u && (u.status || u.corrected || u.note || u.listed || u.order.length || u.extra.length || u.logType || u.nm));
}

/** Imported caches (list fields only), with the user's marks merged in as `user`. */
export async function listImported() {
  const [items, users] = await Promise.all([getAllFrom(GC), getAllFrom(GC_USER)]);
  const marks = new Map(users.map(cleanUser).filter(Boolean).map((u) => [u.code, u]));
  return items.map((c) => ({ ...c, user: marks.get(c.code) || null }));
}

/** One imported cache with its description, hint and logs, or null. */
export async function getImported(code) {
  const [summary, detail, user] = await Promise.all([getFrom(GC, code), getFrom(GC_DETAIL, code), getFrom(GC_USER, code)]);
  if (!summary) return null;
  return { ...summary, detail: detail || { code }, user: cleanUser(user) };
}

/** True if a cache with this code has been imported. */
export async function hasImported(code) {
  if (!code) return false;
  return Boolean(await getFrom(GC, code));
}

/** Set the user's mark on an imported cache: { status?, corrected? }. */
// Changes to marks run one after another, so two quick changes (e.g. a note
// saved on blur and a status tap) never overwrite each other.
let markChain = Promise.resolve();

export function setImportedMark(code, changes) {
  const run = markChain.then(() => applyMark(code, changes));
  markChain = run.catch(() => {});
  return run;
}

async function applyMark(code, changes) {
  const old = cleanUser(await getFrom(GC_USER, code)) || cleanUser({ code });
  const statusChanged = 'status' in changes && changes.status !== old.status;
  const now = Date.now();
  const extra = statusChanged ? { statusAt: now } : {};
  // A new status sets the log type it suggests, unless the user chose another one.
  if (statusChanged && !('logType' in changes) && !old.logManual && (!old.logType || old.logType === STATUS_LOG[old.status])) {
    extra.logType = STATUS_LOG[changes.status] || '';
  }
  const logType = extra.logType ?? changes.logType ?? old.logType;
  // The time of the visit: when the cache was marked found / not found, else when the log was chosen.
  if (logType && logType !== old.logType) {
    const status = changes.status ?? old.status;
    extra.logAt = STATUS_LOG[status] === logType && !statusChanged && old.statusAt ? old.statusAt : now;
  }
  if ('nm' in changes && changes.nm && !old.nm) extra.nmAt = now;
  const next = cleanUser({ ...old, ...changes, ...extra, code, updatedAt: now });
  if (!next) return null;
  await putAll(GC_USER, [next]);
  return next;
}

/** All the user's marks on imported caches, also for caches no longer imported. */
export async function listMarks() {
  await markChain; // saves queued a moment ago (e.g. a note on blur) are read too
  return (await getAllFrom(GC_USER)).map(cleanUser).filter(Boolean);
}

/** Remember what a field notes export held (F-019): items [{ code, sig }]. */
export async function markExported(items) {
  const now = Date.now();
  const run = markChain.then(async () => {
    const marks = [];
    for (const { code, sig } of items) {
      const old = cleanUser(await getFrom(GC_USER, code));
      if (old) marks.push({ ...old, exportedSig: sig, exportedAt: now });
    }
    if (marks.length) await putAll(GC_USER, marks);
  });
  markChain = run.catch(() => {});
  return run;
}

async function putAll(name, items) {
  await openDb();
  if (memory) { for (const x of items) memory[name].set(x.code, structuredClone(x)); return; }
  await run('readwrite', (store) => { for (const x of items) store.put(x); }, name);
  requestPersistence();
}

/**
 * Save parsed caches ({ summary, detail } from gpx.js). A cache already
 * imported is replaced with the newer file data; the user's marks are kept.
 * markSolved marks every cache in the file as solved, with corrected coordinates.
 * Returns { added, updated }.
 */
export async function saveImported(caches, { markSolved = false, source = '', orphans = [] } = {}) {
  const now = Date.now();
  const [existing, users] = await Promise.all([getAllFrom(GC), getAllFrom(GC_USER)]);
  const known = new Map(existing.map((c) => [c.code, c]));
  const marks = new Map(users.map(cleanUser).filter(Boolean).map((u) => [u.code, u]));
  const summaries = [];
  const details = [];
  const newMarks = [];
  let added = 0;
  for (const { summary, detail } of caches) {
    if (!summary?.code) continue;
    const before = known.get(summary.code);
    // A file without the waypoints file keeps the waypoints imported earlier.
    const waypoints = summary.waypoints?.length ? summary.waypoints : before?.waypoints || [];
    // A later file may no longer hold the publish log (only the five latest logs come): keep the date.
    const published = summary.published || before?.published || '';
    summaries.push({ ...summary, waypoints, published, importedAt: now, source: String(source).slice(0, 200) });
    details.push(detail);
    if (!before) added += 1;
    const mark = marks.get(summary.code);
    if (markSolved) {
      // Keep the user's note, waypoints and order; only the status and "corrected" change.
      newMarks.push(cleanUser({ ...(mark || {}), code: summary.code, status: mark?.status === 'found' || summary.foundInFile ? 'found' : 'solved', corrected: true, updatedAt: now }));
    } else if (mark && mark.status !== 'found' && mark.status !== '' && summary.foundInFile && !before?.foundInFile) {
      newMarks.push({ ...mark, status: 'found', updatedAt: now }); // found on geocaching.com since
    }
  }
  // Waypoints whose cache was imported earlier (e.g. a waypoints file on its own).
  const inFile = new Set(summaries.map((x) => x.code));
  const updated = new Map();
  let attached = 0;
  for (const w of orphans) {
    if (inFile.has(w.parent) || !known.has(w.parent)) continue;
    const target = updated.get(w.parent) || { ...known.get(w.parent), waypoints: [...(known.get(w.parent).waypoints || [])] };
    target.waypoints = [...target.waypoints.filter((x) => x.id !== w.id), w];
    updated.set(w.parent, target);
    attached += 1;
  }
  for (const t of updated.values()) {
    t.waypoints.sort((a, b) => a.prefix.localeCompare(b.prefix, 'en', { numeric: true }) || a.name.localeCompare(b.name));
    summaries.push(t);
  }
  await openDb();
  if (memory) {
    for (const x of summaries) memory[GC].set(x.code, structuredClone(x));
    for (const x of details) memory[GC_DETAIL].set(x.code, structuredClone(x));
    for (const x of newMarks) memory[GC_USER].set(x.code, structuredClone(x));
  } else {
    await run('readwrite', (gc, gcDetail, gcUser) => {
      for (const x of summaries) gc.put(x);
      for (const x of details) gcDetail.put(x);
      for (const x of newMarks) gcUser.put(x);
    }, [GC, GC_DETAIL, GC_USER]);
    requestPersistence();
  }
  return { added, updated: summaries.length - added - updated.size, waypoints: attached };
}

/**
 * Remove all imported caches and the pictures kept for them (F-038). The user's
 * solved/found marks are kept for a later import.
 */
export async function clearImported() {
  await openDb();
  if (memory) { memory[GC].clear(); memory[GC_DETAIL].clear(); memory[GC_PICS].clear(); return; }
  await run('readwrite', (gc, gcDetail, pics) => { gc.clear(); gcDetail.clear(); pics.clear(); }, [GC, GC_DETAIL, GC_PICS]);
}

// ---------- Listing pictures (F-038) ----------
// Pictures fetched for the hidden-clue search are kept for use without coverage: at most
// PICTURES_MAX_BYTES in all, the oldest removed first. They are removed with the imported
// caches and are never part of a backup.

export const PICTURES_MAX_BYTES = 200 * 1024 * 1024;
export const PICTURES_PER_CACHE = 30;
const pictureId = (code, url) => `${code} ${url}`;

/** A kept picture { id, code, url, name, type, size, blob, savedAt }, or null. */
export async function getPicture(code, url) {
  await openDb();
  const id = pictureId(code, url);
  if (memory) { const p = memory[GC_PICS].get(id); return p ? { ...p } : null; }
  return run('readonly', (store, done) => {
    const req = store.get(id);
    req.onsuccess = () => done(req.result ?? null);
  }, GC_PICS);
}

/** All kept pictures of one cache. */
export async function listPictures(code) {
  await openDb();
  if (memory) return [...memory[GC_PICS].values()].filter((p) => p.code === code).map((p) => ({ ...p }));
  return (await run('readonly', (store, done) => {
    const req = store.index('code').getAll(code);
    req.onsuccess = () => done(req.result);
  }, GC_PICS)) || [];
}

/**
 * Keep a picture of an imported cache. Then the oldest pictures of the same cache are
 * removed until it has at most maxPerCache (Q19: 30), and the oldest of all until they
 * together take at most maxBytes. Returns the kept record.
 */
export async function savePicture({ code, url, name = '', type = '', blob }, { maxBytes = PICTURES_MAX_BYTES, maxPerCache = PICTURES_PER_CACHE } = {}) {
  await openDb();
  const rec = {
    id: pictureId(code, url), code: String(code), url: String(url), name: String(name).slice(0, 200),
    type: String(type || blob?.type || '').slice(0, 80), size: blob?.size || 0, blob, savedAt: Date.now(),
  };
  if (memory) {
    memory[GC_PICS].set(rec.id, rec);
  } else {
    await run('readwrite', (store) => { store.put(rec); }, GC_PICS);
    requestPersistence();
  }
  const mine = (await listPictures(rec.code)).sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
  const extra = mine.filter((p) => p.id !== rec.id).slice(0, Math.max(0, mine.length - maxPerCache)).map((p) => p.id);
  if (extra.length) {
    if (memory) for (const id of extra) memory[GC_PICS].delete(id);
    else await run('readwrite', (store) => { for (const id of extra) store.delete(id); }, GC_PICS);
  }
  await prunePictures(maxBytes, rec.id);
  return { ...rec };
}

/** Remove the oldest pictures (never `keep`) until the rest take at most maxBytes. */
async function prunePictures(maxBytes, keep) {
  let all;
  if (memory) all = [...memory[GC_PICS].values()];
  else {
    all = (await run('readonly', (store, done) => {
      const req = store.getAll();
      req.onsuccess = () => done(req.result.map((p) => ({ id: p.id, size: p.size || 0, savedAt: p.savedAt || 0 })));
    }, GC_PICS)) || [];
  }
  let total = all.reduce((n, p) => n + (p.size || 0), 0);
  const gone = [];
  for (const p of [...all].sort((a, b) => a.savedAt - b.savedAt)) {
    if (total <= maxBytes) break;
    if (p.id === keep) continue;
    gone.push(p.id);
    total -= p.size || 0;
  }
  if (!gone.length) return;
  if (memory) { for (const id of gone) memory[GC_PICS].delete(id); return; }
  await run('readwrite', (store) => { for (const id of gone) store.delete(id); }, GC_PICS);
}

// ---------- Backup ----------

async function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(url) {
  const res = await fetch(url);
  return res.blob();
}

/** All cache folders as one JSON text (photos included as data URLs). */
export async function exportBackup() {
  const caches = await listCaches();
  const out = [];
  for (const c of caches) {
    const photos = [];
    for (const p of c.photos || []) {
      photos.push({ ...p, blob: undefined, dataUrl: p.blob ? await blobToDataUrl(p.blob) : null });
    }
    out.push({ ...c, photos });
  }
  // The user's marks on imported caches (not the geocaching.com data itself).
  const marks = (await getAllFrom(GC_USER)).map(cleanUser).filter(hasUserData);
  return JSON.stringify({ app: 'pocket-brain', format: 1, exportedAt: new Date().toISOString(), caches: out, marks });
}

const SAFE_IMAGE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/;

/**
 * Restore from a backup text. Everything is checked before anything is written.
 * A folder that also exists on this device is only replaced if the backup copy
 * is newer. Returns { added, replaced, keptNewer }. Throws on a file that is not a backup.
 */
export async function importBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not a Pocket Brain backup.'); }
  if (!isObj(data) || data.app !== 'pocket-brain' || !Array.isArray(data.caches)) throw new Error('This file is not a Pocket Brain backup.');

  const incoming = [];
  for (const raw of data.caches) {
    if (!isObj(raw)) continue;
    const photos = [];
    for (const p of Array.isArray(raw.photos) ? raw.photos : []) {
      // Only ordinary pictures: an SVG "photo" could run scripts.
      if (isObj(p) && typeof p.dataUrl === 'string' && SAFE_IMAGE.test(p.dataUrl)) {
        photos.push({ id: str(p.id, 100), type: p.dataUrl.slice(5, p.dataUrl.indexOf(';')), takenAt: Number(p.takenAt) || 0, blob: await dataUrlToBlob(p.dataUrl) });
      }
    }
    const clean = sanitiseCache({ ...raw, photos: [] });
    if (clean) incoming.push({ ...clean, photos });
  }
  if (!incoming.length && data.caches.length) throw new Error('The backup file has no folders that could be read.');
  const incomingMarks = (Array.isArray(data.marks) ? data.marks : []).map(cleanUser).filter(Boolean);

  const existing = new Map((await listCaches()).map((c) => [c.id, c]));
  const result = { added: 0, replaced: 0, keptNewer: 0 };
  for (const c of incoming) {
    const mine = existing.get(c.id);
    if (mine && (mine.updatedAt || 0) > (c.updatedAt || 0)) { result.keptNewer += 1; continue; }
    await saveCache(c, { keepTime: true });
    if (mine) result.replaced += 1; else result.added += 1;
  }
  // Marks on imported caches: the newer one wins.
  const myMarks = new Map((await getAllFrom(GC_USER)).map(cleanUser).filter(Boolean).map((u) => [u.code, u]));
  // What a field notes export held follows the latest export on either side (F-019),
  // so restoring a backup never makes logs look new again.
  const newerMarks = [];
  for (const u of incomingMarks) {
    const mine = myMarks.get(u.code);
    const winner = (mine?.updatedAt || 0) < u.updatedAt ? u : mine;
    const exported = (u.exportedAt || 0) > (mine?.exportedAt || 0) ? u : mine;
    if (winner === mine && exported === mine) continue;
    newerMarks.push({ ...winner, exportedSig: exported?.exportedSig || '', exportedAt: exported?.exportedAt || 0 });
  }
  if (newerMarks.length) await putAll(GC_USER, newerMarks);
  result.marks = newerMarks.length;
  return result;
}
