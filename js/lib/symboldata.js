// Symbol alphabets (F-009): the shapes, drawn for this project (no copied images or fonts).
//
// A shape is a list of drawing steps in the alphabet's viewBox. Everything is drawn in
// currentColor (so it works in light and dark themes), except the signal flags' colours.
//   ['s', d]             stroke path (the alphabet's stroke width)
//   ['o', cx, cy, r]     ring (stroked circle)
//   ['d', cx, cy, r]     filled dot
//   ['g', cx, cy, r]     faint ring: a position without a dot (braille)
//   ['f', d]             filled path
//   ['l', d, w]          limb: a thick line with a thin gap around it, so it reads in front of what is behind
//   ['b', d]             body: a filled shape with a thin gap around it
//   ['h', d]             a shape filled with the background colour (the light half of a semaphore flag)
//   ['k', d, colour]     flag colour field (FLAG_COLOURS)
//   ['e', d]             thin outline (flag edges)
//   ['m', d]             movement: a thin dashed line (finger alphabet J and Z)
//   ['G', transform, steps]  a group of steps with an SVG transform
// Symbols may carry tags of their own; js/lib/symbols.js adds the tags it can work out from the shape.

export const FLAG_COLOURS = { red: '#C8202F', blue: '#1D4E9E', yellow: '#F2C21B', black: '#1B1B1B', white: '#FFFFFF' };

import { extraAlphabets } from './symbolextra.js';

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ---------- Pigpen (freemason) ----------

function pigpen() {
  const grid = {
    A: 'M4 20H20V4', B: 'M4 4V20H20V4', C: 'M4 4V20H20',
    D: 'M4 4H20V20H4', E: 'M4 4H20V20H4Z', F: 'M20 4H4V20H20',
    G: 'M4 4H20V20', H: 'M4 20V4H20V20', I: 'M20 4H4V20',
  };
  const x = { S: ['M4 6L12 18L20 6', 12, 9.5], T: ['M6 4L18 12L6 20', 9.5, 12], U: ['M18 4L6 12L18 20', 14.5, 12], V: ['M4 18L12 6L20 18', 12, 14.5] };
  const symbols = [];
  [...'ABCDEFGHI'].forEach((ch, i) => {
    symbols.push({ ch, shape: [['s', grid[ch]]] });
    symbols.push({ ch: 'JKLMNOPQR'[i], shape: [['s', grid[ch]], ['d', 12, 12, 1.9]] });
  });
  [...'STUV'].forEach((ch, i) => {
    const [d, cx, cy] = x[ch];
    symbols.push({ ch, shape: [['s', d]] });
    symbols.push({ ch: 'WXYZ'[i], shape: [['s', d], ['d', cx, cy, 1.9]] });
  });
  symbols.sort((a, b) => a.ch.localeCompare(b.ch));
  return {
    id: 'pigpen', name: 'Pigpen', box: [24, 24], stroke: 2,
    symbols,
  };
}

// ---------- Templar cipher ----------

function templar() {
  const chevron = { down: 'M5 5L12 19L19 5', left: 'M19 5L5 12L19 19', up: 'M5 19L12 5L19 19', right: 'M5 5L19 12L5 19' };
  const triangle = { right: 'M6 4L19 12L6 20Z', left: 'M18 4L5 12L18 20Z', up: 'M4 18L12 5L20 18Z', down: 'M4 6H20L12 19Z' };
  const kite = {
    down: 'M8 4H16L19 9L12 20L5 9Z', left: 'M20 8V16L15 19L4 12L15 5Z',
    up: 'M8 20H16L19 15L12 4L5 15Z', right: 'M4 8V16L9 19L20 12L9 5Z',
  };
  const dot = (x, y) => ['d', x, y, 1.9];
  const list = [
    ['A', [['s', chevron.down]]], ['B', [['s', chevron.left]]], ['C', [['s', chevron.up]]], ['D', [['s', chevron.right]]],
    ['E', [['s', triangle.right]]], ['F', [['s', triangle.left]]], ['G', [['s', triangle.up]]], ['H', [['s', triangle.down]]],
    ['I', [['s', kite.down]]], ['K', [['s', kite.left]]], ['L', [['s', kite.up]]], ['M', [['s', kite.right]]],
    ['N', [['s', 'M5 5L19 19M19 5L5 19']]],
    ['O', [['s', chevron.down], dot(12, 8.5)]], ['P', [['s', chevron.left], dot(15, 12)]],
    ['Q', [['s', chevron.up], dot(12, 15.5)]], ['R', [['s', chevron.right], dot(9, 12)]],
    ['S', [['s', triangle.down], dot(12, 10.5)]], ['T', [['s', triangle.left], dot(13.5, 12)]],
    ['U', [['s', triangle.up], dot(12, 13.5)]], ['V', [['s', triangle.right], dot(10.5, 12)]],
    ['W', [['s', kite.up], dot(12, 14)]], ['X', [['s', kite.down], dot(12, 10)]],
    ['Y', [['s', kite.left], dot(14, 12)]], ['Z', [['s', kite.right], dot(10, 12)]],
  ];
  return {
    id: 'templar', name: 'Templar cipher', box: [24, 24], stroke: 2,
    aliases: { J: 'I' },
    symbols: list.map(([ch, shape]) => ({ ch, shape })),
  };
}

