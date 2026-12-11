// Coordinates: parsing any common notation, formatting, geodesic distance,
// bearing, projection and midpoint (WGS84), and grid systems
// (SWEREF 99 TM, RT90 2.5 gon V, UTM) via Gauss–Krüger formulas.

import { getLang } from '../i18n.js';

const DEG = Math.PI / 180;

// ---------- Parsing ----------

/**
 * Parse a coordinate written in any common way. Returns { lat, lon } in
 * decimal degrees, or null.
 *   N 59° 51.787 E 017° 38.164   ·  N59 51.787 E17 38.164
 *   N 59° 51' 47.2" E 17° 38' 9.8"  ·  59°51.787'N 17°38.164'E
 *   59.86312, 17.63607  ·  59.86312 17.63607  ·  N 59 51.787 Ö 17 38.164
 */
export function parseCoordinate(input) {
  if (input == null) return null;
  let s = String(input).trim().toUpperCase();
  if (!s) return null;
  // Swedish hemisphere letters and odd symbols.
  s = s.replace(/[″"”]/g, ' ').replace(/[′'’]/g, ' ').replace(/[°º˚]/g, ' ');
  s = s.replace(/(^|[\s\d.,])(Ö|O)(?=\s*\d)/g, '$1E').replace(/(^|[\s\d.,])V(?=\s*\d)/g, '$1W');
  // Words and labels such as "(WGS84)" are not part of the coordinate.
  s = s.replace(/[A-ZÅÄÖ]{2,}\d*/g, ' ');
  // A comma between digits is a decimal comma ("51,787", "59,86312"), unless the
  // number before it already has a decimal point ("59.1,17.2" separates two numbers).
  s = s.replace(/(\d+(?:\.\d+)?),(\d+)/g, (m, a, b) => (a.includes('.') ? `${a}, ${b}` : `${a}.${b}`));

  const tokens = [...s.matchAll(/([NSEW])|(-?\d+(?:\.\d+)?)|(,|;)/g)].map((m) => (
    m[1] ? { t: 'h', v: m[1] } : m[2] ? { t: 'n', v: parseFloat(m[2]) } : { t: 'sep' }
  ));
  if (!tokens.some((t) => t.t === 'n')) return null;

  // Group numbers into two parts, using hemisphere letters or separators.
  const parts = [];
  let current = { nums: [], hemi: null };
  const flush = () => { if (current.nums.length) parts.push(current); current = { nums: [], hemi: null }; };
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.t === 'sep') { flush(); continue; }
    if (tok.t === 'h') {
      if (current.nums.length && !current.hemi) {
        // Suffix style "59 51.787 N": the letter closes the current part.
        current.hemi = tok.v;
        flush();
      } else {
        flush();
        current.hemi = tok.v;
      }
      continue;
    }
    current.nums.push(tok.v);
  }
  flush();

  // No letters or separators: split the numbers evenly ("59 51.787 17 38.164").
  if (parts.length === 1 && !parts[0].hemi) {
    const nums = parts[0].nums;
    if (nums.length % 2 !== 0 || nums.length > 6) return null;
    const half = nums.length / 2;
    parts.splice(0, 1, { nums: nums.slice(0, half), hemi: null }, { nums: nums.slice(half), hemi: null });
  }
  if (parts.length !== 2) return null;

  let [p1, p2] = parts;
  if ((p1.hemi === 'E' || p1.hemi === 'W') && (p2.hemi === 'N' || p2.hemi === 'S')) [p1, p2] = [p2, p1];
  if (p1.hemi && !'NS'.includes(p1.hemi)) return null;
  if (p2.hemi && !'EW'.includes(p2.hemi)) return null;

  const lat = partToDegrees(p1.nums, p1.hemi === 'S');
  const lon = partToDegrees(p2.nums, p2.hemi === 'W');
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function partToDegrees(nums, negative) {
  if (!nums.length || nums.length > 3) return null;
  const [d, m = 0, sec = 0] = nums;
  if (nums.length > 1 && (!Number.isInteger(d) || m < 0 || m >= 60)) return null;
  if (nums.length > 2 && (!Number.isInteger(m) || sec < 0 || sec >= 60)) return null;
  const sign = d < 0 || negative ? -1 : 1;
  return sign * (Math.abs(d) + m / 60 + sec / 3600);
}

// ---------- Formatting ----------

/** "N 59° 51.787 E 017° 38.164" (degrees and decimal minutes, the geocaching standard). */
export function formatDMM({ lat, lon }, decimals = 3) {
  return `${dmm(lat, 'N', 'S', 2, decimals)} ${dmm(lon, 'E', 'W', 3, decimals)}`;
}

function dmm(value, pos, neg, width, decimals) {
  const hemi = value < 0 ? neg : pos;
  let deg = Math.floor(Math.abs(value));
  let min = Number(((Math.abs(value) - deg) * 60).toFixed(decimals));
  if (min >= 60) { deg += 1; min = 0; }
  return `${hemi} ${String(deg).padStart(width, '0')}° ${min.toFixed(decimals).padStart(decimals + 3, '0')}`;
}

/** "N 59° 51′ 47.2″ E 017° 38′ 09.8″" */
export function formatDMS({ lat, lon }, decimals = 1) {
  return `${dms(lat, 'N', 'S', 2, decimals)} ${dms(lon, 'E', 'W', 3, decimals)}`;
}

function dms(value, pos, neg, width, decimals) {
  const hemi = value < 0 ? neg : pos;
  const total = Number((Math.abs(value) * 3600).toFixed(decimals));
  let deg = Math.floor(total / 3600);
  let min = Math.floor((total - deg * 3600) / 60);
  let sec = total - deg * 3600 - min * 60;
  if (sec >= 60 - 10 ** -decimals / 2) { sec = 0; min += 1; }
  if (min >= 60) { min = 0; deg += 1; }
  return `${hemi} ${String(deg).padStart(width, '0')}° ${String(min).padStart(2, '0')}′ ${sec.toFixed(decimals).padStart(decimals + 3, '0')}″`;
}

/** "59.863117, 17.636067" */
export function formatDD({ lat, lon }, decimals = 6) {
  return `${lat.toFixed(decimals)}, ${lon.toFixed(decimals)}`;
}

// ---------- Geodesy on the WGS84 ellipsoid (Vincenty) ----------

const WGS84 = { a: 6378137, f: 1 / 298.257223563 };

/** Distance in metres and bearings in degrees between two points. */
export function inverse(p1, p2) {
  const { a, f } = WGS84;
  const b = a * (1 - f);
  const L = (p2.lon - p1.lon) * DEG;
  const U1 = Math.atan((1 - f) * Math.tan(p1.lat * DEG));
  const U2 = Math.atan((1 - f) * Math.tan(p2.lat * DEG));
  const sinU1 = Math.sin(U1); const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2); const cosU2 = Math.cos(U2);
  let lambda = L;
  let iter = 0;
  let sinSigma; let cosSigma; let sigma; let cosSqAlpha; let cos2SigmaM; let sinLambda; let cosLambda;
  do {
    sinLambda = Math.sin(lambda); cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt((cosU2 * sinLambda) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) ** 2);
    if (sinSigma === 0) return { distance: 0, initialBearing: 0, finalBearing: 0 };
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha ** 2;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    const prev = lambda;
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - prev) < 1e-12) break;
    iter += 1;
  } while (iter < 200);
  if (iter >= 200) return sphericalInverse(p1, p2); // nearly antipodal: fall back
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2)
    - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  const distance = b * A * (sigma - deltaSigma);
  const a1 = Math.atan2(cosU2 * sinLambda, cosU1 * sinU2 - sinU1 * cosU2 * cosLambda);
  const a2 = Math.atan2(cosU1 * sinLambda, -sinU1 * cosU2 + cosU1 * sinU2 * cosLambda);
  return { distance, initialBearing: normDeg(a1 / DEG), finalBearing: normDeg(a2 / DEG) };
}

