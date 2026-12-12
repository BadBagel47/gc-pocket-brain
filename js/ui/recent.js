// Recent caches (UI-24): the last few cache pages and folders you opened, listed in the
// side menu on a computer. Kept in localStorage on this device only, never in backups.

import { h, raw } from './dom.js';
import { t } from '../i18n.js';

const KEY = 'pb.recentCaches';
const MAX = 5;
const STATUS = { 'in-progress': 'In progress', solved: 'Solved', found: 'Found', dnf: 'Did not find' };

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && (e.kind === 'gc' || e.kind === 'folder') && typeof e.id === 'string'
      && ['name', 'code', 'status'].every((k) => e[k] === undefined || typeof e[k] === 'string')).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage blocked */ }
}

const href = (e) => (e.kind === 'gc' ? `#/gc/${encodeURIComponent(e.id)}` : `#/caches/${encodeURIComponent(e.id)}`);

/** Put a cache first in the list: { kind: 'gc' | 'folder', id, name, code, status }. */
export function rememberCache(entry) {
  const clean = {
    kind: entry.kind,
    id: String(entry.id).slice(0, 80),
    name: String(entry.name || '').slice(0, 80),
    code: String(entry.code || '').slice(0, 20),
    status: STATUS[entry.status] ? entry.status : '',
  };
  // One line per cache: a folder and the imported listing of the same GC code count as one.
  const same = (e) => (e.kind === clean.kind && e.id === clean.id) || (clean.code && e.code === clean.code);
  write([clean, ...read().filter((e) => !same(e))]);
  renderRecent();
}

/** Forget caches that are gone (a deleted folder, removed imports). */
export function forgetCaches(test) {
  write(read().filter((e) => !test(e)));
  renderRecent();
}

/** Draw the list in the side menu (shown on wide screens only, see css). */
export function renderRecent() {
  const box = document.getElementById('nav-recent');
  if (!box) return;
  const list = read();
  box.hidden = !list.length;
  const here = location.hash.split('?')[0];
  box.replaceChildren(
    h('p', { class: 'label nav-recent__title', id: 'nav-recent-title' }, 'Recent caches'),
    h('ul', { class: 'nav-recent__list', 'aria-labelledby': 'nav-recent-title' }, list.map((e) => h('li', {},
      h('a', { class: 'nav-recent__link', href: href(e), ...(href(e) === here ? { 'aria-current': 'page' } : {}) },
        h('span', { class: 'nav-recent__name' }, e.name ? raw(e.name) : (e.code ? raw(e.code) : 'Unnamed cache')),
        h('span', { class: 'nav-recent__sub' }, raw([e.code, e.status ? t(STATUS[e.status]) : ''].filter(Boolean).join(' · ')))))))
  );
}