// ---------- Moon type ----------

function moon() {
  const d = {
    A: 'M5 19L12 5L19 19', B: 'M7 4V13Q7 19 12.5 19Q16 19 17 16', C: 'M17 6A8 7 0 1 0 17 18', D: 'M7 6A8 7 0 1 1 7 18',
    E: 'M17 5H7V19', F: 'M8 19V10Q8 5 13 5Q16 5 17 8', G: 'M16 19V10Q16 5 11 5Q8 5 7 8', I: 'M12 4V20',
    J: 'M15 4V14Q15 19 10.5 19Q7 19 7 16', K: 'M18 5L6 12L18 19', L: 'M7 4V19H18', M: 'M6 5H17V19',
    N: 'M6 19V5L18 19V5', P: 'M10.5 9Q5.5 10 5.5 14Q5.5 17 9.5 17H19', Q: 'M13.5 9Q18.5 10 18.5 14Q18.5 17 14.5 17H5',
    R: 'M6 5L18 19', S: 'M18 5L6 19', T: 'M5 12H19', U: 'M6 5V11A6 7 0 0 0 18 11V5', V: 'M5 5L12 19L19 5',
    W: 'M6 19V13A6 7 0 0 1 18 13V19', X: 'M6 5L18 12L6 19', Y: 'M17 5V19H6', Z: 'M6 5H18L6 19H18',
  };
  const symmetric = new Set([...'AHIOTUVW']);
  const open = { C: 'openright', D: 'openleft', U: 'opentop', W: 'openbottom' };
  const symbols = [...LATIN].map((ch) => {
    let shape;
    if (ch === 'H') shape = [['o', 12, 12, 6.5], ['d', 12, 12, 2.2]];
    else if (ch === 'O') shape = [['o', 12, 12, 7.5]];
    else shape = [['s', d[ch]]];
    return { ch, shape, tags: [...(symmetric.has(ch) ? ['symmetric'] : []), ...(open[ch] ? [open[ch]] : [])] };
  });
  return { id: 'moon', name: 'Moon type', box: [24, 24], stroke: 2, symbols };
}

// ---------- Braille ----------

function braille() {
  const dots = {
    A: '1', B: '12', C: '14', D: '145', E: '15', F: '124', G: '1245', H: '125', I: '24', J: '245',
    K: '13', L: '123', M: '134', N: '1345', O: '135', P: '1234', Q: '12345', R: '1235', S: '234', T: '2345',
    U: '136', V: '1236', W: '2456', X: '1346', Y: '13456', Z: '1356',
  };
  const pos = { 1: [4.5, 4.5], 2: [4.5, 12], 3: [4.5, 19.5], 4: [11.5, 4.5], 5: [11.5, 12], 6: [11.5, 19.5] };
  const mirror = { 1: '4', 2: '5', 3: '6', 4: '1', 5: '2', 6: '3' };
  const symbols = [...LATIN].map((ch) => {
    const on = dots[ch];
    const shape = Object.entries(pos).map(([n, [x, y]]) => (on.includes(n) ? ['d', x, y, 2.4] : ['g', x, y, 1.1]));
    const tags = [];
    if ([...on].every((n) => '123'.includes(n)) || [...on].every((n) => '456'.includes(n))) tags.push('onecolumn');
    if (on.includes('1') && on.includes('4')) tags.push('toprowfull');
    tags.push(`bottom${[...on].filter((n) => n === '3' || n === '6').length}`);
    const mirrored = [...on].map((n) => mirror[n]).sort().join('');
    if (mirrored === [...on].sort().join('')) tags.push('symmetric');
    return { ch, shape, tags };
  });
  return { id: 'braille', name: 'Braille', box: [16, 24], stroke: 1.2, symbols };
}

// ---------- Elder Futhark runes ----------

