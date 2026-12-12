// Events overview (F-024): events in the imported files, upcoming first, with
// past events on request. Only events that are in an imported Pocket Query or
// list can be shown.

import { listImported } from '../lib/store.js';
import { isEventType } from '../lib/gpx.js';
import { inverse, formatDistance } from '../lib/coords.js';
import { h, raw, vilseLink, emptyState } from './dom.js';
import { vilseUrl, eventArrival } from '../lib/vilse.js';
import { t, tn, locale } from '../i18n.js';

let toast = () => {};
let showPast = false;
let position = null;

export function initEvents(opts) {
  toast = opts.toast;
  const past = document.getElementById('ev-past');
  past.addEventListener('change', () => { showPast = past.checked; renderEvents(); });
  document.getElementById('ev-near').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('Your position is not available here.'); return; }
    toast('Finding your position…');
    navigator.geolocation.getCurrentPosition((pos) => {
      position = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      renderEvents();
    }, () => toast('Could not find your position.'), { timeout: 15000, maximumAge: 120000 });
  });
}

/** The day an event starts, as a Date (the file has local time without a zone). */
export function eventStart(placed) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(placed || '');
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0));
}

/** Split events into upcoming (from today, soonest first) and past (latest first). */
export function splitEvents(caches, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const events = caches.filter((c) => isEventType(c.type)).map((c) => ({ c, start: eventStart(c.placed) })).filter((e) => e.start);
  return {
    upcoming: events.filter((e) => e.start >= today).sort((a, b) => a.start - b.start),
    past: events.filter((e) => e.start < today).sort((a, b) => b.start - a.start),
  };
}

export async function renderEvents() {
  const caches = await listImported();
  const { upcoming, past } = splitEvents(caches);
  const list = document.getElementById('ev-list');
  document.getElementById('ev-summary').textContent = `${tn('{n} upcoming event', '{n} upcoming events', upcoming.length)} · ${tn('{n} past', '{n} past', past.length)}`;
  const shown = showPast ? past : upcoming;
  if (!shown.length) {
    // UI-15: the way on sits inside the box – past events when there are some, else importing.
    const box = document.getElementById('ev-past');
    list.replaceChildren(emptyState({
      title: showPast ? 'No past events in your imported files.' : 'No upcoming events in your imported files.',
      text: 'Events show up here when they are in a Pocket Query or list you import. Make a Pocket Query that includes event caches to see the events near you.',
      actions: !showPast && past.length
        ? h('button', { type: 'button', class: 'button', onclick: () => { box.checked = true; box.dispatchEvent(new Event('change')); box.focus(); } }, 'Show past events')
        : h('a', { class: 'button', href: '#/imported' }, 'Import a Pocket Query'),
    }));
    return;
  }
  list.replaceChildren(...shown.map(({ c, start }) => {
    const hasTime = start.getHours() || start.getMinutes();
    const when = start.toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
    const place = [c.state, c.country].filter(Boolean).join(', ');
    const dist = position && c.lat != null ? formatDistance(inverse(position, { lat: c.lat, lon: c.lon }).distance) : '';
    const card = h('a', { class: `cache-card event-card${showPast ? ' event-card--past' : ''}`, href: `#/gc/${encodeURIComponent(c.code)}` },
      h('div', { class: 'cache-card__top' },
        h('span', { class: 'event-card__when' }, raw(when)),
        h('span', { class: 'cache-card__code' }, raw(`${c.code} · ${t(c.type === 'Event' ? 'Event' : c.type)}`))),
      h('div', { class: 'cache-card__name' }, raw(c.name)),
      h('div', { class: 'cache-card__meta' },
        place ? h('span', {}, raw(place)) : null,
        dist ? h('span', {}, raw(dist)) : null,
        c.archived ? h('span', { class: 'warning' }, 'Archived') : !c.available ? h('span', { class: 'warning' }, 'Disabled') : null));
    // F-029: a link can not sit inside the card's link, so it goes just below it.
    const vilse = !showPast && c.lat != null ? vilseLink(() => vilseUrl({ lat: c.lat, lon: c.lon }, c.name, eventArrival(c.placed))) : null;
    return vilse ? h('div', { class: 'event-item' }, card, h('div', { class: 'event-item__actions' }, vilse)) : card;
  }));
}
