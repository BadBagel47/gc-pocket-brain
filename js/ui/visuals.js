// Pictures and pads for the colour tools (F-030): a colour swatch, a resistor with its bands,
// and the tap pads that write into a tool's text field.

import { h, raw } from './dom.js';
import { t } from '../i18n.js';
import { RESISTOR_COLOURS } from '../lib/resistor.js';
import { contrastText, parseColour, rgbToHex } from '../lib/colours.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

/** Translated colour word for a resistor band id. */
export const bandName = (id) => t(id);

function swatch({ hex, hex2, label, label2 }) {
  const one = (colour, text) => h('div', { class: 'swatch__box', style: `background:${colour};color:${contrastText([1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)))}` }, raw(text || colour));
  const box = h('div', { class: 'swatch', role: 'img', 'aria-label': hex2 ? t('Colour {a} next to {b}', { a: hex, b: hex2 }) : t('Colour {a}', { a: hex }) },
    one(hex, label), hex2 ? one(hex2, label2) : null);
  return box;
}

function resistor({ bands }) {
  const svg = svgEl('svg', { viewBox: '0 0 220 70', class: 'resistor', role: 'img', width: 220, height: 70, 'aria-label': t('Resistor with the bands {list}', { list: bands.map(bandName).join(', ') }) });
  svg.append(svgEl('path', { d: 'M0 35H40M180 35H220', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none' }));
  svg.append(svgEl('path', { d: 'M36 20Q36 10 52 10H168Q184 10 184 20V50Q184 60 168 60H52Q36 60 36 50Z', fill: '#D8C6A0', stroke: 'currentColor', 'stroke-width': 1.5 }));
  const n = bands.length;
  // The tolerance band sits a little apart, as on a real resistor (6 bands: the
  // temperature band follows it). All bands stay inside the body (x 54–166).
  const gapAt = n === 6 ? 4 : n >= 4 ? n - 1 : -1;
  const gap = gapAt > 0 ? 12 : 0;
  const step = n > 1 ? (112 - gap) / (n - 1) : 0;
  const xs = bands.map((_, i) => (n === 1 ? 110 : 54 + i * step + (gapAt > 0 && i >= gapAt ? gap : 0)));
  bands.forEach((id, i) => {
    const c = RESISTOR_COLOURS.find((x) => x.id === id);
    svg.append(svgEl('rect', { x: xs[i] - 6, y: 10, width: 12, height: 50, fill: c.hex, stroke: '#00000044', 'stroke-width': 0.8 }));
  });
  return h('div', { class: 'resistor-wrap' }, svg);
}

export function renderVisual(v) {
  if (v.type === 'swatch') return swatch(v);
  if (v.type === 'resistor') return resistor(v);
  return null;
}

// ---------- Pads ----------

/** Buttons for the twelve resistor colours; each adds its name to the text. */
function resistorPad(control, onChange) {
  const buttons = RESISTOR_COLOURS.map((c) => {
    const b = h('button', { type: 'button', class: 'colourkey', onclick: () => {
      control.value = control.value.trim() ? `${control.value.trim()} ${c.id}` : c.id;
      onChange();
    } },
    h('span', { class: 'colourkey__dot', style: `background:${c.hex}` }), h('span', {}, c.id));
    b.setAttribute('aria-label', t('Add {colour}', { colour: t(c.id) }));
    return b;
  });
  const edit = h('div', { class: 'symedit' },
    h('button', { type: 'button', class: 'button button--small', onclick: () => { control.value = control.value.trim().split(/\s+/).slice(0, -1).join(' '); onChange(); } }, 'Delete the last colour'),
    h('button', { type: 'button', class: 'button button--small', onclick: () => { control.value = ''; onChange(); } }, 'Clear'));
  return h('div', { class: 'symkeypad' }, h('p', { class: 'label symkeypad__title' }, 'Tap the colours of the bands, from the first band'), edit,
    h('div', { class: 'colourkeys', role: 'group', 'aria-label': 'Band colours' }, buttons));
}

/** The system colour picker: the chosen colour is written as hex. */
function colourPad(control, onChange) {
  const input = h('input', { type: 'color', class: 'colourpick', 'aria-label': 'Pick a colour', value: '#ff8800' });
  input.addEventListener('input', () => { control.value = input.value; onChange(); });
  // The picker starts at, and follows, the colour typed in the field (e.g. "tomato").
  const sync = () => { const c = parseColour(control.value); if (c && !c.error && c.rgb) input.value = rgbToHex(c.rgb).toLowerCase(); };
  control.addEventListener('input', sync);
  sync();
  return h('div', { class: 'symkeypad' }, h('p', { class: 'label symkeypad__title' }, 'Or pick a colour'), input);
}

export function renderPad(kind, control, onChange) {
  if (kind === 'resistor') return resistorPad(control, onChange);
  if (kind === 'colour') return colourPad(control, onChange);
  return null;
}