function sphericalInverse(p1, p2) {
  const R = 6371008.8;
  const f1 = p1.lat * DEG; const f2 = p2.lat * DEG; const dl = (p2.lon - p1.lon) * DEG;
  const h = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  const distance = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  const b = normDeg(Math.atan2(y, x) / DEG);
  return { distance, initialBearing: b, finalBearing: b };
}

/** The point `distance` metres from `p` in direction `bearing` degrees. */
export function project(p, bearing, distance) {
  const { a, f } = WGS84;
  const b = a * (1 - f);
  const alpha1 = bearing * DEG;
  const sinAlpha1 = Math.sin(alpha1); const cosAlpha1 = Math.cos(alpha1);
  const tanU1 = (1 - f) * Math.tan(p.lat * DEG);
  const cosU1 = 1 / Math.sqrt(1 + tanU1 ** 2); const sinU1 = tanU1 * cosU1;
  const sigma1 = Math.atan2(tanU1, cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cosSqAlpha = 1 - sinAlpha ** 2;
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  let sigma = distance / (b * A);
  let cos2SigmaM; let sinSigma; let cosSigma; let prev;
  let iter = 0;
  do {
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    sinSigma = Math.sin(sigma); cosSigma = Math.cos(sigma);
    const deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2)
      - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
    prev = sigma;
    sigma = distance / (b * A) + deltaSigma;
    iter += 1;
  } while (Math.abs(sigma - prev) > 1e-12 && iter < 200);
  const tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const lat2 = Math.atan2(sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1, (1 - f) * Math.sqrt(sinAlpha ** 2 + tmp ** 2));
  const lambda = Math.atan2(sinSigma * sinAlpha1, cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1);
  const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
  const L = lambda - (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
  return { lat: lat2 / DEG, lon: normLon(p.lon + L / DEG) };
}

/** The point halfway along the shortest path between two points. */
export function midpoint(p1, p2) {
  const { distance, initialBearing } = inverse(p1, p2);
  return project(p1, initialBearing, distance / 2);
}

/** The point on the opposite side of the Earth. */
export function antipode(p) {
  return { lat: -p.lat, lon: normLon(p.lon + 180) };
}

// ---------- Intersections (F-014) ----------
// A spherical first guess from vectors, then Newton iterations with the
// ellipsoidal inverse/project functions above.

const R_MEAN = 6371008.8;
const toVec = ({ lat, lon }) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
const fromVec = ([x, y, z]) => ({ lat: Math.atan2(z, Math.hypot(x, y)) / DEG, lon: Math.atan2(y, x) / DEG });
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Local east/north metres of point q as seen from p. */
function localOffset(p, q) {
  const r = inverse(p, q);
  const b = r.initialBearing * DEG;
  return [r.distance * Math.sin(b), r.distance * Math.cos(b)];
}

/** Solve the 2×2 system [[a, b], [c, d]]·x = [e, f]. Returns null if singular. */
function solve2(a, b, c, d, e, f) {
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [(e * d - b * f) / det, (a * f - e * c) / det];
}

/**
 * Where two lines meet. Each line is { point, bearing } (degrees). The lines
 * are geodesics, extended both ways; of the two places on Earth where they
 * cross, the one nearer the two start points is returned.
 * Returns { point, along: [metres from line 1's start, from line 2's start] }
 * (negative = behind the start, against the bearing), or { error } when the
 * lines are the same line ('parallel') or only cross more than 10 000 km from
 * a start point ('far').
 */
export function intersectLines(l1, l2) {
  const dirOf = ({ point, bearing }) => {
    const [lat, lon, b] = [point.lat * DEG, point.lon * DEG, bearing * DEG];
    const north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    const east = [-Math.sin(lon), Math.cos(lon), 0];
    return add(scale(north, Math.cos(b)), scale(east, Math.sin(b)));
  };
  const a1 = toVec(l1.point); const a2 = toVec(l2.point);
  const n1 = cross(a1, dirOf(l1)); const n2 = cross(a2, dirOf(l2));
  const x = cross(n1, n2);
  const len = norm(x);
  if (len < 1e-9) return { error: 'parallel' };
  const c1 = scale(x, 1 / len); const c2 = scale(c1, -1);
  const angle = (c) => Math.acos(Math.max(-1, Math.min(1, dot(c, a1)))) + Math.acos(Math.max(-1, Math.min(1, dot(c, a2))));
  const nearest = angle(c1) <= angle(c2) ? c1 : c2;
  // Lines that only cross on the far side of the Earth are, in practice, parallel.
  if (Math.max(Math.acos(Math.max(-1, Math.min(1, dot(nearest, a1)))), Math.acos(Math.max(-1, Math.min(1, dot(nearest, a2))))) * R_MEAN > 10_000_000) return { error: 'far' };
  const guess = fromVec(nearest);

  // Signed distance along a line to the guess: negative if the point is behind.
  const signed = (l, p) => {
    const r = inverse(l.point, p);
    const diff = Math.abs(((r.initialBearing - l.bearing + 540) % 360) - 180);
    return diff > 90 ? -r.distance : r.distance;
  };
  let s1 = signed(l1, guess); let s2 = signed(l2, guess);
  const at = (l, s) => project(l.point, l.bearing, s);
  let best = at(l1, s1);
  // Newton on the two distances along the lines, finite-difference Jacobian.
  for (let i = 0; i < 25; i += 1) {
    const p1 = at(l1, s1); const p2 = at(l2, s2);
    const [fx, fy] = localOffset(p2, p1);
    best = p1;
    if (Math.hypot(fx, fy) < 1e-4) break;
    const h = Math.max(1, Math.abs(s1) * 1e-6, Math.abs(s2) * 1e-6);
    const [d1x, d1y] = localOffset(p2, at(l1, s1 + h));
    const [d2x, d2y] = localOffset(at(l2, s2 + h), p1);
    // F(s1, s2) = pos1(s1) − pos2(s2); d/ds1 = (d1 − F)/h, d/ds2 = (d2 − F)/h.
    const j11 = (d1x - fx) / h; const j21 = (d1y - fy) / h;
    const j12 = (d2x - fx) / h; const j22 = (d2y - fy) / h;
    const step = solve2(j11, j12, j21, j22, -fx, -fy);
    if (!step) break;
    s1 += step[0]; s2 += step[1];
  }
  // Keep the spherical answer if the ellipsoidal iteration did not settle.
  const [rx, ry] = localOffset(at(l2, s2), best);
  const point = Math.hypot(rx, ry) < 1 ? best : guess;
  return { point: { lat: point.lat, lon: normLon(point.lon) }, along: [Number.isFinite(s1) ? s1 : 0, Number.isFinite(s2) ? s2 : 0] };
}

/**
 * Where two circles meet: centres c1, c2 and radii r1, r2 in metres.
 * Returns { points: [p] | [p, q] } (one point when they only touch) or
 * { error } with 'same' (same centre), 'apart' (too far from each other) or
 * 'inside' (one circle lies inside the other).
 */
export function intersectCircles(c1, r1, c2, r2) {
  if (!(r1 > 0) || !(r2 > 0)) return { error: 'radius' };
  const d = inverse(c1, c2).distance;
  if (d < 1e-6) return { error: 'same' };
  const eps = 1e-3;
  if (d > r1 + r2 + eps) return { error: 'apart' };
  if (d < Math.abs(r1 - r2) - eps) return { error: 'inside' };
  const touching = Math.abs(d - (r1 + r2)) <= eps || Math.abs(d - Math.abs(r1 - r2)) <= eps;

  // First guess in a local plane along the line between the centres (stable for circles of
  // any size; a guess on the unit sphere loses the crossing to rounding for small circles).
  const b12 = inverse(c1, c2).initialBearing;
  const x = (d * d + r1 * r1 - r2 * r2) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - x * x));
  const foot = project(c1, b12, x);
  const guesses = touching || h < 1e-3 ? [foot] : [project(foot, b12 - 90, h), project(foot, b12 + 90, h)];

  const refine = (g) => {
    let p = g;
    for (let i = 0; i < 30; i += 1) {
      const f1 = inverse(c1, p).distance - r1; const f2 = inverse(c2, p).distance - r2;
      if (Math.abs(f1) < 1e-4 && Math.abs(f2) < 1e-4) break;
      // Jacobian by finite differences in local east/north metres at p.
      const h = 1;
      const east = project(p, 90, h); const north = project(p, 0, h);
      const j11 = (inverse(c1, east).distance - inverse(c1, p).distance) / h;
      const j12 = (inverse(c1, north).distance - inverse(c1, p).distance) / h;
      const j21 = (inverse(c2, east).distance - inverse(c2, p).distance) / h;
      const j22 = (inverse(c2, north).distance - inverse(c2, p).distance) / h;
      const step = solve2(j11, j12, j21, j22, -f1, -f2);
      if (!step) break; // tangent circles: the Jacobian is singular
      const moved = project(project(p, 90, step[0]), 0, step[1]);
      if (!Number.isFinite(moved.lat)) break;
      p = moved;
    }
    const ok = Math.abs(inverse(c1, p).distance - r1) < 0.05 && Math.abs(inverse(c2, p).distance - r2) < 0.05;
    return ok || touching ? p : null;
  };
  const refined = guesses.map(refine);
  // Never return a point that is not on both circles.
  if (refined.some((p) => !p)) return { error: 'nosolve' };
  return { points: refined.map((p) => ({ lat: p.lat, lon: normLon(p.lon) })) };
}

