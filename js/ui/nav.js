// Navigate to a point (F-022, F-027): an arrow, the distance and the GPS accuracy.
// Position and compass come from geo-kit (vendor/geo-kit, the owner's shared module), so
// its fixes reach this page too: true north, iPhone handling, calibration, weak-GPS notices
// and an accuracy cone around the arrow. The phone is held flat like a map (decision
// 2026-12-08); the compass is not required and computers without GPS may open the page.
// geo-kit's screens (permissions, blocked access, calibration) cover only the navigation
// area, so the back button always stays reachable. The screen is kept on while this page
// is open, and GPS and compass are switched off when you leave it.

import { GeoKit, mountGeoKitUI, accuracyCone, continuousAngle, getTexts, fill } from '../../vendor/geo-kit/index.js';
import { parseCoordinate, inverse, formatDMM, formatDistance } from '../lib/coords.js';
import { h, icon, ICONS, copyText, raw, vilseLink } from './dom.js';
import { vilseUrl } from '../lib/vilse.js';
import { t, getLang } from '../i18n.js';

let toast = () => {};
let kit = null;
let ui = null;
let unsubscribe = null;
let target = null;
let wakeLock = null;
let active = false;
let shownAngle = 0; // the arrow's angle so far, turned the short way round
let northAngle = 0; // the N mark's angle so far (UI-07: it shows where north really is)
let frame = 0;

