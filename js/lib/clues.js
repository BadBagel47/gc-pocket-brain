// Search a listing for hidden clues (F-036): pieces of the description, hint, hidden
// text, page-source comments and waypoint notes that look coded. Runs only when the
// user taps the button, entirely on the device. No answers are returned: only what a
// piece looks like and which method fits best, so the spoiler guard still decides.

import { solve, describeInput } from './solver.js';
import { scoreText } from './language.js';

const MAX_PIECES = 40;
const MAX_PIECE = 600;

// Runs inside a longer line that are worth checking on their own.
const RUNS = [
  /(?:[.\-·–]{1,7}[ /|]+){3,}[.\-·–]{1,7}/g, // Morse
  /\b[01]{5,}(?:[\s,]+[01]{5,})*\b/g, // binary
  /\b\d{1,3}(?:[\s,.;/-]+\d{1,3}){3,}\b/g, // a series of small numbers (A=1, ASCII …)
  /\b[0-9A-F]{2}(?:\s+[0-9A-F]{2}){3,}\b/g, // hex bytes
  /\b[A-ZÅÄÖ]{2,}(?:[ ]+[A-ZÅÄÖ]{2,}){1,}\b/g, // words in capitals (often a cipher)
];

/** Candidate pieces: whole short lines, and coded-looking runs inside longer ones. */
export function piecesOf(sources) {
  const out = [];
  const seen = new Set();
  const add = (source, text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t.length < 4 || t.length > MAX_PIECE || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase());
    out.push({ source, text: t });
  };
  for (const { source, text } of sources) {
    for (const line of String(text || '').split(/\n+/)) {
      const l = line.trim();
      if (!l) continue;
      if (l.length <= 160) add(source, l);
      for (const re of RUNS) for (const m of l.matchAll(re)) if (m[0].length < l.length) add(source, m[0]);
    }
  }
  return out.slice(0, MAX_PIECES * 3);
}

/**
 * Pieces that look coded: [{ source, text, kind, method, percent }], best first.
 * kind is what the piece looks like (a chip text); method is the best fitting method's name.
 */
export function findClues(sources, { languages = ['en', 'sv'] } = {}) {
  const found = [];
  for (const piece of piecesOf(sources)) {
    const d = describeInput(piece.text);
    const special = d.kinds.some((k) => ['binary', 'morse', 'hex', 'roman'].includes(k))
      || (d.kinds.includes('numbers') && (piece.text.match(/\d+/g) || []).length >= 4);
    // Ordinary readable text is no clue.
    if (!special && d.letters && scoreText(piece.text, languages).score >= 0.45) continue;
    if (!special && d.letters < 6) continue;
    // Unreadable words in capitals are a typical cipher text, even when no simple method fits.
    const caps = /^[A-ZÅÄÖ\s]+$/.test(piece.text) && d.letters >= 8;
    const { results } = solve(piece.text, { languages, keyless: false });
    const best = results[0];
    if (!special && !caps && (!best || best.percent < 45)) continue;
    const fits = best && best.percent >= 45;
    found.push({ ...piece, kind: d.chips[0] || '', method: fits ? best.name : '', percent: fits ? best.percent : 0 });
    if (found.length >= MAX_PIECES) break;
  }
  // A piece inside a longer piece that was found too is left out.
  const kept = found.filter((a) => !found.some((b) => b !== a && b.text.length > a.text.length && b.text.includes(a.text)));
  return kept.sort((a, b) => b.percent - a.percent);
}
