import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// geo-kit updates arrive as a new copy in vendor/geo-kit (F-028). The app only works
// offline if the service worker lists every file of it, so a copy with new files must
// fail the tests until sw.js is updated.
test('sw.js lists every geo-kit file for offline use', () => {
  const sw = readFileSync('sw.js', 'utf8');
  const listed = new Set([...sw.split('APP_FILES = [')[1].split('];')[0].matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]));
  const files = readdirSync('vendor/geo-kit').filter((f) => f.endsWith('.js')).map((f) => `vendor/geo-kit/${f}`);
  assert.ok(files.length > 0);
  const missing = files.filter((f) => !listed.has(f));
  assert.deepEqual(missing, [], `missing in APP_FILES: ${missing.join(', ')}`);
  const stale = [...listed].filter((f) => f.startsWith('vendor/geo-kit/') && !files.includes(f));
  assert.deepEqual(stale, [], `listed but gone: ${stale.join(', ')}`);
});
