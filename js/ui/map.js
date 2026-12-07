// Map tab: OpenStreetMap via Leaflet, loaded only when the tab is first opened.
// Shows cache finals and listed coordinates, a requested point, your position
// on request, and the coordinate of any spot you tap.

import { listCaches } from '../lib/store.js';
import { parseCoordinate, formatDMM } from '../lib/coords.js';
import { h, icon, ICONS, copyText } from './dom.js';

const UPPSALA = [59.8586, 17.6389];
let map = null;
let layer = null;
let loading = null;
let toast = () => {};
let meMarker = null;

export function initMap(opts) {
  toast = opts.toast;
  document.getElementById('map-locate').addEventListener('click', locate);
  window.addEventListener('online', () => { document.getElementById('map-offline').hidden = true; });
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

/** Show the map; params may hold p=lat,lon to centre on a point. */
export async function showMap(params) {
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
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView(UPPSALA, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on('click', (e) => showReadout({ lat: e.latlng.lat, lon: e.latlng.lng }));
  }
  // The tab was hidden while the map was created: let it measure itself again.
  setTimeout(() => map.invalidateSize(), 50);
  await drawCaches(L);

  const p = params.get('p');
  if (p) {
    const point = parseCoordinate(p);
    if (point) {
      L.circleMarker([point.lat, point.lon], { radius: 9, color: '#1E2A22', weight: 2, fillColor: '#C4621D', fillOpacity: 1 })
        .bindPopup(formatDMM(point)).addTo(layer).openPopup();
      map.setView([point.lat, point.lon], Math.max(map.getZoom(), 16), { animate: false });
      showReadout(point);
    }
  }
}

async function drawCaches(L) {
  layer.clearLayers();
  const caches = await listCaches();
  const bounds = [];
  for (const c of caches) {
    const final = parseCoordinate(c.final);
    const listed = parseCoordinate(c.listed);
    const title = c.name || c.code || 'Cache';
    const link = `#/caches/${encodeURIComponent(c.id)}`;
    const popup = () => {
      const el = h('div', {}, h('strong', {}, title), h('br'), h('a', { href: link }, 'Open folder'));
      return el;
    };
    if (listed) {
      L.circleMarker([listed.lat, listed.lon], { radius: 6, color: '#545C4E', weight: 2, fillColor: '#FBF8F0', fillOpacity: 1, dashArray: final ? '3' : null })
        .bindPopup(popup).addTo(layer);
      bounds.push([listed.lat, listed.lon]);
    }
    if (final) {
      L.circleMarker([final.lat, final.lon], { radius: 8, color: '#1E2A22', weight: 2, fillColor: '#2F5D3A', fillOpacity: 1 })
        .bindPopup(popup).addTo(layer);
      bounds.push([final.lat, final.lon]);
      if (listed) L.polyline([[listed.lat, listed.lon], [final.lat, final.lon]], { color: '#2F5D3A', weight: 2, dashArray: '6 6' }).addTo(layer);
    }
  }
  if (bounds.length && !map._pbFitted) {
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15, animate: false });
    map._pbFitted = true;
  }
  if (meMarker) meMarker.addTo(layer);
}

function showReadout(point) {
  const box = document.getElementById('map-readout');
  const text = formatDMM(point);
  box.hidden = false;
  box.replaceChildren(
    h('span', { class: 'map-readout__coord' }, text),
    h('span', { class: 'button-row', style: 'margin:0' },
      h('button', { type: 'button', class: 'button button--small', onclick: () => copyText(text, toast) }, icon(ICONS.copy, { size: 16 }), 'Copy'),
      h('a', { class: 'button button--small', href: `#/tools/projection?from=${encodeURIComponent(text)}` }, 'Project from here')),
  );
}

function locate() {
  if (!('geolocation' in navigator)) { toast('This browser cannot share your position.'); return; }
  toast('Finding your position…');
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    if (!map || !window.L) return;
    if (meMarker) meMarker.remove();
    meMarker = window.L.circleMarker([lat, lon], { radius: 8, color: '#FFFFFF', weight: 3, fillColor: '#2563EB', fillOpacity: 1 })
      .bindPopup(`You are here (±${Math.round(accuracy)} m)`).addTo(layer);
    map.setView([lat, lon], Math.max(map.getZoom(), 16));
    showReadout({ lat, lon });
  }, (err) => {
    toast(err.code === 1 ? 'Position not allowed. You can allow it in the browser settings.' : 'Could not find your position.');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
}
