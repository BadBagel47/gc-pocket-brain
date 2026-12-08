// Navigate to a point (F-022, shares F-012): an arrow, the distance and the GPS
// accuracy. The arrow turns with the phone when it has a compass; otherwise it
// points as if the top of the phone faces north. The screen is kept on while
// this page is open, and the GPS is switched off when you leave it.

import { parseCoordinate, inverse, formatDMM, formatDistance } from '../lib/coords.js';
import { h, icon, ICONS, copyText, raw } from './dom.js';
import { t, getLang } from '../i18n.js';

let toast = () => {};
let watchId = null;
let target = null;
let last = null; // last GPS fix { lat, lon, accuracy }
let heading = null; // degrees clockwise from north, or null without a compass
let wakeLock = null;
let orientationOn = false;
let active = false;
let shownAngle = 0; // the arrow's angle so far, turned the short way round
let frame = 0;

const DIRS = { en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], sv: ['N', 'NO', 'Ö', 'SO', 'S', 'SV', 'V', 'NV'] };
const compassWord = (deg) => DIRS[getLang()][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export function initNav(opts) {
  toast = opts.toast;
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.visibilityState === 'visible') { keepScreenOn(); startGps(); } else stopGps();
  });
}

/** Show the navigation page for #/nav?to=lat,lon&name=…&back=… Returns false without a target. */
export function showNav(params) {
  const point = parseCoordinate(params.get('to') || '');
  if (!point) return false;
  target = { ...point, name: (params.get('name') || '').slice(0, 120) };
  const back = params.get('back') || '';
  active = true;
  last = null;
  document.getElementById('nav-name').textContent = target.name || t('Destination');
  document.getElementById('nav-back').href = /^#\/(gc|caches|map|imported|events)\b/.test(back) ? back : '#/map';
  const coordText = formatDMM(target);
  document.getElementById('nav-target').replaceChildren(
    h('span', { class: 'mono' }, raw(coordText)),
    h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(coordText, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
    h('a', { class: 'button button--small', href: `#/map?p=${target.lat.toFixed(6)},${target.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map'));
  render();
  startGps();
  startCompass(false);
  keepScreenOn();
  return true;
}

/** Called when leaving the page: GPS, compass and the screen lock are switched off. */
export function stopNav() {
  if (!active) return;
  active = false;
  stopGps();
  if (orientationOn) {
    window.removeEventListener('deviceorientationabsolute', onOrientation);
    window.removeEventListener('deviceorientation', onOrientation);
    orientationOn = false;
  }
  heading = null;
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  cancelAnimationFrame(frame);
  frame = 0;
}

function startGps() {
  if (watchId != null) return;
  if (!('geolocation' in navigator)) {
    setStatus(t('This browser cannot share your position.'));
    return;
  }
  setStatus(t('Finding your position…'));
  watchId = navigator.geolocation.watchPosition((pos) => {
    last = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy };
    render();
  }, (err) => {
    setStatus(t(err.code === 1 ? 'Position not allowed. You can allow it in the browser settings.' : 'Could not find your position.'));
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
}

function stopGps() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function onOrientation(e) {
  let deg = null;
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) deg = e.webkitCompassHeading; // iPhone
  else if (e.absolute && typeof e.alpha === 'number') deg = 360 - e.alpha; // Android
  if (deg == null) return;
  const screenAngle = (screen.orientation && screen.orientation.angle) || 0;
  heading = (deg + screenAngle + 360) % 360;
  // The compass fires many times a second: draw at most once per frame.
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
}

/** Listen to the compass. On iPhone this needs a tap (fromTap) to ask for permission. */
async function startCompass(fromTap) {
  if (orientationOn) return;
  const DOE = window.DeviceOrientationEvent;
  if (!DOE) return;
  if (typeof DOE.requestPermission === 'function') {
    if (!fromTap) { render(); return; }
    try {
      if ((await DOE.requestPermission()) !== 'granted') { toast('Compass not allowed.'); return; }
    } catch {
      return;
    }
  }
  window.addEventListener('deviceorientationabsolute', onOrientation);
  window.addEventListener('deviceorientation', onOrientation);
  orientationOn = true;
  render();
}

async function keepScreenOn() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    const old = wakeLock;
    wakeLock = null;
    old?.release?.().catch(() => {});
    const lock = await navigator.wakeLock.request('screen');
    // The page may have been left while waiting: let the screen turn off again.
    if (!active) { lock.release().catch(() => {}); return; }
    wakeLock = lock;
  } catch {
    wakeLock = null; // not allowed (e.g. battery saver): the page still works
  }
}

function setStatus(text) {
  document.getElementById('nav-status').textContent = text;
}

function render() {
  if (!active || !target) return;
  const arrow = document.getElementById('nav-arrow');
  const dist = document.getElementById('nav-distance');
  const info = document.getElementById('nav-info');
  const compassBtn = document.getElementById('nav-compass');
  const needsTap = !orientationOn && typeof window.DeviceOrientationEvent?.requestPermission === 'function';
  compassBtn.hidden = !needsTap;

  if (!last) {
    dist.textContent = '–';
    arrow.classList.add('is-waiting');
    info.textContent = '';
    return;
  }
  const r = inverse(last, target);
  const bearing = r.initialBearing;
  const turn = heading == null ? bearing : bearing - heading;
  // Turn the short way: crossing north must not spin the arrow a full circle.
  const delta = ((((turn - shownAngle) % 360) + 540) % 360) - 180;
  shownAngle += delta;
  arrow.classList.remove('is-waiting');
  arrow.style.transform = `rotate(${Math.round(shownAngle)}deg)`;
  dist.textContent = formatDistance(r.distance);
  const close = r.distance <= Math.max(8, last.accuracy || 0);
  setStatus(close ? t('You are close – start looking around.') : '');
  info.textContent = [
    t('Bearing {deg}° ({dir})', { deg: Math.round(bearing), dir: compassWord(bearing) }),
    t('GPS accuracy ±{m} m', { m: Math.round(last.accuracy || 0) }),
    heading == null ? t('No compass: hold the phone with the top towards north.') : t('Compass on'),
  ].join(' · ');
}

document.addEventListener('click', (e) => {
  if (e.target.closest?.('#nav-compass')) startCompass(true);
});
