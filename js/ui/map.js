// Map tab: OpenStreetMap via Leaflet, loaded only when the tab is first opened.
// Shows your folders' finals and listed coordinates, imported caches by type and
// status (F-022), the route of one cache (#/map?gc=CODE), a requested point,
// your position on request, and the coordinate of any spot you tap.

import { listCaches, listImported, getImported } from '../lib/store.js';
import { parseCoordinate, formatDMM } from '../lib/coords.js';
import { isEventType } from '../lib/gpx.js';
import { routeOf } from '../lib/route.js';
import { h, icon, ICONS, copyText, raw } from './dom.js';
import { t } from '../i18n.js';
import { statusOf, navHref } from './imported.js';
import { attachMapGestures } from './mapgestures.js';

const UPPSALA = [59.8586, 17.6389];
const INK = '#1E2A22';
// Bright fills with a white edge, so the dots stand out from the map's greens and greys
// and from each other (F-044). The legend in css/app.css (.dot--*) uses the same colours.
const COLORS = { Mystery: '#2F80ED', Multi: '#F08A24', Traditional: '#27AE60', event: '#B04FD8', other: '#64748B', found: '#A3ABA3', dnf: '#F2C230' };
const EDGE = '#FFFFFF';
const STATUS_TEXT = { none: 'Not started', 'in-progress': 'In progress', solved: 'Solved', found: 'Found', dnf: 'Did not find' };
let map = null;
let layer = null; // folders, requested point, your position
let importedLayer = null;
let routeLayer = null;
let loading = null;
let toast = () => {};
let meMarker = null;
let bounds = [];
let drawSeq = 0;
const view = { showImported: true, hideFound: false };

export function initMap(opts) {
  toast = opts.toast;
  document.getElementById('map-locate').addEventListener('click', locate);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById('map-zoom-in').addEventListener('click', () => map?.setZoom(Math.round(map.getZoom()) + 1, { animate: !reduced() }));
  document.getElementById('map-zoom-out').addEventListener('click', () => map?.setZoom(Math.round(map.getZoom()) - 1, { animate: !reduced() }));
  window.addEventListener('online', () => { document.getElementById('map-offline').hidden = true; });
  const showImported = document.getElementById('map-show-imported');
  const hideFound = document.getElementById('map-hide-found');
  const redraw = async () => {
    if (!window.L || !map) return;
    bounds = [];
    await drawCaches(window.L, await drawImported(window.L));
    if (meMarker) meMarker.addTo(layer);
  };
  showImported.addEventListener('change', () => { view.showImported = showImported.checked; redraw(); });
  hideFound.addEventListener('change', () => { view.hideFound = hideFound.checked; redraw(); });

  // Layers (UI-08): the layer choices, the legend and the field tools in a panel over the map.
  const btn = document.getElementById('map-layers-btn');
  btn.addEventListener('click', () => setPanel(document.getElementById('map-panel').hidden));
  document.getElementById('map-panel').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { setPanel(false); btn.focus(); }
  });
  btn.addEventListener('keydown', (e) => { if (e.key === 'Escape') setPanel(false); });
}

function setPanel(open) {
  document.getElementById('map-panel').hidden = !open;
  document.getElementById('map-layers-btn').setAttribute('aria-expanded', String(open));
}

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  // Wait for both the styles and the script: Leaflet measures and animates the
  // map using its CSS, so creating the map before the CSS is in draws it wrong.
  const css = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'vendor/leaflet/leaflet.css';
    link.onload = resolve;
    link.onerror = resolve;
    document.head.append(link);
  });
  const js = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/leaflet/leaflet.js';
    script.onload = () => resolve(window.L);
    script.onerror = () => reject(new Error('Leaflet failed to load'));
    document.head.append(script);
  });
  loading = Promise.all([css, js]).then(([, L]) => L).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Show the map; params may hold p=lat,lon (a point) and gc=CODE (one imported cache and its route). */
