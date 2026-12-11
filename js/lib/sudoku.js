// Sudoku solver (F-017): 9×9 grids as 81 numbers (0 = blank).
// The puzzle is solved as an exact cover problem (Knuth's Algorithm X with
// dancing links): every cell, and every digit in every row, column and box,
// must be filled exactly once. The search always branches on the constraint
// with the fewest options left, which covers both "only one digit fits this
// cell" and "this digit fits only one place in this row" (constraint
// propagation), and backtracks from there. It counts up to two solutions, so
// it can say whether a puzzle has none, exactly one or more than one.

// The 27 units: rows, columns and boxes.
const UNITS = [];
for (let r = 0; r < 9; r++) UNITS.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const r0 = Math.floor(b / 3) * 3;
  const c0 = (b % 3) * 3;
  UNITS.push(Array.from({ length: 9 }, (_, i) => (r0 + Math.floor(i / 3)) * 9 + c0 + (i % 3)));
}

/**
 * Read a grid: 81 digits where 0, ".", "-", "_", "x" or "*" are blanks; spaces, line
 * breaks, "|" and "+" are ignored. Returns { cells } or { error: 'chars' | 'count', count }.
 */
export function parseSudoku(text) {
  const cleaned = String(text).replace(/[\s|+]/g, '');
  if (/[^0-9.\-_xX*]/.test(cleaned)) return { error: 'chars', count: 0 };
  const cells = [...cleaned].map((ch) => (/[1-9]/.test(ch) ? Number(ch) : 0));
  if (cells.length !== 81) return { error: 'count', count: cells.length };
  return { cells };
}

/** 81 numbers → 81 characters with "." for blanks (or another blank character). */
export function formatSudoku(cells, blank = '.') {
  return cells.map((v) => (v ? String(v) : blank)).join('');
}

/** The same digit twice in a row, column or box: [{ digit, unit: 'row'|'column'|'box', index (0–8), cells }]. */
export function findConflicts(cells) {
  const out = [];
  UNITS.forEach((unit, u) => {
    const seen = new Map();
    for (const i of unit) if (cells[i]) seen.set(cells[i], [...(seen.get(cells[i]) || []), i]);
    for (const [digit, at] of seen) {
      if (at.length > 1) out.push({ digit, unit: ['row', 'column', 'box'][Math.floor(u / 9)], index: u % 9, cells: at });
    }
  });
  return out;
}

// ---------- Dancing links ----------
// 324 columns (constraints) and 729 rows (a digit in a cell), 4 nodes per row.
const COLS = 324;
const NODES = 1 + COLS + 729 * 4;

/** The four constraints a digit d (0–8) in cell (r, c) fills. */
function constraintsOf(r, c, d) {
  const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
  return [r * 9 + c, 81 + r * 9 + d, 162 + c * 9 + d, 243 + b * 9 + d];
}

function buildLinks() {
  const L = new Int32Array(NODES);
  const R = new Int32Array(NODES);
  const U = new Int32Array(NODES);
  const D = new Int32Array(NODES);
  const C = new Int32Array(NODES); // column header of each node
  const ROW = new Int32Array(NODES); // matrix row (r*81 + c*9 + d) of each node
  const S = new Int32Array(COLS + 1); // nodes left in each column
  // Node 0 is the root; nodes 1–324 are the column headers.
  for (let i = 0; i <= COLS; i++) {
    L[i] = i === 0 ? COLS : i - 1;
    R[i] = i === COLS ? 0 : i + 1;
    U[i] = i;
    D[i] = i;
    C[i] = i;
  }
  let n = COLS + 1;
  const rowFirst = new Int32Array(729);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      for (let d = 0; d < 9; d++) {
        const row = r * 81 + c * 9 + d;
        const first = n;
        rowFirst[row] = first;
        for (const k of constraintsOf(r, c, d)) {
          const col = k + 1;
          C[n] = col;
          ROW[n] = row;
          U[n] = U[col];
          D[n] = col;
          D[U[col]] = n;
          U[col] = n;
          S[col]++;
          L[n] = n === first ? first + 3 : n - 1;
          R[n] = n === first + 3 ? first : n + 1;
          n++;
        }
      }
    }
  }
  return { L, R, U, D, C, ROW, S, rowFirst };
}

/**
 * Solve a grid. Returns { status, solution, count, nodes } where status is
 * 'unique' (one solution), 'multiple' (two or more; solution is one of them),
 * 'none' (no solution), 'conflict' (the givens break the rules; conflicts listed)
 * or 'gave-up' (too much work; solution may hold one already found).
 */
export function solveSudoku(cells, { maxNodes = 1000000 } = {}) {
  if (!Array.isArray(cells) || cells.length !== 81) throw new Error('A sudoku has 81 cells');
  const conflicts = findConflicts(cells);
  if (conflicts.length) return { status: 'conflict', conflicts, count: 0, solution: null, nodes: 0 };

  const { L, R, U, D, C, ROW, S, rowFirst } = buildLinks();
  const cover = (col) => {
    L[R[col]] = L[col];
    R[L[col]] = R[col];
    for (let i = D[col]; i !== col; i = D[i]) {
      for (let j = R[i]; j !== i; j = R[j]) {
        U[D[j]] = U[j];
        D[U[j]] = D[j];
        S[C[j]]--;
      }
    }
  };
  const uncover = (col) => {
    for (let i = U[col]; i !== col; i = U[i]) {
      for (let j = L[i]; j !== i; j = L[j]) {
        S[C[j]]++;
        U[D[j]] = j;
        D[U[j]] = j;
      }
    }
    L[R[col]] = col;
    R[L[col]] = col;
  };

  // The givens: cover their four constraints. No conflicts, so every column is still there.
  for (let i = 0; i < 81; i++) {
    if (!cells[i]) continue;
    const first = rowFirst[Math.floor(i / 9) * 81 + (i % 9) * 9 + cells[i] - 1];
    let k = first;
    do { cover(C[k]); k = R[k]; } while (k !== first);
  }

  const solutions = [];
  const chosen = [];
  let nodes = 0;
  let gaveUp = false;
  const search = () => {
    if (R[0] === 0) {
      const sol = cells.slice();
      for (const row of chosen) sol[Math.floor(row / 9)] = (row % 9) + 1;
      solutions.push(sol);
      return;
    }
    if (++nodes > maxNodes) { gaveUp = true; return; }
    // The constraint with the fewest options left.
    let col = R[0];
    for (let j = R[col]; j !== 0 && S[col] > 1; j = R[j]) if (S[j] < S[col]) col = j;
    if (S[col] === 0) return;
    cover(col);
    for (let r = D[col]; r !== col; r = D[r]) {
      chosen.push(ROW[r]);
      for (let j = R[r]; j !== r; j = R[j]) cover(C[j]);
      search();
      for (let j = L[r]; j !== r; j = L[j]) uncover(C[j]);
      chosen.pop();
      if (solutions.length >= 2 || gaveUp) break;
    }
    uncover(col);
  };
  search();

  // Giving up stops before a second solution is found, so the answer is open.
  if (gaveUp) return { status: 'gave-up', count: solutions.length, solution: solutions[0] || null, nodes };
  return { status: ['none', 'unique', 'multiple'][solutions.length], solution: solutions[0] || null, count: solutions.length, nodes };
}