function runes() {
  const list = [
    ['F', 'ᚠ', 'M6 3V25M6 10L14 4M6 16L14 10'],
    ['U', 'ᚢ', 'M6 25V3L14 10V25'],
    ['TH', 'ᚦ', 'M7 3V25M7 9L14 14L7 19'],
    ['A', 'ᚨ', 'M6 3V25M6 4L14 10M6 10L14 16'],
    ['R', 'ᚱ', 'M6 25V3L13 8L6 13L14 25'],
    ['K', 'ᚲ', 'M13 4L7 10L13 16'],
    ['G', 'ᚷ', 'M5 4L15 24M15 4L5 24'],
    ['W', 'ᚹ', 'M7 25V3L14 8L7 13'],
    ['H', 'ᚺ', 'M5 3V25M15 3V25M5 10L15 16'],
    ['N', 'ᚾ', 'M10 3V25M6 11L14 16'],
    ['I', 'ᛁ', 'M10 3V25'],
    ['J', 'ᛃ', 'M9 5L4 10L9 15M11 13L16 18L11 23'],
    ['Ï', 'ᛇ', 'M10 3V25M10 3L15 8M10 25L5 20'],
    ['P', 'ᛈ', 'M6 3V25M6 3L11 8L14 5M6 25L11 20L14 23'],
    ['Z', 'ᛉ', 'M10 3V25M10 12L4 5M10 12L16 5'],
    ['S', 'ᛊ', 'M13 3L6 11L14 17L7 25'],
    ['T', 'ᛏ', 'M10 3V25M10 3L4 10M10 3L16 10'],
    ['B', 'ᛒ', 'M6 3V25M6 3L14 8L6 14L14 19L6 25'],
    ['E', 'ᛖ', 'M5 25V3L10 9L15 3V25'],
    ['M', 'ᛗ', 'M5 25V3L15 12M15 25V3L5 12'],
    ['L', 'ᛚ', 'M7 25V3L14 9'],
    ['NG', 'ᛜ', 'M10 6L16 14L10 22L4 14Z'],
    ['D', 'ᛞ', 'M4 3V25M16 3V25M4 3L16 25M16 3L4 25'],
    ['O', 'ᛟ', 'M10 3L16 10L5 25M10 3L4 10L15 25'],
  ];
  return {
    id: 'runes', name: 'Elder Futhark runes', box: [20, 28], stroke: 2,
    symbols: list.map(([ch, rune, d]) => ({ ch, rune, shape: [['s', d]], tags: ch === 'NG' ? ['diamond'] : [] })),
  };
}

// ---------- Maya numerals 0–19 ----------

function maya() {
  const symbols = [];
  for (let n = 0; n < 20; n += 1) {
    let shape;
    if (n === 0) {
      shape = [['s', 'M3 12Q12 3.5 21 12Q12 20.5 3 12Z'], ['s', 'M7 11Q12 8 17 11'], ['s', 'M8.5 14Q12 15.5 15.5 14']];
    } else {
      const bars = Math.floor(n / 5);
      const dots = n % 5;
      shape = [];
      const barY = (i) => 18 - i * 5.2; // the lowest bar first
      for (let i = 0; i < bars; i += 1) shape.push(['f', `M3.5 ${barY(i)}h17a1.5 1.5 0 0 1 0 3h-17a1.5 1.5 0 0 1 0-3z`]);
      const dotY = bars ? barY(bars - 1) - 3.6 : 12;
      for (let i = 0; i < dots; i += 1) shape.push(['d', 12 + (i - (dots - 1) / 2) * 5, dotY, 1.9]);
    }
    symbols.push({ ch: String(n), shape, tags: ['symmetric', ...(n >= 5 ? ['bars', `bars${Math.floor(n / 5)}`] : []), ...(n === 0 ? ['shell', 'closed', 'curves'] : [])] });
  }
  return { id: 'maya', name: 'Maya numerals', box: [24, 24], stroke: 1.6, numeric: true, symbols };
}

// ---------- International signal flags ----------

/** Clip a convex polygon (list of [x, y]) to a rectangle. */
function clipToRect(points, x0, y0, x1, y1) {
  const edges = [
    (p) => p[0] >= x0, (p) => p[0] <= x1, (p) => p[1] >= y0, (p) => p[1] <= y1,
  ];
  const cross = [
    (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])],
    (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])],
    (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0],
    (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1],
  ];
  let out = points;
  edges.forEach((inside, k) => {
    const input = out;
    out = [];
    input.forEach((cur, i) => {
      const prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross[k](prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cross[k](prev, cur));
    });
  });
  return out;
}

const poly = (pts) => `M${pts.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L')}Z`;
const rect = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;

