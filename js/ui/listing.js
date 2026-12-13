// Shows a cache description from geocaching.com safely: the owner's HTML is
// read in an inert document and rebuilt from a short list of harmless
// elements. Scripts, styles, forms and frames are dropped, links open in a new
// tab, and pictures are not loaded (they would contact other sites and do not
// work offline) – each becomes a link the user can open.
// Text the owner hid (white on white, display:none, tiny font) and HTML
// comments are kept and marked, since mystery puzzles often hide clues there.

import { t } from '../i18n.js';

const DROP = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'option',
  'noscript', 'template', 'svg', 'math', 'link', 'meta', 'head', 'title', 'audio', 'video', 'source', 'track', 'canvas', 'map', 'area', 'base', 'applet', 'dialog', 'portal']);

const KEEP = {
  p: 'p', br: 'br', b: 'b', strong: 'strong', i: 'i', em: 'em', u: 'u', s: 's', strike: 's', del: 'del', ins: 'ins',
  sub: 'sub', sup: 'sup', small: 'small', big: 'span', ul: 'ul', ol: 'ol', li: 'li', dl: 'dl', dt: 'dt', dd: 'dd',
  h1: 'h3', h2: 'h3', h3: 'h3', h4: 'h4', h5: 'h4', h6: 'h4',
  table: 'table', thead: 'thead', tbody: 'tbody', tfoot: 'tfoot', tr: 'tr', td: 'td', th: 'th', caption: 'caption',
  blockquote: 'blockquote', pre: 'pre', code: 'code', tt: 'code', kbd: 'code', samp: 'code', hr: 'hr',
  center: 'div', div: 'div', span: 'span', font: 'span', abbr: 'abbr', cite: 'cite', q: 'q',
  figure: 'figure', figcaption: 'figcaption', section: 'div', article: 'div', header: 'div', footer: 'div', main: 'div', aside: 'div', nav: 'div',
  mark: 'mark', label: 'span', address: 'div', details: 'details', summary: 'summary',
};

const BLOCK = new Set(['p', 'div', 'li', 'tr', 'h3', 'h4', 'blockquote', 'pre', 'table', 'ul', 'ol', 'dl', 'dt', 'dd', 'hr', 'figure', 'figcaption', 'caption', 'details', 'summary']);