function normDeg(d) { return ((d % 360) + 360) % 360; }
function normLon(d) { return ((((d + 180) % 360) + 360) % 360) - 180; }

/** Friendly distance: "640 m", "1.2 km". */
export function formatDistance(m) {
  if (!Number.isFinite(m)) return '–';
  if (m < 1000) return `${Math.round(m)} m`;
  const km = (m / 1000).toFixed(m < 10000 ? 2 : 1);
  return `${getLang() === 'sv' ? km.replace('.', ',') : km} km`;
}

// ---------- Grid systems (Gauss–Krüger) ----------

const GRS80 = { a: 6378137, f: 1 / 298.257222101 };

export const GRIDS = Object.freeze({
  sweref99tm: { name: 'SWEREF 99 TM', ellipsoid: GRS80, lon0: 15, k0: 0.9996, fn: 0, fe: 500000 },
  rt90: { name: 'RT90 2.5 gon V', ellipsoid: GRS80, lon0: 15 + 48 / 60 + 22.624306 / 3600, k0: 1.00000561024, fn: -667.711, fe: 1500064.274 },
});

function gkConstants({ ellipsoid: { a, f } }) {
  const e2 = f * (2 - f);
  const n = f / (2 - f);
  const aRoof = (a / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  return { e2, n, aRoof };
}

/** Geodetic (lat, lon) → grid { north, east }. */
export function toGrid({ lat, lon }, grid) {
  const { e2, n, aRoof } = gkConstants(grid);
  const A = e2;
  const B = (5 * e2 ** 2 - e2 ** 3) / 6;
  const C = (104 * e2 ** 3 - 45 * e2 ** 4) / 120;
  const D = (1237 * e2 ** 4) / 1260;
  const b1 = n / 2 - (2 * n ** 2) / 3 + (5 * n ** 3) / 16 + (41 * n ** 4) / 180;
  const b2 = (13 * n ** 2) / 48 - (3 * n ** 3) / 5 + (557 * n ** 4) / 1440;
  const b3 = (61 * n ** 3) / 240 - (103 * n ** 4) / 140;
  const b4 = (49561 * n ** 4) / 161280;
  const phi = lat * DEG;
  const dl = (lon - grid.lon0) * DEG;
  const s = Math.sin(phi);
  const phiStar = phi - s * Math.cos(phi) * (A + B * s ** 2 + C * s ** 4 + D * s ** 6);
  const xiP = Math.atan(Math.tan(phiStar) / Math.cos(dl));
  const etaP = Math.atanh(Math.cos(phiStar) * Math.sin(dl));
  const north = grid.k0 * aRoof * (xiP
    + b1 * Math.sin(2 * xiP) * Math.cosh(2 * etaP) + b2 * Math.sin(4 * xiP) * Math.cosh(4 * etaP)
    + b3 * Math.sin(6 * xiP) * Math.cosh(6 * etaP) + b4 * Math.sin(8 * xiP) * Math.cosh(8 * etaP)) + grid.fn;
  const east = grid.k0 * aRoof * (etaP
    + b1 * Math.cos(2 * xiP) * Math.sinh(2 * etaP) + b2 * Math.cos(4 * xiP) * Math.sinh(4 * etaP)
    + b3 * Math.cos(6 * xiP) * Math.sinh(6 * etaP) + b4 * Math.cos(8 * xiP) * Math.sinh(8 * etaP)) + grid.fe;
  return { north, east };
}

/** Grid { north, east } → geodetic { lat, lon }. */
export function fromGrid({ north, east }, grid) {
  const { e2, n, aRoof } = gkConstants(grid);
  const d1 = n / 2 - (2 * n ** 2) / 3 + (37 * n ** 3) / 96 - n ** 4 / 360;
  const d2 = n ** 2 / 48 + n ** 3 / 15 - (437 * n ** 4) / 1440;
  const d3 = (17 * n ** 3) / 480 - (37 * n ** 4) / 840;
  const d4 = (4397 * n ** 4) / 161280;
  const As = e2 + e2 ** 2 + e2 ** 3 + e2 ** 4;
  const Bs = -(7 * e2 ** 2 + 17 * e2 ** 3 + 30 * e2 ** 4) / 6;
  const Cs = (224 * e2 ** 3 + 889 * e2 ** 4) / 120;
  const Ds = -(4279 * e2 ** 4) / 1260;
  const xi = (north - grid.fn) / (grid.k0 * aRoof);
  const eta = (east - grid.fe) / (grid.k0 * aRoof);
  const xiP = xi - d1 * Math.sin(2 * xi) * Math.cosh(2 * eta) - d2 * Math.sin(4 * xi) * Math.cosh(4 * eta)
    - d3 * Math.sin(6 * xi) * Math.cosh(6 * eta) - d4 * Math.sin(8 * xi) * Math.cosh(8 * eta);
  const etaP = eta - d1 * Math.cos(2 * xi) * Math.sinh(2 * eta) - d2 * Math.cos(4 * xi) * Math.sinh(4 * eta)
    - d3 * Math.cos(6 * xi) * Math.sinh(6 * eta) - d4 * Math.cos(8 * xi) * Math.sinh(8 * eta);
  const phiStar = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
  const dl = Math.atan(Math.sinh(etaP) / Math.cos(xiP));
  const s = Math.sin(phiStar);
  const phi = phiStar + s * Math.cos(phiStar) * (As + Bs * s ** 2 + Cs * s ** 4 + Ds * s ** 6);
  return { lat: phi / DEG, lon: grid.lon0 + dl / DEG };
}

/** UTM zone for a point (with the Norway/Svalbard exceptions ignored outside them). */
export function utmZone({ lat, lon }) {
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31; else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35; else if (lon >= 33 && lon < 42) zone = 37;
  }
  return zone;
}

