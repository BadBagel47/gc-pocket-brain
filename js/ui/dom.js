// Small DOM helpers. All text goes in as text nodes, never as HTML.
// Text given to h() as a plain string is the app's own English text and is
// translated (F-026); wrap user data and results in raw() so it is shown as it is.

import { getSettings } from '../settings.js';
import { t } from '../i18n.js';

const RAW = Symbol('raw');
const TRANSLATED_ATTRS = new Set(['placeholder', 'aria-label', 'title', 'alt']);

/** Text that must never be translated (user data, decoded results, file content). */
export function raw(text) {
  return { [RAW]: String(text ?? '') };
}

/**
 * h('button', { class: 'button', onclick: fn, 'aria-label': 'x' }, 'Text', child)
 * Attributes starting with "on" become event listeners; boolean true sets an empty attribute;
 * false / null / undefined are skipped.
 */
/** "Travel there with Vilse" (F-029) when it is turned on in Settings, else null. */
export function vilseLink(makeUrl, small = true) {
  if (!getSettings().vilse) return null;
  let url = '';
  try { url = makeUrl(); } catch { url = ''; } // a link must never break the page it sits on
  if (!url) return null;
  return h('a', { class: `button${small ? ' button--small' : ''}`, href: url, target: '_blank', rel: 'noopener' },
    icon(['M6 17V7a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v10M6 13h12M8 20l1-3M16 20l-1-3', 'M9 9h6'], { size: 16 }), 'Travel there with Vilse');
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value') el.value = value;
    else if (key === 'checked') el.checked = Boolean(value);
    else if (TRANSLATED_ATTRS.has(key) && typeof value === 'string') el.setAttribute(key, t(value));
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    if (child instanceof Node) el.append(child);
    else if (typeof child === 'object' && RAW in child) el.append(document.createTextNode(child[RAW]));
    else el.append(document.createTextNode(typeof child === 'string' ? t(child) : String(child)));
  }
}

/** Inline SVG icon from a path list (stroke icons, 24×24). */
export function icon(paths, { size = 20, filled = false, strokeWidth = 1.8 } = {}) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', filled ? 'none' : 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of [].concat(paths)) {
    const el = document.createElementNS(ns, d.startsWith('circle:') ? 'circle' : 'path');
    if (d.startsWith('circle:')) {
      const [cx, cy, r] = d.slice(7).split(',');
      el.setAttribute('cx', cx); el.setAttribute('cy', cy); el.setAttribute('r', r);
    } else {
      el.setAttribute('d', d);
    }
    svg.append(el);
  }
  return svg;
}

export const ICONS = {
  copy: ['M8 8h12v12H8z', 'M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3'],
  back: ['M15 5l-7 7 7 7'],
  pin: ['M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z', 'circle:12,10,2.5'],
  plus: ['M12 5v14M5 12h14'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  check: ['M5 12l5 5 9-10'],
  info: ['circle:12,12,9', 'M12 8v5M12 16v.5'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'circle:12,12,3'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'circle:12,13,3.5'],
  locate: ['circle:12,12,7', 'M12 2v3M12 19v3M2 12h3M19 12h3', 'circle:12,12,2'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  arrow: ['M12 3l7 18-7-4-7 4z'],
  up: ['M6 15l6-6 6 6'],
  down: ['M6 9l6 6 6-6'],
  close: ['M6 6l12 12M18 6L6 18'],
  pencil: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  layers: ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
};

/** The empty-state drawing (UI-15): contour rings and a pin, in the app's style. */
export function emptyArt() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 70 56');
  svg.setAttribute('width', '70');
  svg.setAttribute('height', '56');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'empty-art');
  for (const r of [24, 16, 8]) {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '35'); c.setAttribute('cy', '30'); c.setAttribute('r', String(r));
    svg.append(c);
  }
  const pin = document.createElementNS(ns, 'path');
  pin.setAttribute('class', 'empty-art__pin');
  pin.setAttribute('d', 'M35 30c0 0-8-7-8-13a8 8 0 0 1 16 0c0 6-8 13-8 13z');
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('class', 'empty-art__dot');
  dot.setAttribute('cx', '35'); dot.setAttribute('cy', '17'); dot.setAttribute('r', '2.5');
  svg.append(pin, dot);
  return svg;
}

