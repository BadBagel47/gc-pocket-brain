// Number tools: angle units, digits of constants (π, e, φ, γ), Fibonacci and
// Lucas numbers, and dates (day of year, weekday, Julian date). No DOM.

// ---------- Angles ----------

/** Units: how many of the unit make a full turn. */
export const ANGLE_UNITS = Object.freeze({
  deg: 360, rad: 2 * Math.PI, grad: 400, turn: 1, mil: 6400, arcmin: 21600, arcsec: 1296000,
});

/**
 * Read an angle. Degrees also accept 12°30'15" and "12 30 15"; radians accept
 * π (e.g. "pi/4", "0.5π"). Returns a number in the unit, or null.
 */
export function parseAngle(text, unit = 'deg') {
  const s = String(text).trim().replace(',', '.');
  if (!s) return null;
  if (unit === 'rad') {
    const m = s.match(/^([-+]?\d*\.?\d*)\s*\*?\s*(?:π|pi)\s*(?:\/\s*(\d*\.?\d+))?$/i);
    if (m) {
      const k = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
      const div = m[2] === undefined ? 1 : Number(m[2]);
      return Number.isFinite(k) && div ? (k * Math.PI) / div : null;
    }
  }
  if (unit === 'deg' && /^[-+]?\s*\d+(?:\.\d+)?(?:\s*[°º'′’"″”\s]\s*\d+(?:\.\d+)?){1,2}\s*['′’"″”]*$/.test(s)) {
    // 12°30'15", 12 30 15 or 12 30: degrees, minutes, seconds.
    const [d, m = 0, sec = 0] = s.match(/\d+(?:\.\d+)?/g).map(Number);
    const v = d + m / 60 + sec / 3600;
    return s.startsWith('-') ? -v : v;
  }
  const n = Number(s.replace(/[°º]$/, ''));
  return s !== '' && Number.isFinite(n) ? n : null;
}

/** Convert between units. */
export function convertAngle(value, from, to) {
  return (value / ANGLE_UNITS[from]) * ANGLE_UNITS[to];
}

/** Degrees as 12° 30′ 15.0″. */
export function degreesToDMS(deg, decimals = 2) {
  const sign = deg < 0 ? '-' : '';
  let a = Math.abs(deg);
  let d = Math.floor(a);
  a = (a - d) * 60;
  let m = Math.floor(a);
  let s = Number(((a - m) * 60).toFixed(decimals));
  if (s >= 60) { s -= 60; m += 1; }
  if (m >= 60) { m -= 60; d += 1; }
  return `${sign}${d}° ${m}′ ${s}″`;
}

// ---------- Digits of constants ----------

export const MAX_DIGITS = 1000;
const GUARD = 20;

function pow10(n) { return 10n ** BigInt(n); }

/** arctan(1/x) in fixed point with scale `one`. */
function arctanInv(x, one) {
  const x2 = BigInt(x * x);
  let term = one / BigInt(x);
  let sum = term;
  let k = 1n;
  let sign = -1n;
  while (term > 0n) {
    term /= x2;
    k += 2n;
    sum += (sign * term) / k;
    sign = -sign;
  }
  return sum;
}

function piFixed(one) { return 4n * (4n * arctanInv(5, one) - arctanInv(239, one)); }

function eFixed(one) {
  let term = one;
  let sum = one;
  for (let k = 1n; term > 0n; k += 1n) { term /= k; sum += term; }
  return sum;
}

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function ln2Fixed(one) {
  // ln 2 = Σ 1/(k·2^k)
  let sum = 0n;
  let pw = one;
  for (let k = 1n; pw > 0n; k += 1n) { pw >>= 1n; sum += pw / k; }
  return sum;
}

/** Euler–Mascheroni γ by the Brent–McMillan method with n = 2^m. */
function gammaFixed(one, digits) {
  const m = Math.ceil(Math.log2(0.6 * digits + 10));
  const n = BigInt(2 ** m);
  const n2 = n * n;
  const lnN = BigInt(m) * ln2Fixed(one);
  let a = -lnN;
  let b = one;
  let u = a;
  let v = b;
  for (let k = 1n; k < 8n * n; k += 1n) {
    b = (b * n2) / (k * k);
    a = ((a * n2) / k + b) / k;
    u += a;
    v += b;
    if (b === 0n && a === 0n) break;
  }
  return (u * one) / v;
}

const cache = new Map();

/**
 * Decimals of a constant ('pi', 'e', 'phi', 'gamma') as a string without the
 * decimal point, plus the whole part. Returns { whole, decimals }.
 */
export function constantDigits(name, count = MAX_DIGITS) {
  const n = Math.max(1, Math.min(MAX_DIGITS, Math.floor(count)));
  const hit = cache.get(name);
  if (hit && hit.decimals.length >= n) return { whole: hit.whole, decimals: hit.decimals.slice(0, n) };
  const digits = MAX_DIGITS;
  const one = pow10(digits + GUARD);
  let value;
  if (name === 'pi') value = piFixed(one);
  else if (name === 'e') value = eFixed(one);
  else if (name === 'phi') value = (one + isqrt(5n * one * one)) / 2n;
  else if (name === 'gamma') value = gammaFixed(one, digits + GUARD);
  else return null;
  const text = value.toString().padStart(digits + GUARD + 1, '0');
  const whole = text.slice(0, text.length - digits - GUARD);
  const decimals = text.slice(text.length - digits - GUARD).slice(0, digits);
  cache.set(name, { whole, decimals });
  return { whole, decimals: decimals.slice(0, n) };
}

/** Digit at a position after the decimal point (position 0 is the whole part). */
export function digitAt(name, position) {
  const { whole, decimals } = constantDigits(name);
  if (position === 0) return whole;
  if (!Number.isInteger(position) || position < 0 || position > MAX_DIGITS) return null;
  return decimals[position - 1];
}

/** Where a digit sequence occurs after the decimal point: positions of its first digit. */
export function findDigits(name, sequence, limit = 20) {
  const { decimals } = constantDigits(name);
  const out = [];
  if (!sequence) return out;
  let i = decimals.indexOf(sequence);
  while (i !== -1 && out.length < limit) {
    out.push(i + 1);
    i = decimals.indexOf(sequence, i + 1);
  }
  return out;
}

// ---------- Fibonacci and Lucas ----------

export const MAX_FIB_INDEX = 5000;

function fibPair(n) {
  // Fast doubling: returns [F(n), F(n+1)].
  if (n === 0n) return [0n, 1n];
  const [a, b] = fibPair(n >> 1n);
  const c = a * (2n * b - a);
  const d = a * a + b * b;
  return n & 1n ? [d, c + d] : [c, d];
}

/** F(n) as a BigInt, n ≥ 0. */
export function fibonacci(n) { return fibPair(BigInt(n))[0]; }

/** L(n) = F(n−1) + F(n+1), n ≥ 0. */
export function lucas(n) {
  if (n === 0) return 2n;
  const [f, g] = fibPair(BigInt(n)); // F(n), F(n+1)
  return 2n * g - f; // F(n−1) + F(n+1) = (F(n+1) − F(n)) + F(n+1)
}

function indexIn(fn, value) {
  let prev = null;
  for (let i = 0; i <= MAX_FIB_INDEX; i += 1) {
    const v = fn(i);
    if (v === value) return i;
    if (v > value && prev !== null && v > prev) return null;
    prev = v;
  }
  return null;
}

/** Index of a number in the Fibonacci sequence (the lowest one for 1), or null. */
export function fibonacciIndex(value) {
  const v = BigInt(value);
  return v < 0n ? null : indexIn(fibonacci, v);
}

/** Index of a number in the Lucas sequence, or null. */
export function lucasIndex(value) {
  const v = BigInt(value);
  return v < 1n ? null : indexIn(lucas, v);
}

// ---------- Dates ----------

/** Read 2026-12-08, 20261208, 8.12.2026 or 8/12/2026 (day first). Returns { y, m, d } or null. */
export function parseDate(text) {
  const s = String(text).trim();
  let m = s.match(/^(\d{4})[-/.\s]?(\d{1,2})[-/.\s]?(\d{1,2})$/);
  let y; let mo; let d;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    m = s.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})$/);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const t = new Date(Date.UTC(2000, mo - 1, d));
  t.setUTCFullYear(y);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