function signalFlags() {
  const X0 = 2; const Y0 = 2; const W = 26; const H = 18; const X1 = X0 + W; const Y1 = Y0 + H;
  const CX = X0 + W / 2; const CY = Y0 + H / 2;
  const FRAME = rect(X0, Y0, W, H);
  const SWALLOW = `M${X0} ${Y0}H${X1}L${X1 - 7} ${CY}L${X1} ${Y1}H${X0}Z`;
  const full = (c) => [['k', FRAME, c]];
  const hStripes = (cs, weights = cs.map(() => 1)) => {
    const total = weights.reduce((a, b) => a + b, 0);
    let y = Y0;
    return cs.map((c, i) => { const h = H * weights[i] / total; const s = ['k', rect(X0, +y.toFixed(2), W, +h.toFixed(2)), c]; y += h; return s; });
  };
  const vStripes = (cs) => cs.map((c, i) => ['k', rect(+(X0 + W * i / cs.length).toFixed(2), Y0, +(W / cs.length).toFixed(2), H), c]);
  const quarters = (a, b) => [['k', rect(X0, Y0, W / 2, H / 2), a], ['k', rect(CX, Y0, W / 2, H / 2), b], ['k', rect(X0, CY, W / 2, H / 2), b], ['k', rect(CX, CY, W / 2, H / 2), a]];
  const band = (ax, ay, bx, by, half) => {
    const len = Math.hypot(bx - ax, by - ay); const nx = -(by - ay) / len * half; const ny = (bx - ax) / len * half;
    return poly(clipToRect([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]], X0, Y0, X1, Y1));
  };
  const saltire = (field, c) => [['k', FRAME, field], ['k', band(X0 - 1, Y0 - 0.7, X1 + 1, Y1 + 0.7, 2.2), c], ['k', band(X0 - 1, Y1 + 0.7, X1 + 1, Y0 - 0.7, 2.2), c]];
  const cross = (field, c) => [['k', FRAME, field], ['k', rect(CX - 2, Y0, 4, H), c], ['k', rect(X0, CY - 2, W, 4), c]];
  const centre = (field, c, w, h) => [['k', FRAME, field], ['k', rect(CX - w / 2, CY - h / 2, w, h), c]];
  const checks = () => {
    const out = [];
    for (let r = 0; r < 4; r += 1) for (let q = 0; q < 4; q += 1) out.push(['k', rect(X0 + q * W / 4, Y0 + r * H / 4, W / 4, H / 4), (r + q) % 2 ? 'white' : 'blue']);
    return out;
  };
  const diagonalStripes = () => {
    const out = [];
    const step = 5.2;
    for (let i = -6; i < 12; i += 1) {
      const a = X0 + i * step;
      const piece = clipToRect([[a, Y1], [a + step, Y1], [a + step + H, Y0], [a + H, Y0]], X0, Y0, X1, Y1);
      if (piece.length >= 3) out.push(['k', poly(piece), (i + 60) % 2 ? 'red' : 'yellow']);
    }
    return out;
  };
  const list = {
    A: { steps: [['k', rect(X0, Y0, W / 2, H), 'white'], ['k', `M${CX} ${Y0}H${X1}L${X1 - 7} ${CY}L${X1} ${Y1}H${CX}Z`, 'blue']], frame: SWALLOW, tags: ['swallowtail', 'halves'] },
    B: { steps: [['k', SWALLOW, 'red']], frame: SWALLOW, tags: ['swallowtail', 'onecolour'] },
    C: { steps: hStripes(['blue', 'white', 'red', 'white', 'blue']), tags: ['stripes'] },
    D: { steps: hStripes(['yellow', 'blue', 'yellow'], [1, 2, 1]), tags: ['stripes'] },
    E: { steps: hStripes(['blue', 'red']), tags: ['halves'] },
    F: { steps: [['k', FRAME, 'white'], ['k', `M${CX} ${Y0}L${X1} ${CY}L${CX} ${Y1}L${X0} ${CY}Z`, 'red']], tags: ['diamond', 'symmetric'] },
    G: { steps: vStripes(['yellow', 'blue', 'yellow', 'blue', 'yellow', 'blue']), tags: ['stripes'] },
    H: { steps: vStripes(['white', 'red']), tags: ['halves'] },
    I: { steps: [['k', FRAME, 'yellow'], ['k', `M${CX - 5} ${CY}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0z`, 'black']], tags: ['circle', 'symmetric'] },
    J: { steps: hStripes(['blue', 'white', 'blue']), tags: ['stripes', 'symmetric'] },
    K: { steps: vStripes(['yellow', 'blue']), tags: ['halves'] },
    L: { steps: quarters('yellow', 'black'), tags: ['quarters'] },
    M: { steps: saltire('blue', 'white'), tags: ['diagonalcross', 'symmetric'] },
    N: { steps: checks(), tags: ['checks'] },
    O: { steps: [['k', `M${X0} ${Y0}H${X1}V${Y1}Z`, 'red'], ['k', `M${X0} ${Y0}L${X1} ${Y1}H${X0}Z`, 'yellow']], tags: ['diagonal'] },
    P: { steps: centre('blue', 'white', 9, 7), tags: ['square', 'symmetric'] },
    Q: { steps: full('yellow'), tags: ['onecolour', 'symmetric'] },
    R: { steps: cross('red', 'yellow'), tags: ['cross', 'symmetric'] },
    S: { steps: centre('white', 'blue', 9, 7), tags: ['square', 'symmetric'] },
    T: { steps: vStripes(['red', 'white', 'blue']), tags: ['stripes'] },
    U: { steps: quarters('red', 'white'), tags: ['quarters'] },
    V: { steps: saltire('white', 'red'), tags: ['diagonalcross', 'symmetric'] },
    W: { steps: [['k', FRAME, 'blue'], ['k', rect(CX - 8, CY - 5, 16, 10), 'white'], ['k', rect(CX - 3.5, CY - 2.2, 7, 4.4), 'red']], tags: ['square', 'symmetric'] },
    X: { steps: cross('white', 'blue'), tags: ['cross', 'symmetric'] },
    Y: { steps: diagonalStripes(), tags: ['stripes', 'diagonal'] },
    Z: {
      steps: [['k', `M${X0} ${Y0}H${X1}L${CX} ${CY}Z`, 'yellow'], ['k', `M${X1} ${Y0}V${Y1}L${CX} ${CY}Z`, 'blue'],
        ['k', `M${X0} ${Y1}H${X1}L${CX} ${CY}Z`, 'red'], ['k', `M${X0} ${Y0}V${Y1}L${CX} ${CY}Z`, 'black']], tags: ['diagonal', 'triangle'],
    },
  };
  const symbols = [...LATIN].map((ch) => {
    const f = list[ch];
    const colours = [...new Set(f.steps.map((s) => s[2]))];
    return { ch, shape: [...f.steps, ['e', f.frame || FRAME]], tags: ['flag', 'colour', ...colours, ...f.tags] };
  });
  return { id: 'signalflags', name: 'Signal flags', box: [30, 22], stroke: 1, symbols };
}