function utmGrid(zone, south) {
  return { name: `UTM ${zone}`, ellipsoid: WGS84, lon0: zone * 6 - 183, k0: 0.9996, fn: south ? 10000000 : 0, fe: 500000 };
}

export function toUTM(p) {
  const zone = utmZone(p);
  const band = p.lat >= -80 && p.lat <= 84 ? 'CDEFGHJKLMNPQRSTUVWXX'[Math.min(19, Math.floor((p.lat + 80) / 8))] : '';
  const { north, east } = toGrid(p, utmGrid(zone, p.lat < 0));
  return { zone, band, north, east };
}

export function fromUTM({ zone, south = false, north, east }) {
  return fromGrid({ north, east }, utmGrid(zone, south));
}

/** Parse "6638580 649290" (north east) or "N 6638580 E 649290". */
export function parseGrid(input) {
  const nums = (String(input).match(/\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(',', '.')));
  if (nums.length !== 2) return null;
  const [n, e] = nums;
  return n > e ? { north: n, east: e } : { north: e, east: n };
}

// ---------- Dutch grid: RD (Rijksdriehoeksstelsel, EPSG:28992) ----------
// Polynomial approximation by Schreutelkamp and Strang van Hees, straight
// between RD and WGS84; good to about a metre in the Netherlands.

