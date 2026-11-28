// User settings, stored on the device only.
// Browser storage can be unavailable (private mode, blocked storage), so every
// access is wrapped and the app falls back to defaults kept in memory.

const STORAGE_KEY = 'pb.settings';

export const DEFAULTS = Object.freeze({
  spoilerGuard: true,        // hide answers until tapped
  languages: ['en', 'sv'],   // decode languages
  theme: 'auto',             // 'auto' | 'light' | 'dark'
});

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
