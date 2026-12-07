import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCoordinate, formatDMM, formatDMS, formatDD, inverse, project, midpoint, antipode, toGrid, fromGrid, GRIDS, toUTM, fromUTM, parseGrid, formatDistance } from '../../js/lib/coords.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('parses common notations', () => {
  const ref = { lat: 59 + 51.787 / 60, lon: 17 + 38.164 / 60 };
  for (const s of [
    'N 59° 51.787 E 017° 38.164', 'N59 51.787 E17 38.164', 'n 59 51.787, e 017 38.164',
    "59°51.787'N 17°38.164'E", 'N 59 51.787 Ö 17 38.164', '59 51.787 17 38.164', 'N 59° 51,787 E 017° 38,164',
  ]) {
    const p = parseCoordinate(s);
    assert.ok(p, s);
    near(p.lat, ref.lat, 1e-9, s); near(p.lon, ref.lon, 1e-9, s);
  }
  const dd = parseCoordinate('59.86312, 17.63607');
  near(dd.lat, 59.86312, 1e-9, 'dd'); near(dd.lon, 17.63607, 1e-9, 'dd');
  const dms = parseCoordinate('N 59° 51\' 47.2" E 17° 38\' 9.8"');
  near(dms.lat, 59 + 51 / 60 + 47.2 / 3600, 1e-9, 'dms');
  const sw = parseCoordinate('S 33° 51.123 W 070° 39.456');
  assert.ok(sw.lat < 0 && sw.lon < 0);
  assert.equal(parseCoordinate('hello'), null);
  assert.equal(parseCoordinate('N 59 75.000 E 17 38.164'), null);
  assert.equal(parseCoordinate('E 17 38.164 N 59 51.787').lat > 59, true);
});

test('formats', () => {
  const p = { lat: 59 + 51.787 / 60, lon: 17 + 38.164 / 60 };
  assert.equal(formatDMM(p), 'N 59° 51.787 E 017° 38.164');
  assert.equal(formatDMM({ lat: 59.99999999, lon: 5.5 }), 'N 60° 00.000 E 005° 30.000');
  assert.match(formatDMS(p), /^N 59° 51′ 47\.2″ E 017° 38′ 09\.8″$/);
  assert.equal(formatDD({ lat: 1.5, lon: -2.25 }, 2), '1.50, -2.25');
  assert.equal(formatDistance(640.4), '640 m');
  assert.equal(formatDistance(1234), '1.23 km');
});

test('distance, bearing, projection, midpoint', () => {
  const a = { lat: 59.86, lon: 17.63 };
  const b = { lat: 59.86 + 1 / 60, lon: 17.63 };
  const r = inverse(a, b);
  near(r.distance, 1856.6, 2, 'one minute of latitude at 60N');
  near(r.initialBearing, 0, 1e-6, 'north');
  const p = project(a, 245, 120);
  const back = inverse(a, p);
  near(back.distance, 120, 1e-6, 'projection distance');
  near(back.initialBearing, 245, 1e-6, 'projection bearing');
  const m = midpoint(a, { lat: 59.9, lon: 17.7 });
  near(inverse(a, m).distance, inverse(m, { lat: 59.9, lon: 17.7 }).distance, 1e-3, 'midpoint halves');
  assert.deepEqual(antipode({ lat: 59, lon: 17 }), { lat: -59, lon: -163 });
  // Long distance sanity: Stockholm–Gothenburg about 398 km.
  near(inverse({ lat: 59.3293, lon: 18.0686 }, { lat: 57.7089, lon: 11.9746 }).distance / 1000, 398, 3, 'STO-GOT');
});

test('grid systems', () => {
  const sthlm = { lat: 59.3293235, lon: 18.0685808 };
  const s = toGrid(sthlm, GRIDS.sweref99tm);
  // Reference values from PROJ (EPSG:3006, EPSG:3021, EPSG:32634).
  near(s.north, 6580745.573, 0.01, 'SWEREF N'); near(s.east, 674570.654, 0.01, 'SWEREF E');
  const r = toGrid(sthlm, GRIDS.rt90);
  near(r.north, 6580911.18, 2, 'RT90 X'); near(r.east, 1628831.39, 2, 'RT90 Y');
  for (const grid of [GRIDS.sweref99tm, GRIDS.rt90]) {
    const back = fromGrid(toGrid(sthlm, grid), grid);
    near(back.lat, sthlm.lat, 1e-9, `${grid.name} lat`); near(back.lon, sthlm.lon, 1e-9, `${grid.name} lon`);
  }
  const u = toUTM(sthlm);
  assert.equal(u.zone, 34);
  near(u.north, 6580393.987, 0.01, 'UTM N'); near(u.east, 333229.085, 0.01, 'UTM E');
  const ub = fromUTM({ zone: u.zone, north: u.north, east: u.east });
  near(ub.lat, sthlm.lat, 1e-9, 'utm lat');
  assert.deepEqual(parseGrid('6580822 674032'), { north: 6580822, east: 674032 });
  assert.deepEqual(parseGrid('E 674032 N 6580822'), { north: 6580822, east: 674032 });
});

test('review fixes: decimal commas and trailing labels', () => {
  const a = parseCoordinate('59,86312 17,63607');
  near(a.lat, 59.86312, 1e-9, 'dd comma');
  const b = parseCoordinate('N 59° 51,78 E 17° 38,16');
  near(b.lat, 59 + 51.78 / 60, 1e-9, 'dmm comma');
  const c = parseCoordinate('N 59° 51.787 E 017° 38.164 (WGS84)');
  near(c.lon, 17 + 38.164 / 60, 1e-9, 'label');
  const d = parseCoordinate('59.1,17.2');
  near(d.lon, 17.2, 1e-9, 'comma separator');
  assert.equal(toUTM({ lat: 85, lon: 10 }).band, '');
});
