// Map gestures like the big map apps (F-043), on top of Leaflet's own drag and pinch:
// - double tap zooms in where you tap (also a mouse double click);
// - double tap, hold and drag up or down zooms smoothly with one finger (down = in);
// - a tap with two fingers zooms out;
// - a single tap is only reported once a double tap is ruled out, and never when it
//   opened a cache's popup or landed on one of Leaflet's own controls.
// Pointer events cover touch, pen and mouse alike. The second tap of a double tap is
// taken from Leaflet in the capture phase, so its drag handler never sees it.

const TAP_MS = 250; // the longest press that still counts as a tap
const DOUBLE_MS = 300; // the longest gap between the two taps of a double tap
const SLOP = 10; // px a finger may move and still tap
const DOUBLE_SLOP = 40; // px allowed between the two taps of a double tap
const PX_PER_ZOOM = 120; // one-finger zoom: px of vertical movement per zoom level

export function attachMapGestures(map, L, { onTap } = {}) {
  const el = map.getContainer();
  const fingers = new Map(); // pointerId -> { x, y, t, moved }
  let lastTap = null; // { x, y, t }
  let tapTimer = 0;
  let oneFinger = null; // { id, y0, zoom0, at, moved }
  let twoFinger = null; // { t, moved }
  let popupAt = 0;
  let swallowClicksUntil = 0;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const now = () => performance.now();
  const local = (e) => {
    const r = el.getBoundingClientRect();
    return L.point(e.clientX - r.left, e.clientY - r.top);
  };
  const onControl = (e) => Boolean(e.target?.closest?.('.leaflet-control, .leaflet-popup'));
  const take = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
  const clampZoom = (z) => Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), z));

  map.on('popupopen', () => { popupAt = now(); });

  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || onControl(e)) return;
    const t = now();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t, moved: false });
    if (fingers.size === 2) {
      // Two fingers: a pinch for Leaflet, or a two-finger tap for us.
      clearTimeout(tapTimer); lastTap = null; oneFinger = null;
      twoFinger = { t, moved: false };
      return;
    }
    if (fingers.size > 2) { twoFinger = null; return; }
    if (lastTap && t - lastTap.t < DOUBLE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_SLOP) {
      // The second tap of a double tap: ours, not Leaflet's.
      clearTimeout(tapTimer); lastTap = null;
      take(e);
      swallowClicksUntil = t + 600;
      oneFinger = { id: e.pointerId, y0: e.clientY, zoom0: map.getZoom(), at: local(e), moved: false };
    }
  }, true);

  el.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > SLOP) {
      f.moved = true;
      if (twoFinger) twoFinger.moved = true;
    }
    if (oneFinger && e.pointerId === oneFinger.id) {
      take(e);
      if (!f.moved) return;
      oneFinger.moved = true;
      map.setZoomAround(oneFinger.at, clampZoom(oneFinger.zoom0 + (e.clientY - oneFinger.y0) / PX_PER_ZOOM), { animate: false });
    }
  }, true);

  const release = (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    const t = now();
    if (oneFinger && e.pointerId === oneFinger.id) {
      take(e);
      if (!oneFinger.moved && e.type === 'pointerup') map.setZoomAround(oneFinger.at, clampZoom(Math.round(map.getZoom()) + 1), { animate: !reduced() });
      oneFinger = null;
      return;
    }
    if (twoFinger) {
      if (!fingers.size) {
        if (!twoFinger.moved && e.type === 'pointerup' && t - twoFinger.t < TAP_MS + 100) {
          map.setZoom(clampZoom(Math.round(map.getZoom()) - 1), { animate: !reduced() });
        }
        twoFinger = null;
      }
      return;
    }
    if (e.type !== 'pointerup' || f.moved || t - f.t > TAP_MS) return;
    lastTap = { x: e.clientX, y: e.clientY, t };
    const at = map.containerPointToLatLng(local(e));
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
      lastTap = null;
      if (now() - popupAt < DOUBLE_MS + 300) return; // the tap opened a cache's popup
      onTap?.({ lat: at.lat, lon: at.lng });
    }, DOUBLE_MS);
  };
  el.addEventListener('pointerup', release, true);
  el.addEventListener('pointercancel', release, true);

  // The browser's own click and double click after our double tap must not reach Leaflet
  // (it would open a popup under the finger or zoom a second time).
  for (const type of ['click', 'dblclick']) {
    el.addEventListener(type, (e) => { if (now() < swallowClicksUntil && !onControl(e)) take(e); }, true);
  }
}