const DIRS = { en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], sv: ['N', 'NO', 'Ö', 'SO', 'S', 'SV', 'V', 'NV'] };
const compassWord = (deg) => DIRS[getLang()][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// geo-kit's status messages ("bar"), shown in the page's own status line.
const BAR_TEXT = {
  searching: 'barSearching', weak: 'barWeak', stale: 'barStale', flatter: 'barFlatter', 'hold-up': 'barHoldUp',
  'hold-lower': 'barHoldLower', 'compass-stale': 'barCompassStale', calibrate: 'barCalibrate', course: 'barCourse',
  'no-compass': 'barNoCompass', coarse: 'barCoarse', 'no-compass-device': 'barNoCompassDevice',
};

/** geo-kit's texts are written for games: these fit navigating to a cache. */
function textOverrides() {
  return {
    app: 'Pocket Brain',
    introTitle: t('Navigate with GPS'),
    introBody: t('Pocket Brain shows the distance and the direction to the destination. It uses:'),
    introCompassMap: t('The compass, to turn the arrow the way you face.'),
    introPrivacy: t('Your position stays on this device.'),
    continueWithoutCompass: t('Navigate without the compass'),
    locationDeniedBody: t('Navigation needs your position. Allow it like this, then tap Try again:'),
    barNoCompass: t('No compass: hold the phone with the top towards north.'),
    barCalibrate: t('Compass unsure.'),
  };
}

export function initNav(opts) {
  toast = opts.toast;
  document.addEventListener('visibilitychange', () => {
    if (active && document.visibilityState === 'visible') keepScreenOn();
  });
  document.getElementById('nav-compass').addEventListener('click', () => kit?.retryCompass());
  document.getElementById('nav-calibrate').addEventListener('click', () => { ui?.showCalibration(); scheduleRender(); });
}

/** Show the navigation page for #/nav?to=lat,lon&name=…&back=… Returns false without a target. */
export function showNav(params) {
  const point = parseCoordinate(params.get('to') || '');
  if (!point) return false;
  target = { ...point, name: (params.get('name') || '').slice(0, 120) };
  const back = params.get('back') || '';
  document.getElementById('nav-name').textContent = target.name || t('Destination');
  document.getElementById('nav-back').href = /^#\/(gc|caches|map|imported|events)\b/.test(back) ? back : '#/map';
  const coordText = formatDMM(target);
  document.getElementById('nav-target').replaceChildren(...[
    h('span', { class: 'mono' }, raw(coordText)),
    h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(coordText, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
    h('a', { class: 'button button--small', href: `#/map?p=${target.lat.toFixed(6)},${target.lon.toFixed(6)}` }, icon(ICONS.pin, { size: 16 }), 'Show on map'),
    vilseLink(() => vilseUrl(target, target.name))].filter(Boolean));
  if (!active) {
    // A new visit starts with north up and the arrow pointing up, without turning from the last visit.
    shownAngle = 0;
    northAngle = 0;
    for (const id of ['nav-pointer', 'nav-north', 'nav-cone']) document.getElementById(id).style.transform = '';
    document.querySelector('#nav-north span').style.transform = '';
    startKit(); // a new destination while open keeps GPS and compass running
  }
  active = true;
  render();
  keepScreenOn();
  return true;
}

function startKit() {
  // One GeoKit while the page is open. It starts by itself when the position is already
  // allowed (on iPhone the compass then still needs a tap); otherwise its start screen asks.
  // Computers have no compass: asking for one there would only show a pointless screen.
  const touch = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
  kit = new GeoKit({ heading: touch ? 'map' : false });
  ui = mountGeoKitUI(kit, {
    lang: getLang() === 'sv' ? 'sv' : 'en',
    texts: textOverrides(),
    container: document.getElementById('nav-body'),
    className: 'pb-geokit',
    noGps: 'allow',
    requireCompass: false,
    waitForFix: false, // the page itself shows "Finding your position…"
    showBar: false, // its messages go in the page's status line instead
    onScreen: (screen) => {
      // A closed screen takes the focused button with it: put keyboard focus back on the page.
      if (screen || document.activeElement !== document.body) return;
      const calibrate = document.getElementById('nav-calibrate');
      (calibrate.hidden ? document.getElementById('h-nav') : calibrate).focus({ preventScroll: true });
    },
  });
  unsubscribe = kit.subscribe(scheduleRender);
}

/** Called when leaving the page: GPS, compass and the screen lock are switched off. */
export function stopNav() {
  if (!active) return;
  active = false;
  unsubscribe?.();
  ui?.destroy();
  kit?.stop();
  kit?.destroy();
  // Workaround for a geo-kit 0.6.0 race (reported to the owner): a kit destroyed while it
  // still checks the location permission (at most 1.2 s) starts GPS afterwards. Destroy it
  // again once that check is over. Remove when geo-kit guards against it.
  const old = kit;
  if (old) setTimeout(() => old.destroy(), 1500);
  unsubscribe = ui = kit = null;
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  cancelAnimationFrame(frame);
  frame = 0;
}

// The compass fires many times a second: draw at most once per frame.
function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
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

/**
 * The accuracy cone as a soft field along the ring (UI-07): a band between two radii,
 * pointing up, ±half degrees wide (viewBox 0 0 100 100). It fades towards the middle.
 */
function conePath(half) {
  const a = (Math.min(half, 179) * Math.PI) / 180;
  const big = half > 90 ? 1 : 0;
  const pt = (r, s) => `${(50 + s * r * Math.sin(a)).toFixed(2)} ${(50 - r * Math.cos(a)).toFixed(2)}`;
  const R = 49;
  const r = 24;
  return `M${pt(r, -1)} L${pt(R, -1)} A${R} ${R} 0 ${big} 1 ${pt(R, 1)} L${pt(r, 1)} A${r} ${r} 0 ${big} 0 ${pt(r, -1)} Z`;
}

/** "320 m" as a big number and a small unit. */
function showDistance(el, text) {
  if (el.dataset.text === text) return; // unchanged: nothing to redraw (compass frames)
  el.dataset.text = text;
  const m = /^(.*\d)\s+(\S+)$/.exec(text);
  if (!m) { el.textContent = text; return; }
  el.replaceChildren(h('span', { class: 'nav-distance__num' }, raw(m[1])), h('span', { class: 'nav-distance__unit' }, raw(` ${m[2]}`)));
}

/** The status line: our own messages first, then geo-kit's notices. */
function statusText(state, guidance, fix, close) {
  if (state.location?.status === 'unsupported') return t('This browser cannot share your position.');
  if (guidance?.screen) return ''; // geo-kit's screen explains it
  const bar = guidance?.bar;
  // A rough or weak position comes first: "you are close" would not be trustworthy then.
  const gpsNotice = bar === 'coarse' || bar === 'weak' || bar === 'stale' || bar === 'searching';
  if (close && !gpsNotice) return t('You are close – start looking around.');
  if (bar && bar !== 'no-compass' && bar !== 'no-compass-device') {
    const texts = getTexts(getLang() === 'sv' ? 'sv' : 'en', textOverrides());
    return fill(texts[BAR_TEXT[bar]], { accuracy: guidance.values.accuracy ?? '' });
  }
  const status = state.location?.status;
  if (!fix && (status === 'searching' || status === 'requesting')) return t('Finding your position…');
  return '';
}

function compassText(state) {
  const { direction, compass } = state;
  if (!compass && direction.source !== 'course') return t('North is up');
  if (direction.source === 'course') return t('Direction from walking (no compass)');
  if (direction.source !== 'compass' || direction.heading == null) {
    if (compass?.needsGesture && compass.status === 'off') return t('Compass off');
    return t('No compass: hold the phone with the top towards north.');
  }
  if (direction.accuracy == null) return t('Compass on');
  return direction.accuracySource === 'estimated'
    ? t('Compass ±{deg}° (estimated)', { deg: Math.round(direction.accuracy) })
    : t('Compass ±{deg}°', { deg: Math.round(direction.accuracy) });
}

function render() {
  if (!active || !target || !kit) return;
  const state = kit.getState();
  const guidance = ui?.guidance();
  const fix = state.location?.fix || null;
  const { direction } = state;
  const arrow = document.getElementById('nav-arrow');
  const pointer = document.getElementById('nav-pointer');
  const north = document.getElementById('nav-north');
  const cone = document.getElementById('nav-cone');
  const dist = document.getElementById('nav-distance');
  const info = document.getElementById('nav-info');
  const bearingLine = document.getElementById('nav-bearing');
  const compass = state.compass;
  // While a geo-kit screen is open, the page under it cannot be used (Tab skips it), but
  // the back button and screen readers still reach the rest: the screen is not modal.
  document.querySelector('#nav-body .nav-card').inert = !!guidance?.screen;
  for (const el of document.querySelectorAll('#nav-body [aria-modal]')) el.removeAttribute('aria-modal');
  // On iPhone the compass needs a tap; the button stays if its first question was skipped.
  document.getElementById('nav-compass').hidden = !(state.started && compass?.needsGesture && compass.status === 'off');
  document.getElementById('nav-calibrate').hidden = direction.source !== 'compass' && guidance?.barAction !== 'calibrate';

  // N sits where north really is: turned against the way the phone faces (UI-07).
  const heading = direction.heading;
  northAngle = continuousAngle(northAngle, heading == null ? 0 : -heading);
  north.style.transform = `rotate(${Math.round(northAngle)}deg)`;
  north.firstElementChild.style.transform = `rotate(${-Math.round(northAngle)}deg)`;

  if (!fix) {
    showDistance(dist, '–');
    arrow.classList.add('is-waiting');
    cone.toggleAttribute('hidden', true);
    info.replaceChildren();
    info.dataset.key = '';
    bearingLine.textContent = '';
    document.getElementById('nav-status').textContent = statusText(state, guidance, null, false);
    return;
  }
  const r = inverse(fix, target);
  const bearing = r.initialBearing;
  const turn = heading == null ? bearing : bearing - heading;
  // Turn the short way: crossing north must not spin the arrow a full circle.
  shownAngle = continuousAngle(shownAngle, turn);
  const rotate = `rotate(${Math.round(shownAngle)}deg)`;
  arrow.classList.remove('is-waiting');
  pointer.style.transform = rotate;

  // The accuracy cone: how far off the arrow may be because of the compass (like map apps).
  const c = direction.source === 'compass' ? accuracyCone(direction) : null;
  cone.toggleAttribute('hidden', !c); // an SVG element has no .hidden property
  if (c) {
    cone.querySelector('path').setAttribute('d', conePath(c.halfAngle));
    cone.classList.toggle('is-estimated', direction.accuracySource === 'estimated');
    cone.style.transform = rotate;
  }

  showDistance(dist, formatDistance(r.distance));
  // Close: within the GPS accuracy, but never trust more than 30 m from a fix.
  const close = state.location?.status === 'ok' && r.distance <= Math.max(8, Math.min(fix.accuracy || 0, 30));
  document.getElementById('nav-status').textContent = statusText(state, guidance, fix, close);
  // GPS on the left with a dot (green when it is good), the compass on the right.
  const acc = Math.round(fix.accuracy || 0);
  // The compass fires many times a second: rebuild this line only when its text changes.
  const metaKey = `${acc}|${compassText(state)}`;
  if (info.dataset.key !== metaKey) {
    info.dataset.key = metaKey;
    info.replaceChildren(
      h('span', { class: 'nav-meta__gps' }, h('i', { class: `nav-meta__dot${acc > 20 ? ' is-weak' : ''}`, 'aria-hidden': 'true' }), raw(t('GPS ±{m} m', { m: acc }))),
      h('span', { class: 'nav-meta__compass' }, raw(compassText(state))));
  }
  bearingLine.textContent = t('Bearing {deg}° ({dir})', { deg: Math.round(bearing), dir: compassWord(bearing) });
}