const WHITE = /^(#fff(fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))$/i;

function safeUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim(), 'https://www.geocaching.com/');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function styleOf(el) {
  return (el.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
}

/** True if the owner hid this element's text on purpose. */
function isHiddenElement(el) {
  const style = styleOf(el);
  if (/display:none|visibility:hidden|opacity:0(\.0+)?(;|$)|font-size:(0(px|em|rem|pt|%)?|1px|0\.[0-4]\d*(px|em|rem|pt))(;|!|$)/.test(style)) return true;
  if (el.hasAttribute('hidden')) return true;
  const color = (style.match(/(?:^|;)color:([^;!]+)/) || [])[1] || el.getAttribute('color') || '';
  if (color && WHITE.test(color.trim())) {
    // White text on a dark background is not hidden.
    const bg = (style.match(/background(?:-color)?:([^;!]+)/) || [])[1] || el.getAttribute('bgcolor') || '';
    return !bg || WHITE.test(bg.trim());
  }
  return false;
}

/**
 * Turn a description into safe DOM nodes.
 * Returns { node, hiddenCount, comments: [text], images: [{ url, alt }] }.
 * guard: when true, hidden text is blurred until tapped.
 */
export function renderListing(text, isHtml, { guard = true } = {}) {
  const out = document.createElement('div');
  out.className = 'listing';
  const result = { node: out, hiddenCount: 0, comments: [], images: [] };
  if (!text || !text.trim()) return result;

  if (!isHtml) {
    const p = document.createElement('p');
    p.className = 'listing__plain';
    p.textContent = text.trim();
    out.append(p);
    return result;
  }

  // Rename event handler attributes (onerror=…) inside tags before parsing (B-002). They
  // never ran (the Content Security Policy blocks them and walk() drops every attribute it
  // does not know), but Chrome reports each one as a blocked script while parsing.
  // Comments and quoted attribute values are left alone (they can hold clues such as
  // "one = 4"); [^<>] keeps the scan linear on broken input.
  const defused = text.replace(/<!--[\s\S]*?-->|<[a-z][^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*>/gi, (tag) => (tag.startsWith('<!--') ? tag
    : tag.replace(/("[^"]*"|'[^']*')|(\s)on([a-z]+\s*=)/gi, (m, quoted, space, rest) => quoted || `${space}data-pb-on${rest}`)));
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${defused}`, 'text/html');
  const walk = (src, dest, hidden) => {
    for (const node of src.childNodes) {
      if (node.nodeType === 3) { dest.append(node.data); continue; }
      if (node.nodeType === 8) {
        const t = node.data.trim();
        if (t.length > 1) result.comments.push(t.slice(0, 2000));
        continue;
      }
      if (node.nodeType !== 1) continue;
      const tag = node.localName;
      if (DROP.has(tag)) continue;

      if (tag === 'img') {
        const url = safeUrl(node.getAttribute('src'));
        const alt = (node.getAttribute('alt') || node.getAttribute('title') || '').trim().slice(0, 200);
        if (!url) continue;
        result.images.push({ url, alt });
        const a = document.createElement('a');
        a.className = 'listing__img';
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow';
        a.textContent = alt ? t('Picture: {alt}', { alt }) : t('Picture {n}', { n: result.images.length });
        dest.append(a);
        continue;
      }

      let target = dest;
      const hide = !hidden && isHiddenElement(node);
      if (hide) {
        result.hiddenCount += 1;
        const span = document.createElement('span');
        span.className = guard ? 'listing__hidden is-guarded' : 'listing__hidden';
        span.title = t('Hidden in the listing');
        if (guard) {
          span.tabIndex = 0;
          span.setAttribute('role', 'button');
          span.setAttribute('aria-label', t('Text the owner hid. Tap to show.'));
          const show = () => {
            span.classList.remove('is-guarded');
            span.removeAttribute('role');
            span.removeAttribute('aria-label');
            span.removeAttribute('tabindex');
          };
          span.addEventListener('click', show, { once: true });
          span.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
        }
        dest.append(span);
        target = span;
      }

      if (tag === 'a') {
        const url = safeUrl(node.getAttribute('href'));
        if (url) {
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer nofollow';
          target.append(a);
          walk(node, a, hidden || hide);
        } else {
          walk(node, target, hidden || hide);
        }
        continue;
      }

      const keep = KEEP[tag];
      if (!keep) { walk(node, target, hidden || hide); continue; }
      const el = document.createElement(keep);
      if ((keep === 'td' || keep === 'th') && node.getAttribute('colspan')) {
        const n = Number(node.getAttribute('colspan'));
        if (n > 1 && n < 50) el.colSpan = n;
      }
      if (keep === 'table') {
        const wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        wrap.append(el);
        target.append(wrap);
      } else {
        target.append(el);
      }
      walk(node, el, hidden || hide);
    }
  };
  walk(doc.body, out, false);
  return result;
}

/** Readable plain text from rendered listing nodes (line breaks after blocks). */
export function plainText(node) {
  const parts = [];
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { parts.push(c.data); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.localName;
      if (tag === 'button') continue; // the app's own buttons (e.g. "Examine the picture"), not listing text
      if (tag === 'br') { parts.push('\n'); continue; }
      if (tag === 'td' || tag === 'th') { walk(c); parts.push('\t'); continue; }
      walk(c);
      if (BLOCK.has(tag)) parts.push('\n');
    }
  };
  walk(node);
  return parts.join('').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[  ]{2,}/g, ' ').trim();
}
