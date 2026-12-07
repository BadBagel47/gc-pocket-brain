// A small, forgiving XML reader for GPX files. Builds a light tree of
// { name, attrs, children, text } with namespace prefixes removed from names.
// No DOM needed, so it runs in the browser and in Node tests alike.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode XML entities, including numeric ones. Unknown entities are kept as they are. */
export function decodeEntities(text) {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      return String.fromCodePoint(code);
    }
    return Object.hasOwn(ENTITIES, body) ? ENTITIES[body] : whole;
  });
}

const localName = (name) => {
  const i = name.indexOf(':');
  return i === -1 ? name : name.slice(i + 1);
};

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function readAttrs(source) {
  const attrs = {};
  ATTR.lastIndex = 0;
  let m;
  while ((m = ATTR.exec(source))) {
    const name = m[1];
    if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
    attrs[localName(name)] = decodeEntities(m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/**
 * Parse XML text into a tree. Returns the root element.
 * Throws an Error with a plain message when the text is not XML.
 */
export function parseXml(text) {
  if (typeof text !== 'string') throw new Error('Not a text file.');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  let pos = 0;
  const len = text.length;
  // Text pieces per open element, joined when the element closes.
  const textParts = [[]];

  while (pos < len) {
    const lt = text.indexOf('<', pos);
    if (lt === -1) {
      textParts[textParts.length - 1].push(text.slice(pos));
      break;
    }
    if (lt > pos) textParts[textParts.length - 1].push(text.slice(pos, lt));

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      pos = end === -1 ? len : end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      const body = text.slice(lt + 9, end === -1 ? len : end);
      textParts[textParts.length - 1].push({ raw: body });
      pos = end === -1 ? len : end + 3;
      continue;
    }
    if (text[lt + 1] === '?' || text[lt + 1] === '!') {
      const end = text.indexOf('>', lt + 2);
      pos = end === -1 ? len : end + 1;
      continue;
    }

    const gt = findTagEnd(text, lt + 1);
    if (gt === -1) throw new Error('The file ends in the middle of a tag.');
    const inner = text.slice(lt + 1, gt);
    pos = gt + 1;

    if (inner[0] === '/') {
      const name = localName(inner.slice(1).trim());
      // Close up to the matching element (forgiving about stray tags).
      let i = stack.length - 1;
      while (i > 0 && stack[i].name !== name) i -= 1;
      if (i === 0) continue;
      while (stack.length > i) closeTop(stack, textParts);
      continue;
    }

    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const nameEnd = body.search(/[\s]/);
    const rawName = nameEnd === -1 ? body : body.slice(0, nameEnd);
    if (!rawName) throw new Error('The file is not valid XML.');
    const el = { name: localName(rawName), attrs: nameEnd === -1 ? {} : readAttrs(body.slice(nameEnd)), children: [], text: '' };
    stack[stack.length - 1].children.push(el);
    if (!selfClosing) {
      stack.push(el);
      textParts.push([]);
    }
  }
  while (stack.length > 1) closeTop(stack, textParts);
  if (!root.children.length) throw new Error('The file is not valid XML.');
  return root.children[0];
}

function closeTop(stack, textParts) {
  const el = stack.pop();
  const parts = textParts.pop();
  el.text = parts.map((p) => (typeof p === 'string' ? decodeEntities(p) : p.raw)).join('');
}

/** Find the ">" that ends a tag, skipping ">" inside quoted attribute values. */
function findTagEnd(text, from) {
  let quote = '';
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

/** First child element with this (local) name, or null. */
export function child(el, name) {
  if (!el) return null;
  for (const c of el.children) if (c.name === name) return c;
  return null;
}

/** All child elements with this (local) name. */
export function children(el, name) {
  return el ? el.children.filter((c) => c.name === name) : [];
}

/** Trimmed text of a child element, or ''. */
export function childText(el, name) {
  const c = child(el, name);
  return c ? c.text.trim() : '';
}