// ---------- Semaphore ----------

const DIRS = { S: 90, SW: 135, W: 180, NW: 225, N: 270, NE: 315, E: 0, SE: 45 }; // screen angles (y down)

function semaphore() {
  const table = {
    A: ['S', 'SW'], B: ['S', 'W'], C: ['S', 'NW'], D: ['S', 'N'], E: ['S', 'NE'], F: ['S', 'E'], G: ['S', 'SE'],
    H: ['SW', 'W'], I: ['SW', 'NW'], J: ['N', 'E'], K: ['SW', 'N'], L: ['SW', 'NE'], M: ['SW', 'E'], N: ['SW', 'SE'],
    O: ['W', 'NW'], P: ['W', 'N'], Q: ['W', 'NE'], R: ['W', 'E'], S: ['W', 'SE'], T: ['NW', 'N'], U: ['NW', 'NE'],
    V: ['N', 'SE'], W: ['NE', 'E'], X: ['NE', 'SE'], Y: ['NW', 'E'], Z: ['E', 'SE'],
  };
  const r = (n) => +n.toFixed(2);
  const arm = (dir, shoulder) => {
    const [sx, sy] = shoulder;
    // An arm straight down is drawn a little outwards, so its flag hangs beside the legs.
    const deg = DIRS[dir] + (dir === 'S' ? (sx < 20 ? 14 : -14) : 0);
    const a = deg * Math.PI / 180;
    const ux = Math.cos(a); const uy = Math.sin(a);
    const hx = sx + ux * 9; const hy = sy + uy * 9; // hand
    const tx = sx + ux * 16.5; const ty = sy + uy * 16.5; // end of the staff
    // The flag: a square on the outer part of the staff, hanging below it (or outwards when the arm is nearly upright).
    let px = -uy; let py = ux;
    if (Math.abs(ux) < 0.3 ? (px > 0) !== (sx > 20) : py < 0) { px = -px; py = -py; }
    const k = 6.4;
    const bx = tx - ux * k; const by = ty - uy * k;
    const c1 = [tx, ty]; const c2 = [tx + px * k, ty + py * k]; const c3 = [bx + px * k, by + py * k]; const c4 = [bx, by];
    return [
      ['l', `M${r(sx)} ${r(sy)}L${r(hx)} ${r(hy)}`, 2.8],
      ['l', `M${r(hx)} ${r(hy)}L${r(tx)} ${r(ty)}`, 1.2],
      ['b', poly([c1, c2, c3, c4])],
      ['h', poly([c1, c2, c4])],
      ['e', poly([c1, c2, c3, c4])],
    ];
  };
  const left = ['SW', 'W', 'NW'];
  const right = ['NE', 'E', 'SE'];
  const symbols = [...LATIN].map((ch) => {
    const [a, b] = table[ch];
    // Each flag goes to the shoulder on its own side; straight up or down takes the free one.
    const [la, ra] = left.includes(a) || right.includes(b) || (!left.includes(b) && !right.includes(a) && a === 'N') ? [a, b] : [b, a];
    const shape = [
      ['l', 'M18.7 28.5L16.9 38.4', 3], ['l', 'M21.3 28.5L23.1 38.4', 3],
      ['b', 'M17 18.5Q17 16.5 19 16.5H21Q23 16.5 23 18.5V28.6Q23 29.8 21.8 29.8H18.2Q17 29.8 17 28.6Z'],
      ['b', 'M20 9.8a3.1 3.1 0 1 0 0.01 0Z'],
      ...arm(la, [18.3, 18.4]), ...arm(ra, [21.7, 18.4]),
    ];
    const up = [a, b].filter((d) => ['NW', 'N', 'NE'].includes(d)).length;
    const tags = ['figure', 'flag'];
    if (up === 2) tags.push('armsup'); else if (up === 1) tags.push('onearmup');
    if ([a, b].some((d) => d === 'W' || d === 'E')) tags.push('armlevel');
    if ([a, b].includes('N')) tags.push('armup');
    if ([a, b].some((d) => d === 'NW' || d === 'NE')) tags.push('armdiagup');
    if ([a, b].some((d) => d === 'SW' || d === 'SE')) tags.push('armdiagdown');
    if ([a, b].includes('S')) tags.push('armdown');
    if ([a, b].every((d) => left.includes(d)) || [a, b].every((d) => ['NE', 'E', 'SE'].includes(d))) tags.push('oneside');
    const mirrored = { SW: 'SE', SE: 'SW', W: 'E', E: 'W', NW: 'NE', NE: 'NW', N: 'N', S: 'S' };
    if (mirrored[a] === b) tags.push('symmetric');
    return { ch, shape, tags, arms: [a, b] };
  });
  return { id: 'semaphore', name: 'Semaphore', box: [40, 40], stroke: 1.5, symbols };
}

