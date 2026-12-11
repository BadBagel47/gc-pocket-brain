// Travel there with Vilse (F-029): a link that opens the owner's public transport app
// Vilse with a destination (vilse F-075). The parameters stay after # in the browser:
//   https://badbagel47.github.io/vilse/#till=59.858100,17.644300&namn=Name&framme=2026-12-14T10:00
// till = lat,lon in decimal degrees; namn = at most 80 characters; framme = wanted arrival
// in Swedish local time (Vilse ignores a time that has passed).

export const VILSE_URL = 'https://badbagel47.github.io/vilse/';

/** The arrival for an event: its start as written in the file, only when it has a time. */
export function eventArrival(placed) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(placed || '');
  if (!m || (m[2] === '00' && m[3] === '00')) return '';
  return `${m[1]}T${m[2]}:${m[3]}`;
}

/** The Vilse link for a point, or '' when the point is not a coordinate. */
export function vilseUrl({ lat, lon }, name = '', arrive = '') {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return '';
  const parts = [`till=${lat.toFixed(6)},${lon.toFixed(6)}`];
  // Cut by characters, not code units: half an emoji would make encodeURIComponent throw.
  const n = [...String(name || '').replace(/\s+/g, ' ').trim()].slice(0, 80).join('');
  if (n) parts.push(`namn=${encodeURIComponent(n)}`);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(arrive)) parts.push(`framme=${arrive}`);
  return `${VILSE_URL}#${parts.join('&')}`;
}
