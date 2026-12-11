// Log sheet generator (F-017): a printable log sheet for a cache owner.
// No DOM: buildLogSheet() describes the page as a list of SVG elements in
// millimetres, which the UI draws and logSheetSvg() turns into an SVG file.

import { qrPath } from './qr.js';

export const PAGES = {
  a4: { width: 210, height: 297, name: 'A4' },
  letter: { width: 215.9, height: 279.4, name: 'Letter' },
  a5: { width: 148, height: 210, name: 'A5' },
};
export const LAYOUTS = ['lines', 'table', 'boxes', 'strips'];

// Text printed on the sheet, in the sheet's own language (not the app's).
const LABELS = {
  en: { logbook: 'Geocache logbook', date: 'Date', name: 'Name', note: 'Comment', cut: 'Cut along the dashed lines', scan: 'Cache page' },
  sv: { logbook: 'Loggbok för geocache', date: 'Datum', name: 'Namn', note: 'Kommentar', cut: 'Klipp längs de streckade linjerna', scan: 'Cachesidan' },
};
export const SHEET_LANGS = Object.keys(LABELS);

const INK = '#000000';
const RULE = '#7a7a7a';
const FAINT = '#9a9a9a';
const FONT = { head: 'Bitter, Georgia, serif', body: 'Inter, Arial, Helvetica, sans-serif', mono: '"IBM Plex Mono", Menlo, Consolas, monospace' };
const MARGIN = 12;
// Default height of one entry for "fill the page", and the smallest allowed.
const ROW_HEIGHT = { lines: 8, table: 8, boxes: 30, strips: 22 };
const MIN_HEIGHT = { lines: 6, table: 6, boxes: 14, strips: 14 };
// Longest texts used (the name can come from a link); more would never fit on the sheet.
export const MAX_NAME = 200;
export const MAX_OWNER = 1000;
const cut = (value, max) => [...String(value || '')].slice(0, max).join('').trim();

/** Rough text width in mm (average glyph widths; good enough to fit and wrap). */
export function textWidth(text, size, family = 'body') {
  const per = family === 'mono' ? 0.6 : family === 'head' ? 0.56 : 0.52;
  let w = 0;
  for (const ch of String(text)) w += /[iljtf.,:;'|!]/.test(ch) ? 0.55 : /[MWmw@]/.test(ch) ? 1.45 : /[A-ZÅÄÖ0-9]/.test(ch) ? 1.2 : 1;
  return w * size * per;
}

/** Cut a text to fit a width, with "…" when shortened. */
export function fitText(text, size, maxWidth, family = 'body') {
  if (textWidth(text, size, family) <= maxWidth) return String(text);
  const chars = [...String(text)];
  // Binary search for the most characters that fit together with the "…".
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (textWidth(`${chars.slice(0, mid).join('')}…`, size, family) <= maxWidth) lo = mid; else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
}

/** Break a text into lines that fit a width; at most maxLines (the last one cut with "…"). */
export function wrapText(text, size, maxWidth, maxLines = 4, family = 'body') {
  const lines = [];
  for (const para of String(text).split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, family) <= maxWidth || !line) line = next;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fitText(`${kept[maxLines - 1]} ${lines[maxLines]}`, size, maxWidth - 0.01, family);
    if (!kept[maxLines - 1].endsWith('…')) kept[maxLines - 1] += '…';
    return kept.map((l) => fitText(l, size, maxWidth, family));
  }
  return lines.map((l) => fitText(l, size, maxWidth, family));
}

const text = (x, y, str, size, { family = 'body', weight = 400, anchor = 'start', fill = INK, spacing = 0 } = {}) => ({
  tag: 'text',
  attrs: { x: r2(x), y: r2(y), 'font-family': FONT[family], 'font-size': r2(size), 'font-weight': weight, 'text-anchor': anchor, fill, ...(spacing ? { 'letter-spacing': spacing } : {}) },
  text: str,
});
const line = (x1, y1, x2, y2, { stroke = RULE, width = 0.3, dash = null } = {}) => ({
  tag: 'line',
  attrs: { x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2), stroke, 'stroke-width': width, ...(dash ? { 'stroke-dasharray': dash } : {}) },
});
const rect = (x, y, w, h, { stroke = RULE, width = 0.3, fill = 'none', dash = null } = {}) => ({
  tag: 'rect',
  attrs: { x: r2(x), y: r2(y), width: r2(w), height: r2(h), fill, stroke, 'stroke-width': width, ...(dash ? { 'stroke-dasharray': dash } : {}) },
});
function r2(n) { return Math.round(n * 100) / 100; }

