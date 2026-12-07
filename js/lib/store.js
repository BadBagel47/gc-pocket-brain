// Cache folders, stored on the device in IndexedDB (with an in-memory
// fallback when IndexedDB is unavailable, e.g. some private modes).

const DB_NAME = 'pocket-brain';
const DB_VERSION = 1;
const STORE = 'caches';

let dbPromise = null;
let memory = null; // Map used when IndexedDB cannot be opened

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (!('indexedDB' in globalThis)) { memory = new Map(); resolve(null); return; }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      memory = new Map(); resolve(null); return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // A closed connection (e.g. iOS after the app was in the background) is reopened next time.
      db.onclose = () => { dbPromise = null; };
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { memory = new Map(); resolve(null); };
  });
  return dbPromise;
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    let t;
    try {
      t = db.transaction(STORE, mode);
    } catch (e) {
      reject(e);
      return;
    }
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store, (r) => { result = r; })).catch(reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/** Run a transaction; if the connection was lost, reopen it once and retry. */
async function run(mode, fn) {
  const db = await openDb();
  if (!db) return null;
  try {
    return await tx(db, mode, fn);
  } catch (e) {
    if (e && e.name === 'QuotaExceededError') throw e;
    dbPromise = null;
    const again = await openDb();
    if (!again) throw e;
    return tx(again, mode, fn);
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
  if (memory) items = [...memory.values()].map((c) => structuredClone(c));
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
  if (memory) return sanitiseCache(structuredClone(memory.get(id) ?? null));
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
  if (memory) { memory.set(cache.id, structuredClone(cache)); return cache; }
  await run('readwrite', (store) => { store.put(cache); });
  requestPersistence();
  return cache;
}

export async function deleteCache(id) {
  await openDb();
  if (memory) { memory.delete(id); return; }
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
  return JSON.stringify({ app: 'pocket-brain', format: 1, exportedAt: new Date().toISOString(), caches: out });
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

  const existing = new Map((await listCaches()).map((c) => [c.id, c]));
  const result = { added: 0, replaced: 0, keptNewer: 0 };
  for (const c of incoming) {
    const mine = existing.get(c.id);
    if (mine && (mine.updatedAt || 0) > (c.updatedAt || 0)) { result.keptNewer += 1; continue; }
    await saveCache(c, { keepTime: true });
    if (mine) result.replaced += 1; else result.added += 1;
  }
  return result;
}
