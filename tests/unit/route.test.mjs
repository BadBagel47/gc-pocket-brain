// Unit tests for caching mode (F-022) and the events overview (F-024).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderedWaypoints, moveWaypoint, routeOf, isStage } from '../../js/lib/route.js';

// events.js only needs the DOM when it renders, so its pure helpers can be tested.
const { splitEvents, eventStart } = await import('../../js/ui/events.js');

const w = (prefix, type, lat = 59.85, lon = 17.6) => ({ id: `${prefix}AAAA`, prefix, name: prefix, type, lat, lon, note: '' });
const cache = (extra = {}) => ({
  code: 'GCAAAA', name: 'Multi', type: 'Multi', lat: 59.8, lon: 17.6,
  waypoints: [w('S2', 'Virtual Stage'), w('PK', 'Parking Area'), w('S1', 'Physical Stage'), w('S3', 'Physical Stage', null, null)],
  user: null, ...extra,
});

test('waypoints are ordered by prefix, then by the user', () => {
  const c = cache();
  assert.deepEqual(orderedWaypoints(c).map((x) => x.prefix), ['PK', 'S1', 'S2', 'S3']);
  const order = moveWaypoint(c, 'S2AAAA', -1);
  assert.deepEqual(order, ['PKAAAA', 'S2AAAA', 'S1AAAA', 'S3AAAA']);
  const mine = { id: 'x1', name: 'Mine', lat: 59.9, lon: 17.7 };
  const c2 = cache({ user: { order, extra: [mine] } });
  assert.deepEqual(orderedWaypoints(c2).map((x) => x.id), ['PKAAAA', 'S2AAAA', 'S1AAAA', 'S3AAAA', 'x1']);
  assert.deepEqual(moveWaypoint(c2, 'PKAAAA', -1), order.concat('x1'), 'the first one cannot move up');
});

test('the route numbers stages, leaves out parking and lists hidden waypoints', () => {
  const r = routeOf(cache());
  assert.deepEqual(r.stages.map((s) => [s.prefix, s.number]), [['S1', 1], ['S2', 2]]);
  assert.deepEqual(r.others.map((s) => s.prefix), ['PK']);
  assert.deepEqual(r.hidden.map((s) => s.prefix), ['S3']);
  assert.deepEqual(r.listed, { lat: 59.8, lon: 17.6 });
  assert.equal(r.final, null);
  assert.ok(isStage({ source: 'extra', type: 'Parking Area' }));
});

test('the final comes from the folder, or from corrected coordinates', () => {
  assert.deepEqual(routeOf(cache(), { folderFinal: 'N 59° 51.000 E 017° 38.000' }).final, { lat: 59.85, lon: 17 + 38 / 60 });
  const corrected = routeOf(cache({ user: { corrected: true } }));
  assert.deepEqual(corrected.final, { lat: 59.8, lon: 17.6 });
  assert.equal(corrected.listed, null);
  const typed = routeOf(cache({ user: { corrected: true, listed: 'N 59° 50.000 E 017° 30.000' } }));
  assert.ok(Math.abs(typed.listed.lat - (59 + 50 / 60)) < 1e-9);
});

test('events are split into upcoming and past, in the right order', () => {
  const ev = (code, placed, type = 'Event') => ({ code, type, placed });
  const caches = [ev('GC1', '2026-12-21T18:00:00'), ev('GC2', '2026-12-08T18:30:00'), ev('GC3', '2026-11-20T17:00:00', 'CITO'), ev('GC4', '2026-12-09T12:00:00', 'Mystery')];
  const { upcoming, past } = splitEvents(caches, new Date(2026, 11, 8, 20, 0));
  assert.deepEqual(upcoming.map((e) => e.c.code), ['GC2', 'GC1'], 'an event earlier today still counts as today');
  assert.deepEqual(past.map((e) => e.c.code), ['GC3']);
  assert.equal(eventStart('2026-12-21T18:00:00').getHours(), 18);
  assert.equal(eventStart('nonsense'), null);
});
