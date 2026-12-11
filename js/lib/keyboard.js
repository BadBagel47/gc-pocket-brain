// Keyboard layouts (F-030): text typed with one layout and read with another, and "one key to the side" decoding. No DOM.
// A layout is the keys of the four letter rows of a keyboard (US key positions), plain and with Shift,
// plus the key right of the letters that US keyboards have as \ and Swedish ones as '.

export const LAYOUTS = {
  qwerty: {
    name: 'QWERTY (US)',
    plain: ['1234567890-=', 'qwertyuiop[]\\', "asdfghjkl;'", 'zxcvbnm,./'],
    shift: ['!@#$%^&*()_+', 'QWERTYUIOP{}|', 'ASDFGHJKL:"', 'ZXCVBNM<>?'],
  },
  dvorak: {
    name: 'Dvorak',
    plain: ['1234567890[]', "',.pyfgcrl/=\\", 'aoeuidhtns-', ';qjkxbmwvz'],
    shift: ['!@#$%^&*(){}', '"<>PYFGCRL?+|', 'AOEUIDHTNS_', ':QJKXBMWVZ'],
  },
  colemak: {
    name: 'Colemak',
    plain: ['1234567890-=', 'qwfpgjluy;[]\\', "arstdhneio'", 'zxcvbkm,./'],
    shift: ['!@#$%^&*()_+', 'QWFPGJLUY:{}|', 'ARSTDHNEIO"', 'ZXCVBKM<>?'],
  },
  swedish: {
    name: 'Swedish QWERTY',
    plain: ['1234567890+´', "qwertyuiopå¨'", 'asdfghjklöä', 'zxcvbnm,.-'],
    shift: ['!"#¤%&/()=?`', 'QWERTYUIOPÅ^*', 'ASDFGHJKLÖÄ', 'ZXCVBNM;:_'],
  },
};

export const LAYOUT_IDS = Object.keys(LAYOUTS);

/** The key positions of a layout as one list of "row,column" → plain and shifted character. */
function positions(layout) {
  const out = new Map();
  layout.plain.forEach((row, r) => [...row].forEach((ch, c) => out.set(`${r},${c}`, { plain: ch, shift: layout.shift[r][c] })));
  return out;
}

// US \ is in the second row; the Swedish ' is there too (one key further right than the 12 others), so the rows line up.
const POS = Object.fromEntries(LAYOUT_IDS.map((id) => [id, positions(LAYOUTS[id])]));
const LOOKUP = Object.fromEntries(LAYOUT_IDS.map((id) => {
  const m = new Map();
  for (const [pos, k] of POS[id]) { m.set(k.plain, pos); m.set(k.shift, pos); }
  return [id, m];
}));

/** Text typed on keys of layout `from`, with each key read as the same key of layout `to`. Unknown characters stay. */
export function convertLayout(text, from, to) {
  const src = LOOKUP[from]; const dst = POS[to];
  let out = '';
  for (const ch of String(text ?? '')) {
    const pos = src.get(ch);
    const target = pos && dst.get(pos);
    if (!target) { out += ch; continue; }
    const shifted = POS[from].get(pos).shift === ch && POS[from].get(pos).plain !== ch;
    out += shifted ? target.shift : target.plain;
  }
  return out;
}

const STEP = { left: [0, -1], right: [0, 1], up: [-1, 0], down: [1, 0] };

/**
 * Moves every character on a US QWERTY keyboard one key in a direction (the row and column of the key).
 * "left" returns the character of the key to the left of each typed key. A key without a neighbour stays as it was.
 */
export function shiftKeys(text, direction) {
  const [dr, dc] = STEP[direction];
  const layout = LAYOUTS.qwerty;
  const find = (ch) => {
    for (let r = 0; r < 4; r += 1) {
      let c = layout.plain[r].indexOf(ch);
      if (c >= 0) return { r, c, shift: false };
      c = layout.shift[r].indexOf(ch);
      if (c >= 0) return { r, c, shift: true };
    }
    return null;
  };
  let out = '';
  for (const ch of String(text ?? '')) {
    // Letters are matched case-insensitively and keep their case; the typed character decides if it is shifted.
    const k = find(ch);
    if (!k) { out += ch; continue; }
    const row = k.r + dr; const col = k.c + dc;
    const set = k.shift ? layout.shift : layout.plain;
    const next = set[row]?.[col];
    out += next ?? ch;
  }
  return out;
}

export const DIRECTIONS = Object.keys(STEP);
