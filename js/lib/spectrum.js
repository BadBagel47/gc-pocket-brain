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

// ---------- Length of a sound file without decoding it ----------

const MP3_BITRATES = {
  // [MPEG-1 layer I, II, III, MPEG-2/2.5 layer I, MPEG-2/2.5 layer II and III] in kbit/s
  1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  4: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  5: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

const tag4 = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const indexOfTag = (b, tag, from = 0) => {
  for (let i = from; i + 4 <= b.length; i += 1) if (b[i] === tag.charCodeAt(0) && tag4(b, i) === tag) return i;
  return -1;
};
const lastIndexOfTag = (b, tag) => {
  for (let i = b.length - 4; i >= 0; i -= 1) if (b[i] === tag.charCodeAt(0) && tag4(b, i) === tag) return i;
  return -1;
};

function wavSeconds(b, size) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let byteRate = 0;
  for (let i = 12; i + 8 <= b.length;) {
    const id = tag4(b, i);
    const len = v.getUint32(i + 4, true);
    if (id === 'fmt ' && i + 20 <= b.length) byteRate = v.getUint32(i + 16, true);
    if (id === 'data') {
      if (!byteRate) return NaN;
      const data = len && len !== 0xFFFFFFFF ? Math.min(len, size - i - 8) : size - i - 8;
      return data / byteRate;
    }
    i += 8 + len + (len & 1);
  }
  return NaN;
}

function mp3Seconds(b, size) {
  let i = 0;
  if (tag4(b, 0).startsWith('ID3') && b.length >= 10) i = 10 + ((b[6] & 0x7F) << 21 | (b[7] & 0x7F) << 14 | (b[8] & 0x7F) << 7 | (b[9] & 0x7F));
  if (i + 4 > b.length) return NaN;
  for (; i + 4 <= b.length; i += 1) {
    if (b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) continue;
    const version = (b[i + 1] >> 3) & 3; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
    const layer = 4 - ((b[i + 1] >> 1) & 3); // 1, 2 or 3
    const brIndex = b[i + 2] >> 4;
    const srIndex = (b[i + 2] >> 2) & 3;
    if (version === 1 || layer === 4 || brIndex === 0 || brIndex === 15 || srIndex === 3) continue;
    const table = version === 3 ? layer : layer === 1 ? 4 : 5;
    const kbps = MP3_BITRATES[table][brIndex];
    const rate = MP3_RATES[version][srIndex];
    const perFrame = layer === 1 ? 384 : layer === 3 && version !== 3 ? 576 : 1152;
    // A Xing/Info or VBRI header in the first frame gives the number of frames (VBR files).
    const xing = Math.max(indexOfTag(b.subarray(i, i + 200), 'Xing'), indexOfTag(b.subarray(i, i + 200), 'Info'));
    if (xing >= 0 && i + xing + 12 <= b.length && (b[i + xing + 7] & 1)) {
      const at = i + xing + 8;
      const frames = ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
      if (frames) return (frames * perFrame) / rate;
    }
    const vbri = indexOfTag(b.subarray(i, i + 200), 'VBRI');
    if (vbri >= 0 && i + vbri + 18 <= b.length) {
      const at = i + vbri + 14;
      const frames = ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
      if (frames) return (frames * perFrame) / rate;
    }
    return ((size - i) * 8) / (kbps * 1000);
  }
  return NaN;
}

function flacSeconds(b) {
  // STREAMINFO is the first metadata block: sample rate (20 bits) and total samples (36 bits).
  if (b.length < 26) return NaN;
  const p = 8;
  const rate = (b[p + 10] << 12) | (b[p + 11] << 4) | (b[p + 12] >> 4);
  const total = (b[p + 13] & 0x0F) * 2 ** 32 + (((b[p + 14] << 24) | (b[p + 15] << 16) | (b[p + 16] << 8) | b[p + 17]) >>> 0);
  return rate && total ? total / rate : NaN;
}

function oggSeconds(head, tail) {
  // The last page's granule position counts samples; Opus always counts at 48 kHz.
  let rate = 0;
  const vorbis = indexOfTag(head, 'vorb');
  if (indexOfTag(head, 'Opus') >= 0) rate = 48000;
  else if (vorbis > 0 && head[vorbis - 1] === 1 && vorbis + 15 <= head.length) {
    rate = new DataView(head.buffer, head.byteOffset).getUint32(vorbis + 11, true);
  }
  const last = lastIndexOfTag(tail, 'OggS');
  if (!rate || last < 0 || last + 14 > tail.length) return NaN;
  const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const granule = v.getUint32(last + 6, true) + v.getUint32(last + 10, true) * 2 ** 32;
  return granule / rate;
}

function mp4Seconds(head, tail) {
  // The movie header (mvhd) holds a time scale and the duration in that scale.
  for (const b of [head, tail]) {
    const at = indexOfTag(b, 'mvhd');
    if (at < 0) continue;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const version = b[at + 4];
    if (at + (version === 1 ? 36 : 24) > b.length) continue;
    const scale = version === 1 ? v.getUint32(at + 24) : v.getUint32(at + 16);
    const duration = version === 1 ? v.getUint32(at + 28) * 2 ** 32 + v.getUint32(at + 32) : v.getUint32(at + 20);
    if (scale) return duration / scale;
  }
  return NaN;
}

/**
 * The length in seconds of a sound file from its first and last bytes (64 kB each is
 * plenty) and its size, without decoding: WAV, MP3, FLAC, Ogg (Vorbis, Opus) and
 * MP4/M4A. NaN when the format is not known or the header cannot be read.
 */
export function soundFileSeconds(head, tail, size) {
  try {
    const id = tag4(head, 0);
    if (id === 'RIFF' && tag4(head, 8) === 'WAVE') return wavSeconds(head, size);
    if (id === 'fLaC') return flacSeconds(head);
    if (id === 'OggS') return oggSeconds(head, tail);
    if (tag4(head, 4) === 'ftyp') return mp4Seconds(head, tail);
    if (id.startsWith('ID3') || (head[0] === 0xFF && (head[1] & 0xE0) === 0xE0)) return mp3Seconds(head, size);
  } catch {
    // A damaged header: unknown length.
  }
  return NaN;
}