/**
 * Describe a log sheet. options:
 *   name, code, owner (free text), layout ('lines' | 'table' | 'boxes' | 'strips'),
 *   columns (1–4), rows (entries per column, 0 = fill the page), page ('a4' | 'letter' | 'a5'),
 *   lang ('en' | 'sv'), qr (QR modules from encodeQR, or null).
 * Returns { width, height, rows, columns, items: [{ tag, attrs, text? }] } in millimetres.
 */
export function buildLogSheet(options = {}) {
  const page = PAGES[options.page] || PAGES.a4;
  const layout = LAYOUTS.includes(options.layout) ? options.layout : 'lines';
  const L = LABELS[options.lang] || LABELS.en;
  const W = page.width;
  const H = page.height;
  const columns = Math.min(4, Math.max(1, Math.round(Number(options.columns) || 1)));
  const name = cut(options.name, MAX_NAME);
  const code = cut(options.code, 40).toUpperCase();
  const owner = cut(options.owner, MAX_OWNER);
  const items = [rect(0, 0, W, H, { fill: '#ffffff', stroke: 'none', width: 0 })];

  // ----- Header: label, cache name, GC code, QR code and the owner's text -----
  const qr = Array.isArray(options.qr) && options.qr.length ? options.qr : null;
  const qrSize = qr ? (W < 160 ? 20 : 24) : 0;
  const right = W - MARGIN - (qr ? qrSize + 4 : 0);
  let y = MARGIN + 4;
  items.push(text(MARGIN, y, L.logbook.toUpperCase(), 3.2, { weight: 600, fill: FAINT, spacing: 0.4 }));
  y += 9;
  const nameWidth = right - MARGIN;
  let nameSize = W < 160 ? 7 : 9;
  while (nameSize > 5 && textWidth(name, nameSize, 'head') > nameWidth) nameSize -= 0.5;
  if (name) items.push(text(MARGIN, y, fitText(name, nameSize, nameWidth, 'head'), nameSize, { family: 'head', weight: 700 }));
  if (code) {
    y += name ? 7 : 0;
    items.push(text(MARGIN, y, code, 5, { family: 'mono', weight: 600 }));
  }
  if (qr) {
    const n = qr.length + 2; // a quiet zone of one module is enough on white paper
    const k = qrSize / n;
    items.push({ tag: 'path', attrs: { d: qrPath(qr, 1), fill: INK, transform: `translate(${r2(W - MARGIN - qrSize)} ${MARGIN}) scale(${r2(k * 1000) / 1000})` } });
    items.push(text(W - MARGIN - qrSize / 2, MARGIN + qrSize + 3, L.scan, 2.6, { anchor: 'middle', fill: FAINT }));
  }
  y = Math.max(y + 4, qr ? MARGIN + qrSize + 6 : 0);
  if (owner) {
    const lines = wrapText(owner, 3.6, W - 2 * MARGIN, 4);
    for (const l of lines) { y += 4.8; items.push(text(MARGIN, y, l, 3.6)); }
    y += 3;
  }
  items.push(line(MARGIN, y, W - MARGIN, y, { stroke: INK, width: 0.5 }));
  y += layout === 'strips' ? 4 : 3;

  // ----- Body -----
  const bottom = H - MARGIN - (layout === 'strips' ? 4 : 0);
  const gap = layout === 'strips' ? 0 : 6;
  const colWidth = (W - 2 * MARGIN - gap * (columns - 1)) / columns;
  const top = y + (layout === 'lines' ? 5 : 0);
  const available = bottom - top;
  const wanted = Math.round(Number(options.rows) || 0);
  const maxRows = Math.max(1, Math.floor(available / MIN_HEIGHT[layout]));
  const rows = wanted > 0 ? Math.min(wanted, maxRows) : Math.max(1, Math.floor(available / ROW_HEIGHT[layout]));
  const rowH = wanted > 0 ? available / rows : ROW_HEIGHT[layout];

  for (let c = 0; c < columns; c++) {
    const x = MARGIN + c * (colWidth + gap);
    if (layout === 'lines') {
      items.push(text(x, top - 2, `${L.date} · ${L.name}`, 2.6, { fill: FAINT }));
      for (let r = 1; r <= rows; r++) items.push(line(x, top + r * rowH, x + colWidth, top + r * rowH));
    } else if (layout === 'table') {
      const withNote = colWidth >= 80;
      const dateW = Math.min(24, colWidth * 0.3);
      const nameW = withNote ? (colWidth - dateW) * 0.5 : colWidth - dateW;
      items.push(rect(x, top, colWidth, rows * rowH, { stroke: INK, width: 0.4 }));
      items.push(text(x + 1.5, top + rowH / 2 + 1.1, L.date, 3, { weight: 600 }));
      items.push(text(x + dateW + 1.5, top + rowH / 2 + 1.1, L.name, 3, { weight: 600 }));
      if (withNote) items.push(text(x + dateW + nameW + 1.5, top + rowH / 2 + 1.1, L.note, 3, { weight: 600 }));
      for (let r = 1; r < rows; r++) items.push(line(x, top + r * rowH, x + colWidth, top + r * rowH, r === 1 ? { stroke: INK, width: 0.4 } : {}));
      items.push(line(x + dateW, top, x + dateW, top + rows * rowH));
      if (withNote) items.push(line(x + dateW + nameW, top, x + dateW + nameW, top + rows * rowH));
    } else if (layout === 'boxes') {
      for (let r = 0; r < rows; r++) {
        const by = top + r * rowH;
        items.push(rect(x, by + 1, colWidth, rowH - 2, { width: 0.35 }));
        items.push(text(x + 1.5, by + 4.2, L.date, 2.4, { fill: FAINT }));
      }
    } else {
      // Strips: cut out one at a time and roll up for a small container.
      for (let r = 0; r < rows; r++) {
        const sy = top + r * rowH;
        const label = [code, name].filter(Boolean).join(' · ');
        if (label) items.push(text(x + 2, sy + 3.6, fitText(label, 2.8, colWidth - 4, 'mono'), 2.8, { family: 'mono', weight: 600 }));
        const linesInStrip = Math.max(1, Math.floor((rowH - 5) / 6));
        for (let k = 1; k <= linesInStrip; k++) {
          const ly = sy + 4 + k * ((rowH - 6.5) / linesInStrip); // clear of the cut line below
          items.push(line(x + 2, ly, x + colWidth - 2, ly));
        }
      }
      for (let r = 0; r <= rows; r++) items.push(line(x, top + r * rowH, x + colWidth, top + r * rowH, { stroke: INK, width: 0.25, dash: '2 1.5' }));
    }
  }
  if (layout === 'strips') {
    for (let c = 0; c <= columns; c++) {
      const x = MARGIN + c * colWidth;
      items.push(line(x, top, x, top + rows * rowH, { stroke: INK, width: 0.25, dash: '2 1.5' }));
    }
    items.push(text(W / 2, H - MARGIN + 1, L.cut, 2.6, { anchor: 'middle', fill: FAINT }));
  }
  return { width: W, height: H, rows, columns, layout, items };
}

const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The sheet as an SVG document (string), sized in millimetres for printing. */
export function logSheetSvg(sheet, title = '') {
  const body = sheet.items.map(({ tag, attrs, text: str }) => {
    const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
    return str === undefined ? `<${tag}${a}/>` : `<${tag}${a}>${escapeXml(str)}</${tag}>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.width}mm" height="${sheet.height}mm" viewBox="0 0 ${sheet.width} ${sheet.height}">`
    + `${title ? `\n<title>${escapeXml(title)}</title>` : ''}\n${body}\n</svg>\n`;
}
