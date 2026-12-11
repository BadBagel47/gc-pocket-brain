// DTMF tones (F-015): the two-tone sounds of a phone keypad. Decodes them from sound
// with Goertzel filters (from a file or, piece by piece, from the microphone) and
// makes the tones for typed keys. No DOM, no Web Audio.

import { goertzel } from './spectrum.js';

export const DTMF_LOW = [697, 770, 852, 941];
export const DTMF_HIGH = [1209, 1336, 1477, 1633];
export const DTMF_KEYS = ['123A', '456B', '789C', '*0#D'];

/** The two frequencies of a key, or null. */
export function dtmfFrequencies(key) {
  const k = String(key).toUpperCase();
  for (let r = 0; r < 4; r += 1) {
    const c = DTMF_KEYS[r].indexOf(k);
    if (c >= 0) return [DTMF_LOW[r], DTMF_HIGH[c]];
  }
  return null;
}

/** Samples of one key's tone (with short fades so it does not click). */
export function dtmfTone(key, sampleRate, seconds = 0.12, amplitude = 0.7) {
  const f = dtmfFrequencies(key);
  const n = Math.round(sampleRate * seconds);
  const out = new Float32Array(n);
  if (!f) return out;
  const fade = Math.min(n / 2, Math.round(sampleRate * 0.004));
  for (let i = 0; i < n; i += 1) {
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = (amplitude / 2) * env * (Math.sin((2 * Math.PI * f[0] * i) / sampleRate) + Math.sin((2 * Math.PI * f[1] * i) / sampleRate));
  }
  return out;
}

/** Samples for a row of keys; characters that are not keys become pauses. */
export function dtmfSequence(keys, sampleRate, { tone = 0.12, gap = 0.08 } = {}) {
  const parts = [];
  for (const ch of String(keys).toUpperCase()) {
    if (dtmfFrequencies(ch)) parts.push(dtmfTone(ch, sampleRate, tone));
    else if (!/\s/.test(ch) || parts.length) parts.push(new Float32Array(Math.round(sampleRate * tone)));
    parts.push(new Float32Array(Math.round(sampleRate * gap)));
  }
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const PITCH_STEPS = [0.985, 1, 1.015];

/** Which key (if any) one block of samples holds. */
export function detectBlock(samples, start, length, sampleRate) {
  let energy = 0;
  for (let i = 0; i < length; i += 1) energy += (samples[start + i] || 0) ** 2;
  if (energy / length < 1e-6) return null; // silence (below about -60 dB)
  // ITU-T Q.24 asks receivers to accept tones up to 1.5 % off pitch. One filter per tone
  // loses most of a tone that far off (the filter is only about 40 Hz wide), so each tone
  // is also measured 1.5 % below and above and the strongest of the three counts.
  const power = (f) => Math.max(...PITCH_STEPS.map((k) => goertzel(samples, start, length, f * k, sampleRate)));
  const low = DTMF_LOW.map(power);
  const high = DTMF_HIGH.map(power);
  const best = (arr) => arr.reduce((b, v, i) => (v > arr[b] ? i : b), 0);
  const li = best(low);
  const hi = best(high);
  const pl = low[li];
  const ph = high[hi];
  // A pure tone of amplitude A gives power (A·N/2)² and energy A²·N/2: compare like with like.
  const share = (pl + ph) / ((energy * length) / 2);
  if (share < 0.55) return null;
  if (ph > pl * 6.3 || pl > ph * 6.3) return null; // more than 8 dB "twist": not a key
  for (let i = 0; i < 4; i += 1) {
    if (i !== li && low[i] * 6 > pl) return null;
    if (i !== hi && high[i] * 6 > ph) return null;
  }
  return DTMF_KEYS[li][hi];
}

/**
 * A detector that takes sound piece by piece (e.g. from the microphone).
 * push(samples) returns the keys that started in this piece: [{ key, time }]
 * (time in seconds from the start). A key counts after two blocks in a row
 * (about 32 ms) and a repeat of the same key needs a pause in between.
 */
export function createDtmfDetector(sampleRate) {
  const size = Math.round(sampleRate * 0.0256); // 25.6 ms, like the classic 205 samples at 8 kHz
  const hop = Math.max(1, Math.round(size / 4));
  let buf = new Float32Array(0);
  let offset = 0; // samples dropped from the front of buf
  let current = null;
  let candidate = null;
  let candidateRun = 0;
  let nullRun = 0;
  let pos = 0; // next block start, in samples since the beginning
  return {
    push(samples) {
      const joined = new Float32Array(buf.length + samples.length);
      joined.set(buf);
      joined.set(samples, buf.length);
      buf = joined;
      const found = [];
      while (pos + size <= offset + buf.length) {
        const key = detectBlock(buf, pos - offset, size, sampleRate);
        if (key === null) {
          nullRun += 1;
          candidate = null; candidateRun = 0;
          if (nullRun >= 2) current = null;
        } else {
          nullRun = 0;
          if (key === candidate) candidateRun += 1; else { candidate = key; candidateRun = 1; }
          if (candidateRun >= 2 && key !== current) {
            current = key;
            found.push({ key, time: (pos - hop) / sampleRate });
          }
        }
        pos += hop;
      }
      // Keep only what the next block needs.
      const drop = Math.min(pos - offset, buf.length);
      if (drop > 0) { buf = buf.slice(drop); offset += drop; }
      return found;
    },
  };
}

/** All keys in a sound. Returns { keys: '0123…', events: [{ key, time }] }. */
export function decodeDtmf(samples, sampleRate) {
  const det = createDtmfDetector(sampleRate);
  const events = [];
  const chunk = 8192;
  for (let i = 0; i < samples.length; i += chunk) events.push(...det.push(samples.subarray(i, i + chunk)));
  return { keys: events.map((e) => e.key).join(''), events };
}