/**
 * An empty state (UI-15): a small drawing, what the page is for, and the way on inside the box.
 * actions are buttons or links (or null).
 */
export function emptyState({ title, text = '', actions = [], art = true }) {
  return h('div', { class: 'empty-state card' },
    art ? emptyArt() : null,
    h('p', { class: 'empty-state__title' }, title),
    text ? h('p', { class: 'muted small empty-state__text' }, text) : null,
    [].concat(actions).filter(Boolean).length ? h('div', { class: 'empty-state__actions' }, actions) : null);
}

const STATUS_TEXT = { 'in-progress': 'In progress', solved: 'Solved', dnf: 'Did not find' };

/**
 * What a cache card shows about its status (UI-17): nothing for "not started", a badge for
 * in progress, solved and did not find, and a stamp for found.
 */
export function statusMark(status) {
  if (status === 'found') return h('span', { class: 'stamp' }, 'Found');
  if (!STATUS_TEXT[status]) return null;
  return h('span', { class: `status status--${status}` }, STATUS_TEXT[status]);
}

/** A short buzz on phones that can (UI-25), never for people who asked for less motion. */
export function buzz(ms = 30) {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate?.(ms);
  } catch { /* not supported */ }
}

/** Copy text and report through the given toast function. */
// The button last pressed, so a copy can confirm itself on it (F-039 M10).
let lastPressed = null;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', (e) => { lastPressed = e.target?.closest?.('button, a'); }, true);

/** A short pulse on the button that did something, next to the toast. */
export function pulse(el = lastPressed) {
  if (!el?.isConnected) return;
  el.classList.remove('did-it');
  void el.offsetWidth; // restart the animation
  el.classList.add('did-it');
  setTimeout(() => el.classList.remove('did-it'), 700);
}

export async function copyText(text, toast) {
  try {
    await navigator.clipboard.writeText(text);
    pulse();
    toast('Copied');
  } catch {
    toast('Copying is blocked here – select the text and copy it by hand.');
  }
}

/** A labelled form field. */
export function field(labelText, control, hint) {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return h('div', { class: 'field' },
    h('label', { class: 'label', for: id }, labelText),
    control,
    hint ? h('p', { class: 'muted small field__hint' }, hint) : null);
}

/**
 * Open a modal sheet (a <dialog>) with a title, content and a close button.
 * Returns { dialog, body, close }. Focus returns to the opener when it closes.
 */
export function openSheet({ title, content = [], onClose = null, label = '', backdropCloses = true }) {
  const opener = document.activeElement;
  const titleId = `sheet-${Math.random().toString(36).slice(2, 9)}`;
  const body = h('div', { class: 'sheet__body' }, content);
  const closeBtn = h('button', { type: 'button', class: 'icon-button sheet__close', 'aria-label': 'Close' }, icon(['M6 6l12 12M18 6L6 18']));
  const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': titleId, ...(label ? { 'aria-label': label } : {}) },
    h('div', { class: 'sheet__head' }, h('h2', { id: titleId, tabindex: '-1' }, title), closeBtn),
    body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    // A short fade out (F-039 M4), except for people who asked for less motion.
    if (dialog.open && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.classList.add('is-closing');
      setTimeout(() => { if (dialog.open) dialog.close(); dialog.remove(); }, 160);
    } else {
      if (dialog.open) dialog.close();
      dialog.remove();
    }
    onClose?.();
    if (opener && opener.isConnected) opener.focus?.();
  };
  closeBtn.addEventListener('click', close);
  dialog.addEventListener('close', close);
  // A tap on the dimmed backdrop closes the sheet.
  dialog.addEventListener('click', (e) => { if (backdropCloses && e.target === dialog) close(); });
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  dialog.querySelector('h2')?.focus({ preventScroll: true });
  return { dialog, body, close };
}
