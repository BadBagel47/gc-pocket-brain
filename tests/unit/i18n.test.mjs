// Unit tests for the app language (F-026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolveLang, t, tn, setLangForTests } from '../../js/i18n.js';
import { SV } from '../../js/i18n/sv.js';

test('the language follows the setting, or the phone when set to auto', () => {
  assert.equal(resolveLang('sv', ['en-US']), 'sv');
  assert.equal(resolveLang('en', ['sv-SE']), 'en');
  assert.equal(resolveLang('auto', ['sv-SE', 'en']), 'sv');
  assert.equal(resolveLang('auto', ['nb-NO', 'sv']), 'sv');
  assert.equal(resolveLang('auto', ['de-DE']), 'en');
});

test('translation with placeholders, plurals and fallback to English', () => {
  setLangForTests('sv');
  assert.equal(t('Copy'), 'Kopiera');
  assert.equal(tn('{n} cache', '{n} caches', 1), '1 cache');
  assert.equal(tn('{n} cache', '{n} caches', 3), '3 cacher');
  assert.equal(t('Not translated {x}', { x: 1 }), 'Not translated 1');
  setLangForTests('en');
  assert.equal(t('Copy'), 'Copy');
  assert.equal(t('Stage {n}', { n: 2 }), 'Stage 2');
});

test('Swedish texts keep the same placeholders as the English ones', () => {
  for (const [en, sv] of Object.entries(SV)) {
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(ph(sv), ph(en), `placeholders differ for "${en}"`);
    assert.ok(sv.trim(), `empty translation for "${en}"`);
  }
});

test('every text passed to t(), tr() or tn() in the code has a Swedish version', () => {
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p); else if (p.endsWith('.js') && !p.includes('/i18n')) files.push(p);
    }
  };
  walk('js');
  const missing = [];
  const call = /\b(?:t|tr|tn)\(\s*(['"])((?:\\.|(?!\1).)*)\1(?:\s*,\s*(['"])((?:\\.|(?!\3).)*)\3)?/g;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(call)) {
      for (const raw of [m[2], m[4]].filter((x) => x !== undefined)) {
        const key = raw.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
        if (/[A-Za-z]{2}/.test(key) && !Object.hasOwn(SV, key)) missing.push(`${f}: ${key}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
