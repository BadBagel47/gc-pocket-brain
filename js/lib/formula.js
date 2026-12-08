// Coordinate formulas for multis and mysteries:
//   N 59° 51.(A+B)(C)(D-2) E 017° 38.(E)(F)(A)
//   N 59° 5A.BCD E 017° 3E.[A+C][D-1]0
// Variables are single letters (case does not matter). Expressions go in ( ) or [ ].
// Inside an expression, * × · x and : / are multiply and divide.

import { parseCoordinate, formatDMM } from './coords.js';
import { t, t as tr } from '../i18n.js';

// ---------- Expression evaluation (no eval) ----------

function tokenize(expr) {
  const tokens = [];
  const s = String(expr);
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (/\d/.test(ch)) {
      let j = i;
      while (j < s.length && /[\d.]/.test(s[j])) j += 1;
      tokens.push({ t: 'num', v: parseFloat(s.slice(i, j)) });
      i = j; continue;
    }
    if ('+-−–'.includes(ch)) { tokens.push({ t: 'op', v: ch === '+' ? '+' : '-' }); i += 1; continue; }
    if ('*×·'.includes(ch)) { tokens.push({ t: 'op', v: '*' }); i += 1; continue; }
    if ('/:÷'.includes(ch)) { tokens.push({ t: 'op', v: '/' }); i += 1; continue; }
    if ('^'.includes(ch)) { tokens.push({ t: 'op', v: '^' }); i += 1; continue; }
    if ('([{'.includes(ch)) { tokens.push({ t: '(' }); i += 1; continue; }
    if (')]}'.includes(ch)) { tokens.push({ t: ')' }); i += 1; continue; }
    if (/[a-zåäö]/i.test(ch)) {
      // A lowercase x between two operands means multiply.
      const prev = tokens[tokens.length - 1];
      const next = s.slice(i + 1).trimStart()[0];
      if (ch === 'x' && prev && (prev.t === 'num' || prev.t === 'var' || prev.t === ')') && next && /[\dA-Za-z(\[]/.test(next)) {
        tokens.push({ t: 'op', v: '*' }); i += 1; continue;
      }
      tokens.push({ t: 'var', v: ch.toUpperCase() }); i += 1; continue;
    }
    throw new Error(`Unexpected "${ch}"`);
  }
  // Implicit multiplication: "2A" or "(A)(B)" inside one expression.
  const out = [];
  for (const tok of tokens) {
    const prev = out[out.length - 1];
    if (prev && (prev.t === 'num' || prev.t === 'var' || prev.t === ')') && (tok.t === 'var' || tok.t === '(' || (tok.t === 'num' && prev.t !== 'num'))) {
      out.push({ t: 'op', v: '*' });
    }
    out.push(tok);
  }
  return out;
}

/** Evaluate an expression with variable values. Throws on missing values or syntax errors. */
export function evaluate(expr, values = {}) {
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];
  function primary() {
    const tok = take();
    if (!tok) throw new Error('Expression ends too early');
    if (tok.t === 'num') return tok.v;
    if (tok.t === 'var') {
      if (!(tok.v in values) || values[tok.v] === '' || values[tok.v] == null) {
        const err = new Error(t('{v} has no value', { v: tok.v })); err.missing = tok.v; throw err;
      }
      return Number(values[tok.v]);
    }
    if (tok.t === '(') {
      const v = sum();
      if (!peek() || peek().t !== ')') throw new Error('Missing closing bracket');
      take();
      return v;
    }
    throw new Error('Unexpected symbol');
  }
  // Power binds tighter than a leading minus and is right-associative: -A^2 = -(A^2), 2^3^2 = 2^9.
  function power() {
    const base = primary();
    if (peek() && peek().t === 'op' && peek().v === '^') { take(); return base ** unary(); }
    return base;
  }
  function unary() {
    if (peek() && peek().t === 'op' && (peek().v === '-' || peek().v === '+')) {
      const op = take().v;
      const v = unary();
      return op === '-' ? -v : v;
    }
    return power();
  }
  function product() {
    let v = unary();
    while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) {
      const op = take().v;
      const r = unary();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = take().v;
      const r = product();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  const result = sum();
  if (pos !== tokens.length) throw new Error('Unexpected symbol');
  return result;
}

/** Variables used in an expression or template, in order of first use. */
export function variablesIn(text) {
  const seen = [];
  for (const tok of tokenizeTemplate(text)) {
    const vars = tok.t === 'var' ? [tok.v] : tok.t === 'expr' ? tokenize(tok.v).filter((t) => t.t === 'var').map((t) => t.v) : [];
    for (const v of vars) if (!seen.includes(v)) seen.push(v);
  }
  return seen;
}

// ---------- Templates ----------

/** Split one half of a formula ("59° 51.(A+B)C") into literal text, variables and expressions. */
function tokenizeTemplate(text) {
  const out = [];
  const s = String(text);
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      let depth = 0; let j = i;
      for (; j < s.length; j += 1) {
        if ('([{'.includes(s[j])) depth += 1;
        if (')]}'.includes(s[j])) { depth -= 1; if (depth === 0) break; }
      }
      if (depth !== 0) throw new Error('A bracket is not closed');
      out.push({ t: 'expr', v: s.slice(i + 1, j), raw: s.slice(i, j + 1) });
      i = j + 1; continue;
    }
    if (/[a-zåäö]/i.test(ch)) { out.push({ t: 'var', v: ch.toUpperCase(), raw: ch }); i += 1; continue; }
    out.push({ t: 'lit', v: ch, raw: ch }); i += 1;
  }
  return out;
}

