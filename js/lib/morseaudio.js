// Morse from sound (F-015): finds the tone, follows how loud it is in 5 ms steps,
// turns the on/off pattern into dots, dashes and gaps with timing learnt from the
// sound itself (any speed), and decodes the letters with morse.js.
// Works on a whole file or piece by piece from the microphone. No DOM, no Web Audio.

import { decodeMorse } from './morse.js';
import { dominantFrequency, goertzel } from './spectrum.js';

export const BLOCK = 0.005; // seconds per envelope step
const MAX_ENVELOPE = Math.round(180 / BLOCK); // the listener remembers the last 3 minutes

/** Follows the level of one frequency, piece by piece: push(samples) → new levels. */
export function createEnvelope(sampleRate, freq, block = BLOCK) {
  const hop = Math.max(1, Math.round(sampleRate * block));
  const win = hop * 2; // 10 ms window: about 100 Hz wide, fine for a whistle or a radio tone
  let buf = new Float32Array(0);
  return {
    hop,
    push(samples) {
      const joined = new Float32Array(buf.length + samples.length);
      joined.set(buf);
      joined.set(samples, buf.length);
      const out = [];
      let at = 0;
      for (; at + win <= joined.length; at += hop) {
        out.push((2 * Math.sqrt(Math.max(0, goertzel(joined, at, win, freq, sampleRate)))) / win);
      }
      buf = joined.slice(at);
      return out;
    },
  };
}

/** The level of `freq` in 5 ms steps over a whole sound. */
export function toneEnvelope(samples, sampleRate, freq, block = BLOCK) {
  return createEnvelope(sampleRate, freq, block).push(samples);
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];

/**
 * Split durations in two groups (short/long) on a log scale; returns the split value or null.
 * Tries every split point with running sums, so it stays fast for long recordings.
 */
function splitTwo(values) {
  if (values.length < 2) return null;
  const logs = Float64Array.from(values, Math.log).sort();
  const n = logs.length;
  let all = 0;
  let allSq = 0;
  for (const x of logs) { all += x; allSq += x * x; }
  let sum = 0;
  let sq = 0;
  let best = null;
  for (let i = 1; i < n; i += 1) {
    sum += logs[i - 1];
    sq += logs[i - 1] ** 2;
    const nb = n - i;
    const ma = sum / i;
    const mb = (all - sum) / nb;
    // Sum of squared distances from the mean, for each group: Σx² − (Σx)²/n.
    const cost = (sq - (sum * sum) / i) + ((allSq - sq) - ((all - sum) ** 2) / nb);
    if (!best || cost < best.cost) best = { cost, ma, mb };
  }
  // Two real groups only when the long ones are clearly longer (a dash is 3 dots).
  return best && best.mb - best.ma > Math.log(1.8) ? { short: Math.exp(best.ma), long: Math.exp(best.mb) } : null;
}

/**
 * Dots, dashes and text from a level envelope. Returns
 * { morse, text, unit (seconds per dot), wpm, error } – error is 'quiet' when no clear tone.
 */