export async function showMap(params) {
  setPanel(false);
  const offline = !navigator.onLine;
  document.getElementById('map-offline').hidden = !offline;
  let L;
  try {
    L = await loadLeaflet();
  } catch {
    document.getElementById('map-offline').hidden = false;
    return;
  }
  if (!map) {
    // Canvas markers keep a map with a thousand caches smooth on a phone.
    // Our own zoom buttons sit with the other map buttons (F-045); double tap is ours (F-043).
    // zoomSnap 0 lets the one-finger zoom and pinch stop between whole zoom levels.
    map = L.map('map', { zoomControl: false, doubleClickZoom: false, zoomSnap: 0, attributionControl: true, preferCanvas: true }).setView(UPPSALA, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: t('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'),
    }).addTo(map);
    importedLayer = L.layerGroup().addTo(map);
    layer = L.layerGroup().addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    // The zoom level on the element, for the smoke test and nothing else.
    map.on('zoomend', () => { map.getContainer().dataset.zoom = map.getZoom().toFixed(2); });
    attachMapGestures(map, L, {
      onTap: (point) => {
        if (!document.getElementById('map-panel').hidden) { setPanel(false); return; } // a tap beside the panel closes it
        showReadout(point);
      },
    });
  }
  // The tab was hidden while the map was created: let it measure itself again.
  setTimeout(() => map.invalidateSize(), 50);
  bounds = [];
  const importedCodes = await drawImported(L);
  await drawCaches(L, importedCodes);

  routeLayer.clearLayers();
  const code = (params.get('gc') || '').toUpperCase();
  const p = params.get('p');
  let placed = false;
  if (code) placed = await drawRoute(L, code, !p);

  if (p) {
    const point = parseCoordinate(p);
    if (point) {
      L.circleMarker([point.lat, point.lon], { radius: 9, color: INK, weight: 2, fillColor: '#C4621D', fillOpacity: 1 })
        .bindPopup(formatDMM(point)).addTo(layer).openPopup();
      map.setView([point.lat, point.lon], Math.max(map.getZoom(), 16), { animate: false });
      showReadout(point);
      placed = true;
    }
  }
  // Several points from a tool (at most 200): small markers, and the map fits them all.
  const pts = (params.get('pts') || '').split(';').slice(0, 200).map(parseCoordinate).filter(Boolean);
  if (pts.length) {
    for (const pt of pts) {
      L.circleMarker([pt.lat, pt.lon], { radius: 6, color: INK, weight: 2, fillColor: '#C4621D', fillOpacity: 1 })
        .bindPopup(formatDMM(pt)).addTo(layer);
    }
    map.fitBounds(pts.map((pt) => [pt.lat, pt.lon]), { padding: [30, 30], maxZoom: 16, animate: false });
    placed = true;
  }
  // The first time, show all caches.
  if (!placed && !map._pbFitted && bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15, animate: false });
  map._pbFitted = true;
  if (meMarker) meMarker.addTo(layer);
}

function typeColor(type) {
  if (COLORS[type]) return COLORS[type];
  return isEventType(type) ? COLORS.event : COLORS.other;
}