const RD0 = { x: 155000, y: 463000, lat: 52.15517440, lon: 5.38720621 }; // Amersfoort
const RD_TO_LAT = [[0, 1, 3235.65389], [2, 0, -32.58297], [0, 2, -0.2475], [2, 1, -0.84978], [0, 3, -0.0655], [2, 2, -0.01709],
  [1, 0, -0.00738], [4, 0, 0.0053], [2, 3, -0.00039], [4, 1, 0.00033], [1, 1, -0.00012]];
const RD_TO_LON = [[1, 0, 5260.52916], [1, 1, 105.94684], [1, 2, 2.45656], [3, 0, -0.81885], [1, 3, 0.05594], [3, 1, -0.05607],
  [0, 1, 0.01199], [3, 2, -0.00256], [1, 4, 0.00128], [0, 2, 0.00022], [2, 0, -0.00022], [5, 0, 0.00026]];
const LL_TO_X = [[0, 1, 190094.945], [1, 1, -11832.228], [2, 1, -114.221], [0, 3, -32.391], [1, 0, -0.705], [3, 1, -2.34],
  [1, 3, -0.608], [0, 2, -0.008], [2, 3, 0.148]];
const LL_TO_Y = [[1, 0, 309056.544], [0, 2, 3638.893], [2, 0, 73.077], [1, 2, -157.984], [3, 0, 59.788], [0, 1, 0.433],
  [2, 2, -6.439], [1, 1, -0.032], [0, 4, 0.092], [1, 4, -0.054]];
const poly = (terms, a, b) => terms.reduce((s, [p, q, c]) => s + c * a ** p * b ** q, 0);

/** WGS84 { lat, lon } → RD { x, y } in metres. */
export function toRD({ lat, lon }) {
  const dF = 0.36 * (lat - RD0.lat);
  const dL = 0.36 * (lon - RD0.lon);
  return { x: RD0.x + poly(LL_TO_X, dF, dL), y: RD0.y + poly(LL_TO_Y, dF, dL) };
}

/** RD { x, y } in metres → WGS84 { lat, lon }. */
export function fromRD({ x, y }) {
  const dX = (x - RD0.x) * 1e-5;
  const dY = (y - RD0.y) * 1e-5;
  return { lat: RD0.lat + poly(RD_TO_LAT, dX, dY) / 3600, lon: RD0.lon + poly(RD_TO_LON, dX, dY) / 3600 };
}

/** RD numbers inside (and a little around) the Netherlands. */
export const isRD = ({ x, y }) => x > -7000 && x < 300000 && y > 289000 && y < 629000;
/** A point where the RD grid makes sense (the Netherlands and its borders). */
export const inRDArea = ({ lat, lon }) => lat > 50.6 && lat < 53.8 && lon > 3.1 && lon < 7.4;
