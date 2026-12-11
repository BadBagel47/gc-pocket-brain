// Frequency analysis for the audio tools (F-015): a radix-2 FFT, the spectrogram of a
// sound (text and pictures are sometimes drawn into one), the strongest tone of a
// sound and the Goertzel filter for single frequencies. No DOM, no Web Audio.

/** In-place FFT of re/im (Float32Array or Float64Array, length a power of two). */
export function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new Error('FFT size must be a power of two');
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k += 1) {
        const a = i + k;
        const b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Hann window of length n. */
export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i += 1) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** Magnitudes (0 … n/2) of one windowed frame starting at `start`. */
export function magnitudes(samples, start, size, window = hann(size)) {
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  for (let i = 0; i < size; i += 1) re[i] = (samples[start + i] || 0) * window[i];
  fft(re, im);
  const out = new Float32Array(size / 2 + 1);
  for (let k = 0; k <= size / 2; k += 1) out[k] = Math.hypot(re[k], im[k]);
  return out;
}

/** Mix the channels of a sound to one (average). */
export function mixDown(channels) {
  if (channels.length === 1) return channels[0];
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i += 1) out[i] += c[i] / channels.length;
  return out;
}

/**
 * Spectrogram as bytes: frames × bins, each 0 (quiet, at floorDb or lower) … 255 (loudest).
 * Returns { data: Uint8Array, frames, bins, size, hop, sampleRate, maxDb }.
 * hop is raised for long sounds so data stays under maxCells.
 * Work can be split: pass onProgress, and it yields with await between slices.
 */
export async function spectrogram(samples, sampleRate, { size = 1024, hop = 0, floorDb = -90, maxCells = 24e6, yieldEvery = 400, onProgress = null } = {}) {
  const bins = size / 2;
  let step = hop || size / 4;
  while (Math.ceil(samples.length / step) * bins > maxCells) step *= 2;
  const frames = Math.max(1, Math.ceil((samples.length - size) / step) + 1);
  const data = new Uint8Array(frames * bins);
  const window = hann(size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  // A full-scale sine with this window gives a peak of about size/4.
  const ref = size / 4;
  const range = -floorDb;
  let maxDb = -Infinity;
  for (let f = 0; f < frames; f += 1) {
    const start = f * step;
    for (let i = 0; i < size; i += 1) { re[i] = (samples[start + i] || 0) * window[i]; im[i] = 0; }
    fft(re, im);
    const row = f * bins;
    for (let k = 0; k < bins; k += 1) {
      const mag = Math.hypot(re[k], im[k]) / ref;
      const db = 20 * Math.log10(mag + 1e-12);
      if (db > maxDb) maxDb = db;
      const v = ((db - floorDb) / range) * 255;
      data[row + k] = v <= 0 ? 0 : v >= 255 ? 255 : v;
    }
    if (onProgress && f % yieldEvery === yieldEvery - 1) {
      onProgress(f / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { data, frames, bins, size, hop: step, sampleRate, maxDb };
}

/** The frequency (Hz) of bin k. */
export const binFrequency = (k, size, sampleRate) => (k * sampleRate) / size;

/**
 * The strongest steady tone between minHz and maxHz, from the average spectrum.
 * Returns { freq, strength } where strength is the peak over the median level.
 */
export function dominantFrequency(samples, sampleRate, { minHz = 200, maxHz = 4000, size = 4096, maxFrames = 400 } = {}) {
  const n = Math.min(size, 1 << Math.floor(Math.log2(Math.max(2, samples.length))));
  const window = hann(n);
  const sum = new Float32Array(n / 2 + 1);
  const count = Math.max(1, Math.floor(samples.length / n));
  const stride = Math.max(1, Math.floor(count / maxFrames));
  for (let f = 0; f < count; f += stride) {
    const m = magnitudes(samples, f * n, n, window);
    for (let k = 0; k < m.length; k += 1) sum[k] += m[k];
  }
  const lo = Math.max(1, Math.floor((minHz * n) / sampleRate));
  const hi = Math.min(n / 2 - 1, Math.ceil((maxHz * n) / sampleRate));
  let best = lo;
  for (let k = lo; k <= hi; k += 1) if (sum[k] > sum[best]) best = k;
  // Parabolic interpolation between neighbouring bins for a finer frequency.
  const a = sum[best - 1]; const b = sum[best]; const c = sum[best + 1];
  const shift = a - 2 * b + c ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  const sorted = Array.from(sum.subarray(lo, hi + 1)).sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)] || 1e-12;
  return { freq: ((best + shift) * sampleRate) / n, strength: b / (median || 1e-12) };
}

/** Goertzel: the power of one frequency in samples[start … start+length). */
export function goertzel(samples, start, length, freq, sampleRate) {
  const w = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < length; i += 1) {
    const s = (samples[start + i] || 0) + coeff * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2;
}
