// User settings, stored on the device only.
// Browser storage can be unavailable (private mode, blocked storage), so every
// access is wrapped and the app falls back to defaults kept in memory.

const STORAGE_KEY = 'pb.settings';

export const DEFAULTS = Object.freeze({
  spoilerGuard: true,        // hide answers until tapped
  languages: ['en', 'sv'],   // decode languages
  theme: 'auto',             // 'auto' | 'light' | 'dark'
  claudeModel: 'claude-sonnet-5-5', // Ask Claude model (see js/lib/claude.js)
  uiLang: 'auto',            // app language: 'auto' (the phone's) | 'en' | 'sv'
  vilse: false,              // F-029: show "Travel there with Vilse" (the owner's local transit app)
});

const CLAUDE_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'];
const KEY_STORAGE = 'pb.claudeKey'; // kept apart from settings and never in backups

let current = load();

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    return sanitize(JSON.parse(raw));
  } catch {
    return { ...DEFAULTS };
  }
}

function sanitize(value) {
  const out = { ...DEFAULTS };
  if (value && typeof value === 'object') {
    if (typeof value.spoilerGuard === 'boolean') out.spoilerGuard = value.spoilerGuard;
    if (Array.isArray(value.languages)) {
      const langs = ['en', 'sv'].filter((l) => value.languages.includes(l));
      if (langs.length) out.languages = langs;
    }
    if (['auto', 'light', 'dark'].includes(value.theme)) out.theme = value.theme;
    if (CLAUDE_MODELS.includes(value.claudeModel)) out.claudeModel = value.claudeModel;
    if (['auto', 'en', 'sv'].includes(value.uiLang)) out.uiLang = value.uiLang;
    if (typeof value.vilse === 'boolean') out.vilse = value.vilse;
  }
  return out;
}

// Read the stored settings again (e.g. after another tab changed them).
export function reloadSettings() {
  current = load();
  return getSettings();
}

export function getSettings() {
  return { ...current, languages: [...current.languages] };
}

export function updateSettings(patch) {
  current = sanitize({ ...current, ...patch });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Storage unavailable: the change still applies for this visit.
  }
  return getSettings();
}

// ---------- Claude API key (Ask Claude) ----------
// Saved on this device only, in its own storage entry. Never exported.

let memoryKey = '';

export function getClaudeKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return memoryKey; }
}

/** Save the key (an empty string removes it). Returns true if it is kept after the app closes. */
export function setClaudeKey(key) {
  const clean = String(key || '').trim();
  memoryKey = clean;
  try {
    if (clean) localStorage.setItem(KEY_STORAGE, clean); else localStorage.removeItem(KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}

// ---------- Pocket Query key (F-020, F-038) ----------
// The owner's personal key for the e-mail Worker on pocketbrain-api.trythis.one. Like the
// Claude key: saved on this device only, in its own storage entry, never in backups.

const PQ_KEY_STORAGE = 'pb.pqKey';
let memoryPqKey = '';

export function getPqKey() {
  try { return localStorage.getItem(PQ_KEY_STORAGE) || ''; } catch { return memoryPqKey; }
}

/** Save the key (an empty string removes it). Returns true if it is kept after the app closes. */
export function setPqKey(key) {
  const clean = String(key || '').trim();
  memoryPqKey = clean;
  try {
    if (clean) localStorage.setItem(PQ_KEY_STORAGE, clean); else localStorage.removeItem(PQ_KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}
