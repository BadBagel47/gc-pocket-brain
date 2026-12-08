// The app's language (F-026): English or Swedish. Text in the code is written
// in English and used as the key; js/i18n/sv.js holds the Swedish versions.
// The language is chosen once when the app starts; changing it reloads the page.

import { getSettings } from './settings.js';
import { SV } from './i18n/sv.js';

const DICTS = { sv: SV };
export const UI_LANGS = ['en', 'sv'];

/** 'en' or 'sv' from a setting ('auto' follows the phone's language). */
export function resolveLang(pref, languages = globalThis.navigator?.languages || [globalThis.navigator?.language || 'en']) {
  if (pref === 'en' || pref === 'sv') return pref;
  return languages.some((l) => /^sv\b/i.test(String(l))) ? 'sv' : 'en';
}

let lang = 'en';
try { lang = resolveLang(getSettings().uiLang); } catch { lang = 'en'; }

export function getLang() {
  return lang;
}

/** For tests: switch the language without reloading. */
export function setLangForTests(next) {
  lang = next === 'sv' ? 'sv' : 'en';
}

const fill = (str, vars) => (vars ? str.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : str);

/**
 * Translate an English text. Placeholders like {n} are filled from vars.
 * Text without a translation is shown in English.
 */
export function t(str, vars) {
  if (typeof str !== 'string') return str;
  const dict = DICTS[lang];
  const found = dict && Object.hasOwn(dict, str);
  // Tests can collect text that has no translation yet.
  if (dict && !found && globalThis.__pbMissing) globalThis.__pbMissing.add(str);
  return fill(found ? dict[str] : str, vars);
}

/** Singular or plural: tn('{n} cache', '{n} caches', n). */
export function tn(one, many, n, vars = {}) {
  return t(n === 1 ? one : many, { n, ...vars });
}

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

/** Translate the fixed text of the page (text nodes and a few attributes) under root. */
export function translateDom(root) {
  const dict = DICTS[lang];
  if (!dict || !root) return;
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* SHOW_TEXT */, {
    acceptNode: (node) => (node.parentElement && /^(SCRIPT|STYLE)$/.test(node.parentElement.tagName) ? 2 : 1),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const key = node.data.replace(/\s+/g, ' ').trim();
    if (key && Object.hasOwn(dict, key)) {
      const lead = node.data.match(/^\s*/)[0];
      const tail = node.data.match(/\s*$/)[0];
      node.data = `${lead ? ' ' : ''}${dict[key]}${tail ? ' ' : ''}`;
    }
  }
  for (const el of root.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(','))) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && Object.hasOwn(dict, v)) el.setAttribute(a, dict[v]);
    }
  }
}

/** Numbers and dates in the app's language. */
export const locale = () => (lang === 'sv' ? 'sv-SE' : 'en-GB');