export function decodeEnvelope(env, block = BLOCK) {
  const empty = { morse: '', text: '', unit: 0, wpm: 0, error: '' };
  if (env.length < 8) return { ...empty, error: 'short' };
  const sorted = Float32Array.from(env).sort();
  const lo = percentile(sorted, 0.1);
  const hi = percentile(sorted, 0.95);
  if (hi < 1e-3 || hi < lo * 3) return { ...empty, error: 'quiet' };
  const on = lo + 0.5 * (hi - lo);
  const off = lo + 0.3 * (hi - lo);
  // On/off runs with a little hysteresis, so a wobbling level does not split a dash.
  let runs = [];
  let state = false;
  for (const x of env) {
    const next = state ? x > off : x > on;
    if (runs.length && next === state) runs[runs.length - 1].n += 1;
    else runs.push({ on: next, n: 1 });
    state = next;
  }
  // Merge blips of one step into their neighbours (one pass, no splicing).
  const merged = runs.length ? [runs[0]] : [];
  let i = 1;
  while (i < runs.length - 1) {
    if (runs[i].n < 2) { merged[merged.length - 1].n += runs[i].n + runs[i + 1].n; i += 2; } else { merged.push(runs[i]); i += 1; }
  }
  for (; i < runs.length; i += 1) merged.push(runs[i]);
  runs = merged;
  while (runs.length && !runs[0].on) runs.shift();
  while (runs.length && !runs[runs.length - 1].on) runs.pop();
  const marks = runs.filter((r) => r.on).map((r) => r.n);
  const gaps = runs.filter((r) => !r.on).map((r) => r.n);
  if (!marks.length) return { ...empty, error: 'quiet' };

  let unit;
  let dashFrom;
  const two = splitTwo(marks);
  if (two) {
    unit = two.short;
    dashFrom = Math.sqrt(two.short * two.long);
  } else {
    // Only one kind of mark: compare with the shortest gaps (a gap inside a letter is one dot long).
    const g = [...gaps].sort((a, b) => a - b);
    const gapUnit = g.length ? percentile(g, 0.2) : 0;
    const mean = marks.reduce((s, x) => s + x, 0) / marks.length;
    if (gapUnit && mean > 2 * gapUnit) { unit = gapUnit; dashFrom = 2 * gapUnit; } else { unit = mean; dashFrom = 2 * mean; }
  }
  let morse = '';
  for (const r of runs) {
    if (r.on) morse += r.n >= dashFrom ? '-' : '.';
    else if (r.n >= 5 * unit) morse += ' / ';
    else if (r.n >= 2 * unit) morse += ' ';
  }
  const seconds = unit * block;
  return { morse, text: decodeMorse(morse), unit: seconds, wpm: seconds ? Math.round(1.2 / seconds) : 0, error: '' };
}

/** Morse from a whole sound: finds the tone itself unless freq is given. */
export function decodeMorseAudio(samples, sampleRate, { freq = 0 } = {}) {
  const tone = freq ? { freq, strength: Infinity } : dominantFrequency(samples, sampleRate, { minHz: 200, maxHz: 3500 });
  const r = decodeEnvelope(toneEnvelope(samples, sampleRate, tone.freq));
  return { ...r, freq: tone.freq };
}

/**
 * Listens piece by piece (microphone). Finds and locks onto the tone (or uses freq),
 * keeps the levels of the last 3 minutes and decodes them all again on result(),
 * so the timing keeps adapting as more sound arrives.
 */
export function createMorseListener(sampleRate, { freq = 0 } = {}) {
  const keep = Math.round(sampleRate * 2);
  let recent = new Float32Array(0); // the last 2 s of sound, to find the tone
  let sinceCheck = 0;
  let locked = freq || 0;
  let tracker = locked ? createEnvelope(sampleRate, locked) : null;
  let env = [];
  const append = (vals) => {
    env.push(...vals);
    if (env.length > MAX_ENVELOPE) env = env.slice(env.length - MAX_ENVELOPE);
  };
  return {
    get freq() { return locked; },
    push(samples) {
      if (samples.length >= keep) recent = samples.slice(samples.length - keep);
      else {
        const n = Math.min(keep, recent.length + samples.length);
        const joined = new Float32Array(n);
        const fromRecent = n - samples.length;
        joined.set(recent.subarray(recent.length - fromRecent));
        joined.set(samples, fromRecent);
        recent = joined;
      }
      if (tracker) append(tracker.push(samples));
      sinceCheck += samples.length;
      if (!freq && sinceCheck >= sampleRate / 2 && recent.length >= sampleRate / 2) {
        sinceCheck = 0;
        const t = dominantFrequency(recent, sampleRate, { minHz: 200, maxHz: 3500, size: 2048 });
        if (t.strength > 8 && (!locked || Math.abs(t.freq - locked) > 40)) {
          // A new tone: start again from the sound just heard.
          locked = t.freq;
          tracker = createEnvelope(sampleRate, locked);
          env = [];
          append(tracker.push(recent));
        }
      }
    },
    result() {
      if (!locked) return { morse: '', text: '', unit: 0, wpm: 0, freq: 0, error: 'listening' };
      return { ...decodeEnvelope(env), freq: locked };
    },
    reset() { env = []; recent = new Float32Array(0); sinceCheck = 0; if (!freq) { locked = 0; tracker = null; } else tracker = createEnvelope(sampleRate, freq); },
  };
}