// ---------- Dancing men ----------

function dancingMen() {
  // Poses as in Conan Doyle's story (1903); F, J, K, Q, U, W, X, Z are not in the story and
  // follow the completed set most puzzles use. [left arm, right arm], [left leg, right leg],
  // seen from the front; "flip" means the figure stands on its head.
  const P = {
    A: [['up', 'up'], ['down', 'zig']], B: [['none', 'none'], ['straight', 'bent']], C: [['up', 'none'], ['bent', 'bent']],
    D: [['none', 'up'], ['straight', 'straight'], 'flip'], E: [['up', 'up'], ['straight', 'straight']], F: [['flex', 'up'], ['straight', 'bent']],
    G: [['up', 'none'], ['straight', 'straight'], 'flip'], H: [['up', 'up'], ['together', 'together']], I: [['up', 'up'], ['kick', 'down']],
    J: [['none', 'up'], ['bent', 'down']], K: [['hip', 'up'], ['straight', 'straight']], L: [['flex', 'hip'], ['bent', 'bent']],
    M: [['up', 'up'], ['bent', 'bent']], N: [['hip', 'up'], ['bent', 'bent']], O: [['up', 'up'], ['bent', 'straight']],
    P: [['none', 'none'], ['straight', 'down']], Q: [['none', 'none'], ['narrow', 'narrow']], R: [['up', 'up'], ['down', 'kick']],
    S: [['flex', 'flex'], ['bent', 'bent']], T: [['up', 'up'], ['straight', 'straight'], 'flip'], U: [['up', 'up'], ['bent', 'bent'], 'flip'],
    V: [['none', 'none'], ['kick', 'down']], W: [['none', 'none'], ['down', 'kick']], X: [['up', 'none'], ['bent', 'bent'], 'flip'],
    Y: [['none', 'up'], ['bent', 'bent']], Z: [['none', 'up'], ['bent', 'bent'], 'flip'],
  };
  // Left-side limbs; the right side is mirrored around x = 12.
  const ARM = { up: 'M12 13L5 5', flex: 'M12 11.5L7 11.5L7 6.5', hip: 'M12 11.5L7.5 14L10.5 17.5', down: 'M12 11.5L7 16' };
  const LEG = {
    straight: 'M12 18L8.5 28.5L6 28.5', down: 'M12 18L11.5 28.5L9 28.5', bent: 'M12 18L7 19.5L6.5 27L4.5 27',
    kick: 'M12 18L5 18.5L5 21', narrow: 'M12 18L10.3 28.5L8.3 28.5', together: 'M12 18L12 28.5L9.5 28.5',
    zig: 'M12 18L8.5 22L10.5 25.5L8 26',
  };
  const mirror = (d) => d.replace(/([ML])([\d.]+) ([\d.]+)/g, (m, c, x, y) => `${c}${+(24 - Number(x)).toFixed(2)} ${y}`);
  const symbols = [...LATIN].map((ch) => {
    const [[la, ra], [ll, rl], flip] = P[ch];
    const parts = ['M12 8.6L12 18'];
    if (la !== 'none') parts.push(ARM[la]);
    if (ra !== 'none') parts.push(mirror(ARM[ra]));
    parts.push(LEG[ll], mirror(LEG[rl]));
    let body = [['s', parts.join('')], ['o', 12, 6, 2.5]];
    if (flip) body = [['G', 'matrix(1 0 0 -1 0 32)', body]];
    const arms = [la, ra];
    const tags = ['figure'];
    if (flip) tags.push('headdown');
    const up = arms.filter((a) => a === 'up').length;
    if (up === 2) tags.push('armsup'); else if (up === 1) tags.push('onearmup');
    if (arms.every((a) => a === 'none')) tags.push('noarms');
    if (arms.some((a) => a === 'flex' || a === 'hip')) tags.push('armbent');
    const bent = [ll, rl].filter((l) => l === 'bent' || l === 'zig').length;
    if (bent) tags.push('kneesbent');
    if (bent === 2) tags.push('bothknees');
    if ([ll, rl].includes('kick')) tags.push('legside');
    if (la === ra && ll === rl) tags.push('symmetric');
    return { ch, shape: body, tags };
  });
  return { id: 'dancingmen', name: 'Dancing men', box: [24, 32], stroke: 1.7, symbols };
}