/** Imported caches as dots: colour by type, grey when found, yellow when not found, a thick ring when solved. */
async function drawImported(L) {
  const seq = ++drawSeq;
  const [caches, folders] = await Promise.all([listImported(), listCaches()]);
  if (seq !== drawSeq) return new Set(); // a newer draw has started
  importedLayer.clearLayers();
  const folderByCode = new Map(folders.filter((f) => f.code).map((f) => [f.code, f]));
  document.getElementById('map-layers').hidden = !caches.length;
  document.getElementById('map-legend').hidden = !caches.length;
  // Folders of imported caches are drawn here; with the layer hidden they are drawn as folders.
  if (!view.showImported) return new Set();
  const codes = new Set(caches.map((c) => c.code));
  for (const c of caches) {
    const folder = folderByCode.get(c.code) || null;
    const status = statusOf(c, folder);
    if (view.hideFound && status === 'found') continue;
    const route = routeOf(c, { folderFinal: folder?.final || '' });
    const at = route.final || route.listed;
    if (!at) continue;
    const solved = Boolean(route.final) && status !== 'found';
    const fill = status === 'found' ? COLORS.found : status === 'dnf' ? COLORS.dnf : typeColor(c.type);
    const popup = () => h('div', { class: 'map-popup' },
      h('strong', {}, raw(c.name)), h('br'),
      h('span', { class: 'muted small' }, raw([c.code, c.type, c.difficulty ? `D${c.difficulty}/T${c.terrain ?? '?'}` : ''].filter(Boolean).join(' · '))), h('br'),
      h('span', { class: 'small' }, STATUS_TEXT[status]),
      h('div', { class: 'map-popup__links' },
        h('a', { href: `#/gc/${encodeURIComponent(c.code)}` }, 'Open'),
        h('a', { href: navHref(at, c.name, `#/map?gc=${encodeURIComponent(c.code)}`) }, 'Navigate'),
        c.waypoints?.length || route.final ? h('a', { href: `#/map?gc=${encodeURIComponent(c.code)}` }, 'Show route') : null));
    L.circleMarker([at.lat, at.lon], {
      radius: solved ? 8 : 6.5,
      color: solved ? INK : EDGE, // a dark ring marks your own solved final
      weight: solved ? 3 : 2,
      fillColor: fill,
      fillOpacity: status === 'found' ? 0.85 : 1,
    }).bindPopup(popup).addTo(importedLayer);
    if (route.final && route.listed && status !== 'found') {
      L.polyline([[route.listed.lat, route.listed.lon], [route.final.lat, route.final.lon]], { color: fill, weight: 2, dashArray: '6 6', interactive: false }).addTo(importedLayer);
    }
    bounds.push([at.lat, at.lon]);
  }
  return codes;
}