function utcMs({ y, m, d }) {
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  return t.getTime();
}

/** Julian Day Number of the date at noon UT (a whole number). */
export function julianDayNumber(date) { return Math.round(utcMs(date) / 86400000) + 2440588; }

export function isLeapYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

/** Info about a date: day of year, weekday (0 = Monday … 6 = Sunday), ISO week, Julian date. */
export function dateInfo(date) {
  const ms = utcMs(date);
  const dayOfYear = Math.round((ms - utcMs({ y: date.y, m: 1, d: 1 })) / 86400000) + 1;
  const weekday = (new Date(ms).getUTCDay() + 6) % 7;
  // ISO week: the week with the year's first Thursday.
  const thursday = new Date(ms + (3 - weekday) * 86400000);
  const isoYear = thursday.getUTCFullYear();
  const jan1 = new Date(Date.UTC(2000, 0, 1));
  jan1.setUTCFullYear(isoYear);
  const week = Math.floor((thursday.getTime() - jan1.getTime()) / 86400000 / 7) + 1;
  const jdn = julianDayNumber(date);
  return {
    dayOfYear,
    daysInYear: isLeapYear(date.y) ? 366 : 365,
    weekday,
    isoWeek: week,
    isoYear,
    julianDayNumber: jdn,
    julianDate: jdn - 0.5, // at 00:00 UT
    modifiedJulianDate: jdn - 2400001,
    leap: isLeapYear(date.y),
  };
}

/** Whole days from a to b (negative if b is earlier). */
export function daysBetween(a, b) { return Math.round((utcMs(b) - utcMs(a)) / 86400000); }