/**
 * Split a formula into its latitude and longitude halves.
 * Returns { latHemi, lat, lonHemi, lon } or throws.
 */
export function splitFormula(formula) {
  const s = String(formula).trim().replace(/\s+/g, ' ');
  const start = s.match(/^([NSns])\s*/);
  if (!start) throw new Error('A formula starts with N or S');
  const rest = s.slice(start[0].length);
  // Candidates for the E/W letter: standalone (after a space or comma, outside brackets).
  let depth = 0;
  const candidates = [];
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if ('([{'.includes(ch)) depth += 1;
    else if (')]}'.includes(ch)) depth -= 1;
    else if (depth === 0 && /[EeWwÖöOo]/.test(ch) && i > 0 && /[\s,;]/.test(rest[i - 1]) && /^\s*[\d([{a-zåäö]/i.test(rest.slice(i + 1))) {
      // Not a variable followed by more letters of a word.
      candidates.push(i);
    }
  }
  for (const i of candidates) {
    const lat = rest.slice(0, i).replace(/[\s,;]+$/, '');
    const lon = rest.slice(i + 1).trim();
    if (/[.,]/.test(lat) && /[.,]/.test(lon)) {
      const hemi = rest[i].toUpperCase();
      return { latHemi: start[1].toUpperCase(), lat, lonHemi: hemi === 'Ö' || hemi === 'O' ? 'E' : hemi === 'W' ? 'W' : 'E', lon };
    }
  }
  throw new Error('Could not find where the E/W part starts');
}

/** Fill one template half with values. Returns { text, steps, warnings } or throws a missing error. */
function fillTemplate(template, values) {
  const steps = [];
  const warnings = [];
  let text = '';
  for (const tok of tokenizeTemplate(template)) {
    if (tok.t === 'lit') { text += tok.v; continue; }
    if (tok.t === 'var') {
      if (!(tok.v in values) || values[tok.v] === '' || values[tok.v] == null) {
        const err = new Error(t('{v} has no value', { v: tok.v })); err.missing = tok.v; throw err;
      }
      const v = String(values[tok.v]);
      text += v;
      if (v.length > 1) warnings.push(t('{v} = {value} gives {n} digits where a letter stands for one digit.', { v: tok.v, value: v, n: v.length }));
      continue;
    }
    const value = evaluate(tok.v, values);
    const vars = variablesIn(tok.raw);
    const filled = tok.v.replace(/[a-zåäö]/gi, (ch) => (vars.includes(ch.toUpperCase()) && !/^x$/.test(ch) ? String(values[ch.toUpperCase()]) : ch));
    let shown = Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
    if (!Number.isInteger(value)) warnings.push(t('{expr} = {value} is not a whole number.', { expr: tok.raw, value: shown }));
    if (value < 0) warnings.push(t('{expr} = {value} is negative.', { expr: tok.raw, value: shown }));
    if (Number.isInteger(value) && Math.abs(value) >= 10) warnings.push(t('{expr} = {value} gives two or more digits – check that this is what the formula wants.', { expr: tok.raw, value: shown }));
    if (!Number.isInteger(value)) shown = String(Math.round(value));
    steps.push(`${tok.raw} = ${filled.replace(/\s+/g, '')}${filled.replace(/\s+/g, '') === shown ? '' : ` = ${shown}`}`);
    text += shown;
  }
  return { text, steps, warnings };
}

/**
 * Compute a formula. Returns:
 *  { ok: true, coordinate, text, steps, warnings }                      – all values present
 *  { ok: false, missing: [...], candidates?: [{ values, coordinate, text }], ... }
 *  { ok: false, error }                                                  – the formula itself is wrong
 */
export function computeFormula(formula, values = {}) {
  let parts;
  try {
    parts = splitFormula(formula);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  const clean = Object.fromEntries(Object.entries(values)
    .map(([k, v]) => [k.toUpperCase(), String(v ?? '').trim().replace(',', '.')])
    .filter(([, v]) => v !== '' && !Number.isNaN(Number(v))));
  let variables;
  try {
    variables = [...new Set([...variablesIn(parts.lat), ...variablesIn(parts.lon)])];
  } catch (e) {
    return { ok: false, error: e.message };
  }
  const missing = variables.filter((v) => !(v in clean));

  if (missing.length) {
    const result = { ok: false, variables, missing };
    if (missing.length <= 2) {
      // Only clean results count: a value that breaks the shape of the coordinate is
      // not a possible point, and the same point reached twice is listed once.
      const candidates = [];
      const seen = new Set();
      const total = 10 ** missing.length;
      for (let n = 0; n < total; n += 1) {
        const trial = { ...clean };
        missing.forEach((v, i) => { trial[v] = String(Math.floor(n / 10 ** (missing.length - 1 - i)) % 10); });
        const r = computeFormula(formula, trial);
        if (!r.ok || r.invalid || r.warnings.length || seen.has(r.text)) continue;
        seen.add(r.text);
        candidates.push({ values: Object.fromEntries(missing.map((v) => [v, trial[v]])), coordinate: r.coordinate, text: r.text });
      }
      result.candidates = candidates;
    }
    return result;
  }

  try {
    const lat = fillTemplate(parts.lat, clean);
    const lon = fillTemplate(parts.lon, clean);
    const raw = `${parts.latHemi} ${lat.text} ${parts.lonHemi} ${lon.text}`.replace(/\s+/g, ' ');
    const warnings = [...lat.warnings, ...lon.warnings];
    const coordinate = parseCoordinate(raw);
    const shape = checkShape(lat.text, lon.text);
    if (shape) warnings.push(shape);
    if (!coordinate) return { ok: true, invalid: true, raw, variables, steps: [...lat.steps, ...lon.steps], warnings: [...warnings, 'The result is not a valid coordinate.'] };
    return { ok: true, coordinate, text: formatDMM(coordinate), raw, variables, steps: [...lat.steps, ...lon.steps], warnings };
  } catch (e) {
    return { ok: false, error: e.message, variables, missing: e.missing ? [e.missing] : [] };
  }
}

/** Warn when the filled-in minutes do not have three decimals ("DD° MM.MMM"). */
function checkShape(latText, lonText) {
  for (const t of [latText, lonText]) {
    const m = t.trim().match(/(\d+)[.,](\d+)$/);
    if (m && m[2].length !== 3) {
      return tr('"{text}" does not have 3 decimals in the minutes – check the formula and the values.', { text: t.trim() });
    }
  }
  return null;
}

// ---------- Reading notes ----------

// "A = 4", "A: 4", "A → 4", "A is 4", "A är 4". Word operators need spaces around them,
// so ordinary words ("där 5", "his 4") and "D/T: 2" are not read as values.
const ASSIGN = /(^|[^\p{L}/])([A-Za-zÅÄÖåäö])(?:\s*(?:=|:|→|->)\s*|\s+(?:is|är|blir|equals)\s+)(-?\d+(?:[.,]\d+)?)(?![\d.,]*\p{L})/gu;
const ASSIGN_START = /(^|[\s,;.])[A-Za-zÅÄÖåäö]\s*(?:=|:)\s*-?\d/;

/**
 * Find a formula and values in free text. Returns
 * { formula, values, found: [{ start, end, kind: 'formula'|'value', text }] }.
 */
export function readNotes(text) {
  const s = String(text);
  const found = [];
  let formula = null;

  // The formula: from a standalone N/S, trimmed from the end until it computes.
  const starts = [...s.matchAll(/(^|[\s>:])([NSns])\s*\d/g)];
  for (const m of starts) {
    const begin = m.index + m[1].length;
    const lineEnd = s.indexOf('\n', begin);
    let candidate = s.slice(begin, lineEnd === -1 ? s.length : lineEnd);
    // The E/W half is often on the next line.
    if (lineEnd !== -1 && !/\s[EeWwÖö]\s*[\d([{]/.test(candidate)) {
      const next = s.slice(lineEnd + 1).match(/^[ \t]*([EeWwÖö]\s*[\d([{][^\n]*)/);
      if (next) candidate = `${candidate.trimEnd()} ${next[1]}`;
    }
    // Values written after the formula on the same line are not part of it.
    const assign = candidate.search(ASSIGN_START);
    if (assign > 0) candidate = candidate.slice(0, assign);
    candidate = candidate.slice(0, 300);
    // Cut where ordinary words start. With upper-case variables, any run of two
    // lower-case letters is a word; with lower-case variables, only longer words.
    const upperVars = /[A-DF-MO-RT-VX-ZÅÄÖ]/.test(candidate.slice(1));
    const word = candidate.search(upperVars ? /[a-zåäö]{2,}/ : /(?=[a-zåäö]{4,})(?=[a-zåäö]*[aeiouyåäö])[a-zåäö]+/);
    if (word > 0) candidate = candidate.slice(0, word);
    let tokens = candidate.trimEnd().split(/(\s+)/);
    while (tokens.length) {
      const attempt = tokens.join('').trim().replace(/[,;]$/, '');
      try {
        const parts = splitFormula(attempt);
        if (variablesIn(parts.lat).length + variablesIn(parts.lon).length > 0) {
          formula = attempt.replace(/\s+/g, ' ');
          const sameLine = s.slice(begin, begin + attempt.length) === attempt;
          found.push({ start: begin, end: sameLine ? begin + attempt.length : (lineEnd === -1 ? s.length : lineEnd), kind: 'formula', text: attempt });
          break;
        }
      } catch { /* try shorter */ }
      tokens = tokens.slice(0, -1);
    }
    if (formula) break;
  }

  const values = {};
  for (const m of s.matchAll(ASSIGN)) {
    const start = m.index + m[1].length;
    const end = m.index + m[0].length;
    if (found.some((f) => f.kind === 'formula' && start < f.end && end > f.start)) continue;
    values[m[2].toUpperCase()] = m[3].replace(',', '.');
    found.push({ start, end, kind: 'value', text: s.slice(start, end) });
  }
  found.sort((a, b) => a.start - b.start);
  return { formula, values, found };
}