/** One cache's route: numbered stages joined by a line, other waypoints, the listed position and the final. */
async function drawRoute(L, code, fit) {
  const cache = await getImported(code);
  if (!cache) return false;
  const folder = (await listCaches()).find((f) => f.code === code);
  const route = routeOf(cache, { folderFinal: folder?.final || '' });
  const back = `#/map?gc=${encodeURIComponent(code)}`;
  const pts = [];
  const pin = (point, label, cls, title) => L.marker([point.lat, point.lon], {
    icon: L.divIcon({ className: `route-pin ${cls}`, html: `<span>${label}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
    title,
    keyboard: true,
  }).bindPopup(() => h('div', { class: 'map-popup' }, h('strong', {}, raw(title)), h('br'),
    h('span', { class: 'mono small' }, raw(formatDMM(point))),
    h('div', { class: 'map-popup__links' }, h('a', { href: navHref(point, title, back) }, 'Navigate')))).addTo(routeLayer);
  const line = [];
  if (route.listed && !cache.user?.corrected) line.push(route.listed);
  for (const w of route.stages) {
    pin(w, String(w.number), w.source === 'extra' ? 'route-pin--mine' : '', `${w.number}. ${w.name}`);
    line.push(w);
    pts.push(w);
  }
  for (const w of route.others) { pin(w, 'P', 'route-pin--other', w.name); pts.push(w); }
  if (route.final) {
    pin(route.final, '★', 'route-pin--final', `${t('Final')}: ${cache.name}`);
    line.push(route.final);
    pts.push(route.final);
    if (route.listed) {
      L.polyline([[route.listed.lat, route.listed.lon], [route.final.lat, route.final.lon]], { color: INK, weight: 2, dashArray: '4 8', interactive: false }).addTo(routeLayer);
    }
  }
  if (route.listed) pts.push(route.listed);
  if (line.length > 1) L.polyline(line.map((p) => [p.lat, p.lon]), { color: '#C4621D', weight: 3, interactive: false }).addTo(routeLayer);
  if (fit && pts.length) {
    map.fitBounds(pts.map((p) => [p.lat, p.lon]), { padding: [40, 40], maxZoom: 17, animate: false });
    return true;
  }
  return false;
}

async function drawCaches(L, importedCodes = new Set()) {
  const caches = await listCaches();
  layer.clearLayers();
  for (const c of caches) {
    // A folder for an imported cache is drawn together with the imported cache.
    if (c.code && importedCodes.has(c.code)) continue;
    const final = parseCoordinate(c.final);
    const listed = parseCoordinate(c.listed);
    const title = c.name || c.code || 'Cache';
    const link = `#/caches/${encodeURIComponent(c.id)}`;
    const popup = () => h('div', {}, h('strong', {}, raw(title)), h('br'), h('a', { href: link }, 'Open folder'));
    if (listed) {
      L.circleMarker([listed.lat, listed.lon], { radius: 6.5, color: INK, weight: 2, fillColor: '#FBF8F0', fillOpacity: 1, dashArray: final ? '3' : null })
        .bindPopup(popup).addTo(layer);
      bounds.push([listed.lat, listed.lon]);
    }
    if (final) {
      L.circleMarker([final.lat, final.lon], { radius: 8, color: INK, weight: 3, fillColor: COLORS.Traditional, fillOpacity: 1 })
        .bindPopup(popup).addTo(layer);
      bounds.push([final.lat, final.lon]);
      if (listed) L.polyline([[listed.lat, listed.lon], [final.lat, final.lon]], { color: '#2F5D3A', weight: 2, dashArray: '6 6' }).addTo(layer);
    }
  }
}

/** The small card at the bottom (UI-08): the coordinate, copy, project, navigate there and the field tools. */
function showReadout(point, title = '') {
  const box = document.getElementById('map-readout');
  const text = formatDMM(point);
  const at = `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
  document.getElementById('map-tip').hidden = true;
  box.hidden = false;
  document.getElementById('map-wrap').classList.add('has-readout');
  const close = h('button', {
    type: 'button', class: 'icon-button map-readout__close', 'aria-label': 'Close',
    onclick: () => { box.hidden = true; document.getElementById('map-wrap').classList.remove('has-readout'); document.getElementById('map-locate').focus(); },
  }, icon(ICONS.close, { size: 20 }));
  box.replaceChildren(
    h('div', { class: 'map-readout__head' },
      h('div', { class: 'map-readout__main' },
        title ? h('span', { class: 'label' }, raw(title)) : null,
        h('span', { class: 'map-readout__coord' }, raw(text))),
      close),
    h('div', { class: 'button-row map-readout__actions' },
      h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(text, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
      h('a', { class: 'button button--small', href: `#/tools/projection?from=${encodeURIComponent(text)}` }, 'Project'),
      h('a', { class: 'button button--small button--primary', href: navHref(point, '', `#/map?p=${at}`) }, icon(ICONS.arrow, { size: 16 }), 'Navigate there')),
    h('p', { class: 'map-readout__tools small' },
      h('span', { class: 'muted' }, 'More field tools:'), ' ',
      h('a', { class: 'textlink', href: `#/tools/distance?a=${encodeURIComponent(text)}` }, 'Distance'), ' · ',
      h('a', { class: 'textlink', href: `#/tools/midpoint?a=${encodeURIComponent(text)}` }, 'Midpoint'), ' · ',
      h('a', { class: 'textlink', href: `#/tools/convert?text=${encodeURIComponent(text)}` }, 'Convert')),
  );
}

function locate() {
  if (!('geolocation' in navigator)) { toast('This browser cannot share your position.'); return; }
  toast('Finding your position…');
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    if (!map || !window.L) return;
    if (meMarker) meMarker.remove();
    // You: a larger blue dot in a pale accuracy circle, so it is not taken for a Mystery.
    meMarker = window.L.featureGroup([
      window.L.circle([lat, lon], { radius: Math.min(accuracy, 500), color: '#1A73E8', weight: 1, opacity: 0.5, fillColor: '#1A73E8', fillOpacity: 0.12, interactive: false }),
      window.L.circleMarker([lat, lon], { radius: 9, color: EDGE, weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }),
    ]).bindPopup(t('You are here (±{m} m)', { m: Math.round(accuracy) })).addTo(layer);
    map.setView([lat, lon], Math.max(map.getZoom(), 16));
    showReadout({ lat, lon }, t('You are here (±{m} m)', { m: Math.round(accuracy) }));
  }, (err) => {
    toast(err.code === 1 ? 'Position not allowed. You can allow it in the browser settings.' : 'Could not find your position.');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
}