// ---------- Finger alphabet (ASL, one hand) ----------

function fingerAlphabet() {
  const PALM = 'M11 26Q11 21 15.5 21H25Q29 21 29 25.5V35Q29 39 25.5 40V48H14.5V40Q11 39 11 35Z';
  const X = { i: 13.6, m: 18.2, r: 22.6, p: 26.8 };
  const TIP = { i: [13.4, 6], m: [18.2, 4], r: [22.8, 6], p: [27, 10] };
  const W = 4.2; const TW = 4.6;
  const up = (f, tip = TIP[f], base = 24) => ['l', `M${X[f]} ${base}L${tip[0]} ${tip[1]}`, W];
  const curl = (f, top = 21.5, bottom = 28.5) => ['l', `M${X[f]} ${top}L${X[f]} ${bottom}`, 4.4];
  const curled = (fs, top, bottom) => fs.map((f) => curl(f, top, bottom));
  const thumb = {
    side: ['l', 'M13 37Q9.2 33 9.3 23.5', TW],
    across: ['l', 'M12.5 36.5Q13 30.5 17 29.8L24 28.8', TW],
    palm: ['l', 'M13 37Q15 32.5 19 32.6L24.5 31.8', TW],
    out: ['l', 'M13 35Q8 32.5 3.5 29', TW],
    low: ['l', 'M12.5 37Q13 31.5 17 31L25 30.5', TW],
  };
  const tipBetween = (x, y0, y1) => ['l', `M${x} ${y0}L${x} ${y1}`, 3.4];
  const motion = (d) => ['m', d];
  const hand = (steps) => [['b', PALM], ...steps];
  const sideways = (steps) => [
    ['b', 'M21 15Q21 12 24 12H34Q38 12 38 16V30Q38 34 34 34H27V40H21Z'], ...steps,
  ];
  const shapes = {
    A: hand([...curled(['i', 'm', 'r', 'p']), thumb.side]),
    B: hand([up('i', [13.6, 6]), up('m', [18.2, 4]), up('r', [22.6, 6]), up('p', [26.8, 10]), thumb.palm]),
    C: [['b', PALM], ['l', 'M27 8.5Q23.5 5 19 5.5Q10.5 6.5 10.5 15Q10.5 22 17 24.5', 5.4], ['l', 'M17 26.5Q22.5 28 27.5 23.5', TW]],
    D: hand([...curled(['m', 'r', 'p'], 23, 29.5), up('i'), ['l', 'M12.5 36.5Q13.5 30 20 29', TW]]),
    E: hand([thumb.low, ...curled(['i', 'm', 'r', 'p'], 19.5, 26.5)]),
    F: hand([up('m', [17.4, 4.5]), up('r', [22.9, 5.5]), up('p', [28.6, 9.5]), ['l', 'M13 36.5Q8.5 32.5 7.6 26', TW],
      ['l', 'M13.4 24Q13 18.5 9.6 18.6Q5.6 18.8 5.6 22.6Q5.7 26.2 9.2 26.1', 3.6]]),
    G: sideways([['l', 'M24 22H5', W], ['l', 'M24 16.2H11', TW], ['l', 'M27 27H33', 4.4], ['l', 'M27 31.5H32', 4.4]]),
    H: sideways([['l', 'M24 17H4', W], ['l', 'M24 22.4H6', W], ['l', 'M27 27.5H33', 4.4], ['l', 'M27 31.8H32', 4.4]]),
    I: hand([...curled(['i', 'm', 'r']), up('p'), thumb.across]),
    J: hand([...curled(['i', 'm', 'r']), up('p'), thumb.across, motion('M31.5 9V17Q31.5 22.5 26 22.5M28.5 20L26 22.5L28.5 25')]),
    K: hand([...curled(['r', 'p']), up('i', [13, 5]), up('m', [24.5, 7]), ['l', 'M12.5 36.5Q13.5 27 17.6 21.5', TW]]),
    L: hand([...curled(['m', 'r', 'p']), up('i'), thumb.out]),
    M: hand([thumb.low, ...curled(['i', 'm', 'r'], 21.5, 30), curl('p'), tipBetween(24.7, 31.5, 29.5)]),
    N: hand([thumb.low, ...curled(['i', 'm'], 21.5, 30), ...curled(['r', 'p']), tipBetween(20.4, 31.5, 29.5)]),
    O: [['b', PALM], ['l', 'M13 25Q10.5 21 10.8 16Q11.5 7.5 19.5 7Q27.5 7 28.5 15Q29 21.5 24 24.5Q19.5 27 14.5 25.5', 5]],
    P: [['G', 'translate(20 24) rotate(165) scale(0.92) translate(-20 -24)', hand([...curled(['r', 'p']), up('i', [13, 5]), up('m', [24.5, 7]), ['l', 'M12.5 36.5Q13.5 27 17.6 21.5', TW]])]],
    Q: [['G', 'rotate(-90 21 24) translate(0 2)', sideways([['l', 'M24 22H5', W], ['l', 'M24 16.2H11', TW], ['l', 'M27 27H33', 4.4], ['l', 'M27 31.5H32', 4.4]])]],
    R: hand([...curled(['r', 'p']), up('i', [19.5, 6]), ['l', 'M18.6 24L12 5.5', W], thumb.across]),
    S: hand([...curled(['i', 'm', 'r', 'p']), thumb.across]),
    T: hand([['l', 'M12.5 37Q12.5 28 15.9 19.5', TW], ...curled(['i', 'm', 'r', 'p']), tipBetween(15.9, 22, 19)]),
    U: hand([...curled(['r', 'p']), up('i', [13.8, 5]), up('m', [18, 4]), thumb.across]),
    V: hand([...curled(['r', 'p']), up('i', [9.5, 6]), up('m', [22.5, 4.5]), thumb.across]),
    W: hand([curl('p'), up('i', [8.5, 7.5]), up('m', [18.2, 4]), up('r', [27.5, 6.5]), ['l', 'M12.5 36.5Q14 31 19 30L26.5 28.5', TW]]),
    X: hand([...curled(['m', 'r', 'p']), ['l', 'M13.6 24V13.5Q13.6 9.5 17 11.2L17.6 14', W], thumb.across]),
    Y: hand([...curled(['i', 'm', 'r']), up('p', [33, 9]), thumb.out]),
    Z: hand([...curled(['m', 'r', 'p']), up('i'), thumb.across, motion('M19.5 3H30L19.5 12.5H30M27 9.5L30 12.5L27 15.5')]),
  };
  // Tags per handshape: extended fingers (not the thumb), thumb out, direction, movement.
  const info = {
    A: [0, 'thumbside'], B: [4], C: [0, 'round'], D: [1, 'indexup'], E: [0, 'tipsdown'], F: [3, 'round', 'spread'], G: [1, 'sideways'], H: [2, 'sideways'],
    I: [1, 'pinkyup', 'thumbfront'], J: [1, 'pinkyup', 'motion', 'thumbfront'], K: [2], L: [1, 'thumbout', 'indexup'], M: [0, 'thumbunder'], N: [0, 'thumbunder'],
    O: [0, 'round'], P: [2, 'handdown'], Q: [1, 'handdown'], R: [2, 'crossed', 'thumbfront'], S: [0, 'thumbfront'], T: [0, 'thumbunder'],
    U: [2, 'thumbfront'], V: [2, 'spread', 'thumbfront'], W: [3, 'spread'], X: [0, 'hook', 'thumbfront'], Y: [1, 'thumbout', 'pinkyup'], Z: [1, 'motion', 'indexup', 'thumbfront'],
  };
  const symbols = [...LATIN].map((ch) => {
    const [n, ...extra] = info[ch];
    const tags = ['hand', ...extra];
    if (n > 0) tags.push(`fingers${n}`);
    else if (!extra.includes('round')) tags.push('fist');
    return { ch, shape: shapes[ch], tags: [...new Set(tags)] };
  });
  return { id: 'fingeralphabet', name: 'Finger alphabet (ASL)', box: [40, 48], stroke: 1.5, symbols };
}

export function buildAlphabets() {
  return [pigpen(), templar(), braille(), moon(), semaphore(), signalFlags(), runes(), dancingMen(), fingerAlphabet(), maya(), ...extraAlphabets()];
}
