// Unit tests for the image and audio tools (F-015), on synthetic data made here:
// FFT and spectrogram on pure tones, DTMF and Morse sounds, a tiny JPEG/PNG/GIF/WebP
// with metadata, pictures with hidden bits and drawn barcodes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fft, spectrogram, dominantFrequency, goertzel, mixDown, binFrequency } from '../../js/lib/spectrum.js';
import { dtmfSequence, decodeDtmf, createDtmfDetector, dtmfFrequencies } from '../../js/lib/dtmf.js';
import { decodeMorseAudio, createMorseListener, decodeEnvelope } from '../../js/lib/morseaudio.js';
import { MORSE } from '../../js/lib/morse.js';
import { readImageInfo, readTiff, describeTiff, xmpFields, parseXmpAngle, findStrings, sniffData } from '../../js/lib/exif.js';
import { channel, bitPlane, invert, levels, equalise, lsbText, applyView, VIEWS, colourMap, randomPalette } from '../../js/lib/imagefx.js';
import { readLine, readBarcodes, CODE128, CODE39, CODE39_CHARS, runLengths } from '../../js/lib/barcode.js';
import { findTool, GROUPS } from '../../js/tools/registry.js';

// ---------- helpers ----------

/** Repeatable noise. */
function noise(seed = 1) {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff - 0.5; };
}

function sine(freq, rate, seconds, amp = 0.5) {
  const n = Math.round(rate * seconds);
  return Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));
}

function addNoise(samples, level, seed = 3) {
  const r = noise(seed);
  return samples.map((x) => x + level * r());
}

/** Morse audio for a text: wpm (PARIS timing), tone frequency, optional Farnsworth-free. */
function morseAudio(text, { rate = 8000, wpm = 20, freq = 700, amp = 0.5 } = {}) {
  const unit = 1.2 / wpm;
  const parts = [];
  const tone = (units) => sine(freq, rate, units * unit, amp);
  const quiet = (units) => new Float32Array(Math.round(rate * units * unit));
  parts.push(quiet(5));
  const words = text.toUpperCase().split(' ');
  words.forEach((word, wi) => {
    [...word].forEach((ch, ci) => {
      [...MORSE[ch]].forEach((el, ei) => {
        parts.push(tone(el === '.' ? 1 : 3));
        if (ei < MORSE[ch].length - 1) parts.push(quiet(1));
      });
      if (ci < word.length - 1) parts.push(quiet(3));
    });
    if (wi < words.length - 1) parts.push(quiet(7));
  });
  parts.push(quiet(5));
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---------- FFT and spectrogram ----------

test('FFT finds a pure tone in the right bin, and an impulse is flat', () => {
  const n = 1024;
  const re = sine(1000, 8000, n / 8000, 1).slice(0, n);
  const im = new Float32Array(n);
  fft(re, im);
  let best = 0;
  for (let k = 1; k < n / 2; k += 1) if (Math.hypot(re[k], im[k]) > Math.hypot(re[best], im[best])) best = k;
  assert.equal(best, 128); // 1000 Hz / (8000 Hz / 1024)
  assert.ok(Math.abs(Math.hypot(re[128], im[128]) - n / 2) < 1);
  const r2 = new Float32Array(8); r2[0] = 1;
  const i2 = new Float32Array(8);
  fft(r2, i2);
  for (let k = 0; k < 8; k += 1) assert.ok(Math.abs(r2[k] - 1) < 1e-6 && Math.abs(i2[k]) < 1e-6);
  assert.throws(() => fft(new Float32Array(6), new Float32Array(6)));
});

test('spectrogram: a tone shows as a bright line at its frequency, silence is dark', async () => {
  const rate = 16000;
  const s = new Float32Array(rate);
  s.set(sine(3000, rate, 0.5), rate / 2); // silence, then 3 kHz
  const sp = await spectrogram(s, rate, { size: 512 });
  assert.equal(sp.bins, 256);
  const peakBin = (f) => { let b = 0; for (let k = 0; k < sp.bins; k += 1) if (sp.data[f * sp.bins + k] > sp.data[f * sp.bins + b]) b = k; return b; };
  const last = sp.frames - 3;
  assert.ok(Math.abs(binFrequency(peakBin(last), sp.size, rate) - 3000) <= rate / 512);
  assert.ok(sp.data[last * sp.bins + peakBin(last)] > 220);
  assert.equal(Math.max(...sp.data.subarray(0, sp.bins * 5)), 0);
  assert.ok(sp.maxDb > -7 && sp.maxDb < -5); // a half-scale sine is -6 dB
  // A long sound raises the hop so the data stays small.
  const long = await spectrogram(new Float32Array(rate * 60), rate, { size: 1024, maxCells: 1e6 });
  assert.ok(long.frames * long.bins <= 1e6 + long.bins && long.hop > 256);
});

test('strongest tone, Goertzel and mixing channels', () => {
  const s = addNoise(sine(732, 8000, 1, 0.3), 0.2);
  const d = dominantFrequency(s, 8000);
  assert.ok(Math.abs(d.freq - 732) < 3, `${d.freq}`);
  assert.ok(d.strength > 10);
  const t = sine(1000, 8000, 0.05, 1);
  assert.ok(goertzel(t, 0, 400, 1000, 8000) > 100 * goertzel(t, 0, 400, 1300, 8000));
  assert.deepEqual(Array.from(mixDown([Float32Array.of(1, 0), Float32Array.of(0, 1)])), [0.5, 0.5]);
});

// ---------- DTMF ----------

test('DTMF: every key decodes, at phone and CD sample rates, also with noise', () => {
  const keys = '0123456789*#ABCD';
  for (const rate of [8000, 44100, 48000]) {
    const s = dtmfSequence(keys, rate);
    assert.equal(decodeDtmf(s, rate).keys, keys, `rate ${rate}`);
    assert.equal(decodeDtmf(addNoise(s, 0.3), rate).keys, keys, `noise at ${rate}`);
  }
  assert.deepEqual(dtmfFrequencies('5'), [770, 1336]);
  assert.equal(dtmfFrequencies('x'), null);
});

test('DTMF: repeated keys need a pause, short and fast tones still count, plain tones do not', () => {
  const rate = 8000;
  assert.equal(decodeDtmf(dtmfSequence('5500 1', rate), rate).keys, '55001');
  assert.equal(decodeDtmf(dtmfSequence('9182', rate, { tone: 0.045, gap: 0.045 }), rate).keys, '9182');
  assert.equal(decodeDtmf(sine(697, rate, 1), rate).keys, '');
  assert.equal(decodeDtmf(sine(1000, rate, 1), rate).keys, '');
  assert.equal(decodeDtmf(addNoise(new Float32Array(rate), 0.5), rate).keys, '');
  // Speech-like mix of many tones is not a key either.
  const mix = sine(300, rate, 1, 0.2).map((x, i) => x + 0.2 * Math.sin(i * 0.9) + 0.2 * Math.sin(i * 0.37));
  assert.equal(decodeDtmf(mix, rate).keys, '');
});

test('DTMF: the detector takes sound in small pieces (microphone)', () => {
  const rate = 48000;
  const s = dtmfSequence('2468#', rate);
  const det = createDtmfDetector(rate);
  const got = [];
  for (let i = 0; i < s.length; i += 1024) got.push(...det.push(s.subarray(i, i + 1024)));
  assert.equal(got.map((e) => e.key).join(''), '2468#');
  assert.ok(got[1].time > got[0].time && got[0].time >= 0);
});

// ---------- Morse from audio ----------

test('Morse from audio: text at different speeds, tones and with noise', () => {
  const text = 'CQ GEOCACHE N 59 51';
  for (const [wpm, freq, level] of [[12, 600, 0], [20, 700, 0.3], [30, 900, 0.4], [18, 1500, 0.6]]) {
    const s = addNoise(morseAudio(text, { wpm, freq }), level);
    const r = decodeMorseAudio(s, 8000);
    assert.equal(r.text, text, `${wpm} wpm, ${freq} Hz, noise ${level}: ${r.morse}`);
    assert.ok(Math.abs(r.wpm - wpm) <= Math.max(2, wpm * 0.12), `wpm ${r.wpm} vs ${wpm}`);
    assert.ok(Math.abs(r.freq - freq) < 15);
  }
});

test('Morse from audio: only dots or only dashes, silence', () => {
  assert.equal(decodeMorseAudio(morseAudio('EEE IS', { wpm: 15 }), 8000).text, 'EEE IS');
  assert.equal(decodeMorseAudio(morseAudio('TMO', { wpm: 15 }), 8000).text, 'TMO');
  assert.equal(decodeMorseAudio(new Float32Array(8000), 8000).error, 'quiet');
  assert.equal(decodeEnvelope([1, 2]).error, 'short');
});

test('Morse from audio: the listener finds the tone and adapts piece by piece', () => {
  const rate = 16000;
  const s = addNoise(morseAudio('SOS GC 42', { rate, wpm: 22, freq: 800 }), 0.3);
  const l = createMorseListener(rate);
  assert.equal(l.result().error, 'listening');
  for (let i = 0; i < s.length; i += 2048) l.push(s.subarray(i, i + 2048));
  const r = l.result();
  assert.ok(Math.abs(r.freq - 800) < 20);
  assert.equal(r.text, 'SOS GC 42');
  l.reset();
  assert.equal(l.result().error, 'listening');
  const fixed = createMorseListener(rate, { freq: 800 });
  for (let i = 0; i < s.length; i += 4096) fixed.push(s.subarray(i, i + 4096));
  assert.equal(fixed.result().text, 'SOS GC 42');
});

// ---------- Picture information ----------

const enc = new TextEncoder();

/** A TIFF block (as in EXIF) from IFD entry lists [tag, type, value]. */
function buildTiff(le, ifd0, exif = [], gps = []) {
  const TYPE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
  const bytesOf = ([, type, v]) => {
    if (type === 2) return [...enc.encode(v), 0];
    if (type === 1 || type === 7) return [...v];
    const out = [];
    const dv = new DataView(new ArrayBuffer(8));
    for (const x of v) {
      if (type === 3) { dv.setUint16(0, x, le); out.push(...new Uint8Array(dv.buffer, 0, 2)); }
      if (type === 4) { dv.setUint32(0, x, le); out.push(...new Uint8Array(dv.buffer, 0, 4)); }
      if (type === 5) { dv.setUint32(0, x[0], le); dv.setUint32(4, x[1], le); out.push(...new Uint8Array(dv.buffer, 0, 8)); }
    }
    return out;
  };
  const size = (entries) => 6 + 12 * entries.length + entries.reduce((n, e) => { const b = bytesOf(e).length; return n + (b > 4 ? b + (b & 1) : 0); }, 0);
  const first = [...ifd0];
  if (exif.length) first.push([0x8769, 4, [0]]);
  if (gps.length) first.push([0x8825, 4, [0]]);
  const offExif = 8 + size(first);
  const offGps = offExif + (exif.length ? size(exif) : 0);
  for (const e of first) { if (e[0] === 0x8769) e[2] = [offExif]; if (e[0] === 0x8825) e[2] = [offGps]; }
  const buf = new Uint8Array(offGps + (gps.length ? size(gps) : 0));
  const dv = new DataView(buf.buffer);
  buf.set(le ? [0x49, 0x49] : [0x4D, 0x4D]);
  dv.setUint16(2, 42, le);
  dv.setUint32(4, 8, le);
  const write = (off, entries) => {
    dv.setUint16(off, entries.length, le);
    let data = off + 6 + 12 * entries.length;
    entries.forEach((e, i) => {
      const at = off + 2 + 12 * i;
      const b = bytesOf(e);
      dv.setUint16(at, e[0], le);
      dv.setUint16(at + 2, e[1], le);
      dv.setUint32(at + 4, e[1] === 2 || e[1] === 1 || e[1] === 7 ? b.length : b.length / TYPE[e[1]], le);
      if (b.length <= 4) buf.set(b, at + 8);
      else { dv.setUint32(at + 8, data, le); buf.set(b, data); data += b.length + (b.length & 1); }
    });
    dv.setUint32(off + 2 + 12 * entries.length, 0, le);
  };
  write(8, first);
  if (exif.length) write(offExif, exif);
  if (gps.length) write(offGps, gps);
  return buf;
}

const segment = (marker, body) => [0xFF, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];

function tinyJpeg(tiff, { comment = '', xmp = '', trailing = '' } = {}) {
  return Uint8Array.from([
    0xFF, 0xD8,
    ...segment(0xE0, [...enc.encode('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...segment(0xE1, [...enc.encode('Exif\0\0'), ...tiff]),
    ...(xmp ? segment(0xE1, [...enc.encode('http://ns.adobe.com/xap/1.0/\0'), ...enc.encode(xmp)]) : []),
    ...(comment ? segment(0xFE, [...enc.encode(comment)]) : []),
    ...segment(0xC0, [8, 0, 48, 0, 64, 1, 1, 0x11, 0]), // 64 × 48, one component
    ...segment(0xDA, [1, 1, 0, 0, 63, 0]),
    0x12, 0x34, 0xFF, 0x00, 0x56, 0xFF, 0xD0, 0x78, // scan data with a stuffed byte and a restart marker
    0xFF, 0xD9,
    ...enc.encode(trailing),
  ]);
}

const GPS = [
  [1, 2, 'N'], [2, 5, [[59, 1], [51, 1], [4722, 100]]], [3, 2, 'E'], [4, 5, [[17, 1], [38, 1], [984, 100]]],
  [5, 1, [0]], [6, 5, [[2550, 100]]], [0x1D, 2, '2026:06:01'], [7, 5, [[10, 1], [5, 1], [0, 1]]],
];

test('picture information: EXIF from a tiny JPEG (camera, dates, GPS, comments, XMP, appended text)', async () => {
  for (const le of [true, false]) {
    const tiff = buildTiff(le,
      [[0x010F, 2, 'Pocket'], [0x0110, 2, 'Pocket Cam 2'], [0x0132, 2, '2026:06:02 08:00:00'], [0x010E, 2, 'Look north'],
        [0x9C9C, 1, [...new Uint8Array(new Uint16Array([...'Hej på dig'].map((c) => c.charCodeAt(0))).buffer), 0, 0]], [0xC4A5, 2, 'secret tag text']],
      [[0x9003, 2, '2026:06:01 12:34:56'], [0x9286, 7, [...enc.encode('ASCII\0\0\0'), ...enc.encode('Count the steps')]],
        [0x829A, 5, [[1, 250]]], [0x829D, 5, [[28, 10]]], [0x8827, 3, [200]]],
      GPS);
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
      + '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:CreatorTool="Puzzler 1.0"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Final &amp; hint</rdf:li></rdf:Alt></dc:title>'
      + '</rdf:Description></rdf:RDF></x:xmpmeta>';
    const info = await readImageInfo(tinyJpeg(tiff, { comment: 'Owner says hi', xmp, trailing: 'THE FINAL IS BEHIND THE OAK' }));
    assert.equal(info.format, 'JPEG');
    assert.equal(info.width, 64);
    assert.equal(info.height, 48);
    assert.equal(info.camera, 'Pocket Cam 2');
    assert.equal(info.date, '2026-06-01 12:34:56');
    assert.ok(Math.abs(info.gps.lat - (59 + 51 / 60 + 47.22 / 3600)) < 1e-9);
    assert.ok(Math.abs(info.gps.lon - (17 + 38 / 60 + 9.84 / 3600)) < 1e-9);
    assert.equal(info.gps.alt, 25.5);
    const f = Object.fromEntries(info.fields.map((x) => [x.label, x.value]));
    assert.equal(f['Description'], 'Look north');
    assert.equal(f['Comment (Windows)'], 'Hej på dig');
    assert.equal(f['User comment'], 'Count the steps');
    assert.equal(f['Exposure'], '1/250 s');
    assert.equal(f['Aperture'], 'f/2.8');
    assert.equal(f['ISO'], '200');
    assert.equal(f['Changed'], '2026-06-02 08:00:00');
    assert.equal(f['EXIF tag 0xC4A5'], 'secret tag text');
    assert.equal(f['GPS time (UTC)'], '2026-06-01 10:05:00');
    assert.deepEqual(info.comments, ['Owner says hi']);
    assert.ok(info.xmpFields.some(([k, v]) => k === 'dc:title' && v === 'Final & hint'));
    assert.ok(info.xmpFields.some(([k, v]) => k === 'xmp:CreatorTool' && v === 'Puzzler 1.0'));
    assert.equal(info.trailing.kind, 'text');
    assert.equal(info.trailing.length, 27);
    assert.ok(info.strings.some((s) => s.text === 'THE FINAL IS BEHIND THE OAK' && s.offset >= info.trailing.offset));
  }
});

test('picture information: PNG text chunks (plain, compressed, international) and an eXIf chunk', async () => {
  const crcless = (type, body) => { const len = body.length; return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...enc.encode(type), ...body, 0, 0, 0, 0]; };
  const deflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const z = await deflate(enc.encode('Compressed clue'));
  const tiff = buildTiff(true, [[0x010E, 2, 'From eXIf']], [], GPS);
  const png = Uint8Array.from([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    ...crcless('IHDR', [0, 0, 1, 0, 0, 0, 0, 200, 8, 6, 0, 0, 0]),
    ...crcless('tEXt', [...enc.encode('Comment\0Plain clue')]),
    ...crcless('zTXt', [...enc.encode('Hidden\0'), 0, ...z]),
    ...crcless('iTXt', [...enc.encode('Title\0'), 0, 0, ...enc.encode('sv\0Titel\0'), ...enc.encode('Skatt på ön')]),
    ...crcless('eXIf', [...tiff]),
    ...crcless('IEND', []),
    ...enc.encode('PK\x03\x04 appended zip'),
  ]);
  const info = await readImageInfo(png);
  assert.equal(info.format, 'PNG');
  assert.equal(info.width, 256);
  assert.equal(info.height, 200);
  assert.deepEqual(info.texts.map((t) => [t.label, t.value]), [['Comment', 'Plain clue'], ['Hidden', 'Compressed clue'], ['Title', 'Skatt på ön']]);
  assert.ok(info.fields.some((x) => x.value === 'From eXIf'));
  assert.ok(info.gps);
  assert.equal(info.trailing.kind, 'a zip file');
});

test('picture information: GIF comments, WebP chunks, unknown files and damaged EXIF', async () => {
  const gif = Uint8Array.from([
    ...enc.encode('GIF89a'), 10, 0, 20, 0, 0x80, 0, 0, ...new Array(6).fill(0),
    0x21, 0xFE, 9, ...enc.encode('GIF clue!'), 0,
    0x2C, 0, 0, 0, 0, 10, 0, 20, 0, 0, 2, 2, 0x4C, 0x01, 0,
    0x3B,
  ]);
  const g = await readImageInfo(gif);
  assert.equal(g.format, 'GIF');
  assert.equal(g.width, 10);
  assert.deepEqual(g.comments, ['GIF clue!']);
  assert.equal(g.trailing, null);

  const tiff = buildTiff(false, [[0x013B, 2, 'Webby']]);
  const chunk = (type, body) => [...enc.encode(type), body.length & 255, (body.length >> 8) & 255, 0, 0, ...body, ...(body.length & 1 ? [0] : [])];
  const body = [...enc.encode('WEBP'), ...chunk('VP8X', [8, 0, 0, 0, 99, 0, 0, 49, 0, 0]), ...chunk('EXIF', [...enc.encode('Exif\0\0'), ...tiff]), ...chunk('XMP ', [...enc.encode('<a:b>xmp text</a:b>')])];
  const webp = Uint8Array.from([...enc.encode('RIFF'), body.length & 255, (body.length >> 8) & 255, 0, 0, ...body]);
  const w = await readImageInfo(webp);
  assert.equal(w.format, 'WebP');
  assert.equal(w.width, 100);
  assert.equal(w.height, 50);
  assert.equal(w.fields[0].value, 'Webby');
  assert.deepEqual(w.xmpFields, [['a:b', 'xmp text']]);

  const u = await readImageInfo(enc.encode('just some readable text in a file'));
  assert.equal(u.format, 'unknown');
  assert.equal(u.strings[0].text, 'just some readable text in a file');

  assert.equal(readTiff(enc.encode('not a tiff at all')), null);
  const broken = buildTiff(true, [[0x010F, 2, 'Make']]).slice(0, 20); // cut in the middle of the IFD
  assert.deepEqual(describeTiff(readTiff(broken)).fields, []);
  const j = await readImageInfo(Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x40, 1, 2, 3]));
  assert.equal(j.format, 'JPEG');
});

test('picture information: XMP values, XMP GPS, readable strings and appended data types', () => {
  assert.ok(Math.abs(parseXmpAngle('59,51.787N') - (59 + 51.787 / 60)) < 1e-9);
  assert.ok(Math.abs(parseXmpAngle('17,38,9.84W') + (17 + 38 / 60 + 9.84 / 3600)) < 1e-9);
  assert.ok(Number.isNaN(parseXmpAngle('north')));
  assert.deepEqual(xmpFields('<x:a q:b="1" xmlns:q="u"><q:c>two</q:c><q:list><rdf:Seq><rdf:li>three</rdf:li></rdf:Seq></q:list></x:a>'),
    [['q:b', '1'], ['q:c', 'two'], ['q:list', 'three']]);
  const bytes = Uint8Array.from([1, 2, ...enc.encode('short'), 0, ...enc.encode('Räksmörgås is tasty'), 255, 0, ...enc.encode('#$%^&*()!@#$%'), 7]);
  assert.deepEqual(findStrings(bytes).map((s) => s.text), ['Räksmörgås is tasty']);
  assert.deepEqual(findStrings(bytes, { minLength: 5 }).map((s) => s.text), ['short', 'Räksmörgås is tasty']);
  assert.equal(sniffData(Uint8Array.from([0xFF, 0xD8, 0xFF])), 'another JPEG picture');
  assert.equal(sniffData(Uint8Array.from([1, 2, 3, 200])), '');
});

// ---------- Colour layers ----------

function picture(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; const [r, g, b, a = 255] = fn(x, y); data.set([r, g, b, a], i); }
  return { data, width: w, height: h };
}

test('colour layers: channels, bit planes, invert, levels and equalise reveal hidden marks', () => {
  // Text hidden as a 1-step difference in red: invisible, but plain in bit plane 0 of red.
  const img = picture(8, 2, (x, y) => [200 + (y === 1 && x > 3 ? 1 : 0), 100, 50, 255]);
  const bp = bitPlane(img, 'r', 0);
  assert.equal(bp.data[(1 * 8 + 5) * 4], 255);
  assert.equal(bp.data[(0 * 8 + 5) * 4], 0);
  assert.equal(bitPlane(img, 'g', 2).data[0], 255); // 100 = 0b1100100: bit 2 set
  assert.deepEqual(Array.from(bitPlane(img, 'rgb', 1).data.slice(0, 4)), [0, 0, 255, 255]); // 200, 100, 50
  assert.deepEqual(Array.from(channel(img, 'g').data.slice(0, 4)), [100, 100, 100, 255]);
  assert.deepEqual(Array.from(invert(img).data.slice(0, 4)), [55, 155, 205, 255]);
  const lv = levels(img, 190, 210);
  assert.equal(lv.data[0], Math.round(255 * 10 / 20));
  assert.equal(lv.data[1], 0);
  // Two nearly equal greys become black and white when equalised.
  const faint = picture(4, 1, (x) => (x < 2 ? [120, 120, 120] : [122, 122, 122]));
  const eq = equalise(faint);
  assert.equal(eq.data[0], 0);
  assert.equal(eq.data[12], 255);
  // The random colour map gives neighbouring shades different colours.
  const rc = colourMap(faint, randomPalette());
  assert.notDeepEqual(Array.from(rc.data.slice(0, 3)), Array.from(rc.data.slice(12, 15)));
  for (const [id] of VIEWS) assert.equal(applyView(img, id, { bit: 0, bitChannel: 'r' }).data.length, img.data.length, id);
});

test('colour layers: text hidden in the lowest bits is read back', () => {
  const message = 'N 59 51.787 E 017 38.164';
  const bits = [...message].flatMap((c) => [...c.charCodeAt(0).toString(2).padStart(8, '0')].map(Number)).concat(new Array(8).fill(0));
  const r = noise(9);
  const img = picture(40, 10, () => [128 + Math.round(r() * 100), 128 + Math.round(r() * 100), 128 + Math.round(r() * 100)]);
  let k = 0;
  for (let i = 0; i < img.data.length && k < bits.length; i += 4) {
    for (let c = 0; c < 3 && k < bits.length; c += 1) { img.data[i + c] = (img.data[i + c] & 0xFE) | bits[k]; k += 1; }
  }
  assert.equal(lsbText(img), message);
  assert.equal(lsbText(picture(40, 10, () => [Math.round(r() * 255), Math.round(r() * 255), Math.round(r() * 255)])), '');
});

// ---------- Barcodes ----------

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).reverse().join(''));
const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function ean13(code) {
  const d = [...code].map(Number);
  let m = '101';
  for (let i = 1; i < 7; i += 1) m += (FIRST[d[0]][i - 1] === 'L' ? L : G)[d[i]];
  m += '01010';
  for (let i = 7; i < 13; i += 1) m += R[d[i]];
  return `${m}101`;
}
function ean8(code) {
  const d = [...code].map(Number);
  return `101${d.slice(0, 4).map((x) => L[x]).join('')}01010${d.slice(4).map((x) => R[x]).join('')}101`;
}
const widthsToModules = (widths) => widths.map((w, i) => (i % 2 ? '0' : '1').repeat(w)).join('');
function code128B(text) {
  const vals = [104, ...[...text].map((c) => c.charCodeAt(0) - 32)];
  const check = vals.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  return [...vals, check, 106].map((v) => widthsToModules(CODE128[v])).join('');
}
function code128C(digits) {
  const vals = [105, ...digits.match(/../g).map(Number)];
  const check = vals.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  return [...vals, check, 106].map((v) => widthsToModules(CODE128[v])).join('');
}
function code39(text) {
  return [...`*${text}*`].map((c) => {
    const bits = CODE39[CODE39_CHARS.indexOf(c)].toString(2).padStart(9, '0');
    return widthsToModules([...bits].map((b) => (b === '1' ? 3 : 1)));
  }).join('0');
}

/** A grey line for modules (1 = bar), px per module, with quiet zones, blur and noise. */
function line(modules, px = 3, seed = 5) {
  const quiet = '0'.repeat(12);
  const bits = quiet + modules + quiet;
  const raw = [...bits].flatMap((b) => new Array(px).fill(b === '1' ? 30 : 220));
  const r = noise(seed);
  return Uint8Array.from(raw.map((v, i) => Math.max(0, Math.min(255, (v + (raw[i - 1] ?? v) + (raw[i + 1] ?? v)) / 3 + r() * 30))));
}

test('barcodes: the tables are complete and every Code 128 symbol is 11 modules wide', () => {
  assert.equal(CODE128.length, 107);
  for (const p of CODE128.slice(0, 106)) assert.equal(p.reduce((a, b) => a + b, 0), 11);
  assert.equal(CODE128[106].reduce((a, b) => a + b, 0), 13);
  assert.equal(new Set(CODE128.map((p) => p.join(''))).size, 107);
  assert.equal(CODE39.length, CODE39_CHARS.length);
  for (const c of CODE39) assert.equal(c.toString(2).replace(/0/g, '').length, 3);
  assert.deepEqual(runLengths(Uint8Array.of(200, 200, 10, 10, 10, 200)), [2, 3, 1]);
  assert.deepEqual(runLengths(Uint8Array.of(100, 110, 105)), []);
});

test('barcodes: EAN-13, UPC-A, EAN-8, Code 128 and Code 39 read from a line, either way round', () => {
  const cases = [
    [ean13('5901234123457'), 'EAN-13', '5901234123457'],
    [ean13('0036000291452'), 'UPC-A', '036000291452'],
    [ean13('7310865004703'), 'EAN-13', '7310865004703'],
    [ean8('96385074'), 'EAN-8', '96385074'],
    [code128B('GC 59.51 n!'), 'Code 128', 'GC 59.51 n!'],
    [code128C('59517870'), 'Code 128', '59517870'],
    [code39('GC12AB-9'), 'Code 39', 'GC12AB-9'],
  ];
  for (const [mods, format, text] of cases) {
    for (const px of [2, 3, 5]) {
      const got = readLine(line(mods, px));
      assert.ok(got.some((r) => r.format === format && r.text === text), `${format} ${text} at ${px} px: ${JSON.stringify(got)}`);
      const back = readLine(line(mods, px).reverse());
      assert.ok(back.some((r) => r.format === format && r.text === text), `${format} reversed`);
    }
  }
  // A wrong check digit is not read.
  assert.deepEqual(readLine(line(ean13('5901234123458'))).filter((r) => r.format === 'EAN-13'), []);
});

test('barcodes: found in a picture, also turned on its side', () => {
  const mods = ean13('4006381333931');
  const row = line(mods, 3);
  const across = picture(row.length, 30, (x) => [row[x], row[x], row[x]]);
  assert.deepEqual(readBarcodes(across)[0], { format: 'EAN-13', text: '4006381333931' });
  const down = picture(30, row.length, (x, y) => [row[y], row[y], row[y]]);
  assert.deepEqual(readBarcodes(down)[0], { format: 'EAN-13', text: '4006381333931' });
  assert.deepEqual(readBarcodes(picture(50, 50, () => [128, 128, 128])), []);
});

// ---------- The tools in the registry ----------

test('the image and audio group is open and its tools have custom pages', () => {
  const g = GROUPS.find((x) => x.id === 'media');
  assert.ok(g && !g.soon);
  for (const id of ['exif', 'imagelayers', 'qrscan', 'spectrogram', 'dtmf', 'morseaudio']) {
    const t = findTool(id);
    assert.ok(t && t.group === 'media' && t.media === id, id);
    assert.deepEqual(t.inputs, []);
  }
});

// ---------- Review fixes (v0.9.0) ----------

test('review fixes: odd EXIF values do not throw away the rest of the file', async () => {
  const tiff = buildTiff(true,
    [[0x010F, 2, 'Pocket'], [0x0110, 2, 'Cam']],
    [[0x829A, 5, []], [0x829D, 5, []], [0x920A, 5, []], [0x8827, 3, []], [0x9003, 2, '2026:06:01 12:00:00']],
    [[1, 2, 'N'], [2, 5, [[59, 1], [30, 1], [0, 1]]], [3, 2, 'E'], [4, 5, [[18, 1], [0, 1], [0, 1]]],
      [6, 2, '25 m'], [0x11, 3, [90]], [7, 3, [10, 5, 0]], [0x1D, 2, '2026:06:01']]);
  const d = describeTiff(readTiff(tiff));
  assert.equal(d.camera, 'Pocket Cam');
  assert.equal(d.date, '2026-06-01 12:00:00');
  assert.ok(Math.abs(d.gps.lat - 59.5) < 1e-9 && d.gps.lon === 18);
  const f = Object.fromEntries(d.fields.map((x) => [x.label, x.value]));
  assert.equal(f['Camera direction'], '90°');
  assert.equal(f['GPS time (UTC)'], '2026-06-01 10:05:00');
  assert.equal(f['Altitude'], undefined);
  assert.equal(f['Exposure'], undefined);
  // A damaged block next to a good one: the good one still counts.
  const good = buildTiff(true, [[0x010E, 2, 'Still here']], [], GPS);
  const bad = buildTiff(true, [[0x010E, 2, 'x']]);
  bad[9] = 0xFF; // an impossible entry count
  const jpeg = Uint8Array.from([0xFF, 0xD8, ...segment(0xE1, [...enc.encode('Exif\0\0'), ...bad]), ...tinyJpeg(good).subarray(2)]);
  const info = await readImageInfo(jpeg);
  assert.ok(info.fields.some((x) => x.value === 'Still here'));
  assert.ok(info.gps);
});

test('review fixes: number lists are read only for known tags and only when short', () => {
  const n = 1 << 20;
  const buf = new Uint8Array(8 + 2 + 3 * 12 + 4 + 4 * n);
  const dv = new DataView(buf.buffer);
  buf.set([0x49, 0x49]); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
  dv.setUint16(8, 3, true);
  const entry = (i, tag, type, count, value) => {
    const at = 10 + i * 12;
    dv.setUint16(at, tag, true); dv.setUint16(at + 2, type, true); dv.setUint32(at + 4, count, true); dv.setUint32(at + 8, value, true);
  };
  entry(0, 0xABCD, 4, n, 50); // an unknown tag with a million numbers
  entry(1, 0x8827, 3, 1000, 50); // a known tag, far too long
  entry(2, 0xABCE, 2, 4, 0x41424300); // unknown text is still read ("ABC" stored in the entry)
  const tiff = readTiff(buf);
  assert.equal(tiff.ifd0.has(0xABCD), false);
  assert.equal(tiff.ifd0.has(0x8827), false);
  assert.ok(tiff.ifd0.has(0xABCE));
});

test('review fixes: a compressed PNG text bomb is read only up to the limit', async () => {
  const crcless = (type, body) => { const len = body.length; return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...enc.encode(type), ...body, 0, 0, 0, 0]; };
  // 256 MB of zeros, compressed to a few hundred kB.
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const zeros = new Uint8Array(1 << 20);
  (async () => { for (let i = 0; i < 256; i += 1) await writer.write(zeros); await writer.close(); })();
  const bomb = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  const png = new Uint8Array([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    ...crcless('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
    ...crcless('tEXt', [...enc.encode('Comment\0Plain clue')]),
    ...crcless('IEND', []),
  ]);
  const head = png.subarray(0, png.length - 12);
  const z = [...enc.encode('Bomb\0'), 0];
  const chunk = new Uint8Array(12 + z.length + bomb.length);
  new DataView(chunk.buffer).setUint32(0, z.length + bomb.length);
  chunk.set(enc.encode('zTXt'), 4);
  chunk.set(z, 8);
  chunk.set(bomb, 8 + z.length);
  const file = new Uint8Array(head.length + chunk.length + 12);
  file.set(head); file.set(chunk, head.length); file.set(png.subarray(png.length - 12), head.length + chunk.length);
  const before = process.memoryUsage().arrayBuffers;
  const info = await readImageInfo(file);
  assert.ok(process.memoryUsage().arrayBuffers - before < 64 * 1024 * 1024, 'the whole bomb is never unpacked');
  assert.equal(info.texts[0].value, 'Plain clue');
  assert.equal(info.texts[1].label, 'Bomb');
});

test('review fixes: phone photos with MPF are not reported as hidden files', async () => {
  const tiff = buildTiff(true, [[0x010F, 2, 'Phone']]);
  const second = [0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xD9, 1, 2, 3, 4];
  const base = tinyJpeg(tiff);
  const mpf = Uint8Array.from([0xFF, 0xD8, ...segment(0xE2, [...enc.encode('MPF\0'), 0x49, 0x49, 0x2A, 0]), ...base.subarray(2), ...second]);
  const withMpf = await readImageInfo(mpf);
  assert.equal(withMpf.trailing.kind, 'a second picture made by the camera');
  assert.equal(withMpf.trailing.camera, true);
  const plain = await readImageInfo(Uint8Array.from([...base, ...second]));
  assert.equal(plain.trailing.kind, 'another JPEG picture');
  assert.ok(!plain.trailing.camera);
});

test('review fixes: readable text has limits per run and in all', () => {
  const long = enc.encode('the final is under the old oak '.repeat(800));
  const one = findStrings(long);
  assert.equal(one.length, 1);
  assert.ok(one[0].text.length <= 2000);
  const many = [];
  for (let i = 0; i < 300; i += 1) many.push(...enc.encode(`Word${i} ${'xyzzy '.repeat(100)}`), 0);
  const found = findStrings(Uint8Array.from(many), { maxTotal: 10000 });
  const total = found.reduce((n, s) => n + s.text.length, 0);
  assert.ok(found.length < 300 && total < 10000 + 2000, `total ${total}`);
});

test('review fixes: DTMF tones 1.5 % off pitch still decode, 3.5 % off do not', () => {
  const keys = '0123456789*#ABCD';
  const offTones = (rate, lowK, highK) => {
    const parts = [];
    for (const k of keys) {
      const [lo, hi] = dtmfFrequencies(k);
      parts.push(Float32Array.from({ length: Math.round(rate * 0.1) }, (_, i) => 0.35 * (Math.sin((2 * Math.PI * lo * lowK * i) / rate) + Math.sin((2 * Math.PI * hi * highK * i) / rate))));
      parts.push(new Float32Array(Math.round(rate * 0.08)));
    }
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  for (const rate of [8000, 44100]) {
    for (const [a, b] of [[1.015, 1.015], [0.985, 0.985], [1.015, 0.985], [0.985, 1.015]]) {
      const s = offTones(rate, a, b);
      assert.equal(decodeDtmf(s, rate).keys, keys, `${rate} ${a} ${b}`);
      assert.equal(decodeDtmf(addNoise(s, 0.3), rate).keys, keys, `noise ${rate} ${a} ${b}`);
    }
    assert.equal(decodeDtmf(offTones(rate, 1.035, 1.035), rate).keys, '', `3.5 % at ${rate}`);
  }
});

test('review fixes: Morse decoding stays fast on a long recording with blips', () => {
  // 3 minutes of 5 ms steps of very fast Morse (thousands of marks) with one-step blips:
  // the listener decodes all of it again every 400 ms.
  const env = [];
  let x = 5;
  const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
  while (env.length < 36000) {
    const mark = rnd() < 0.5 ? 2 : 6;
    for (let i = 0; i < mark; i += 1) env.push(1);
    if (rnd() < 0.3) env.push(0, 1); // a one-step drop inside a mark
    env.push(0, 0);
  }
  const t0 = performance.now();
  const r = decodeEnvelope(env);
  assert.ok(performance.now() - t0 < 150, `decodes in well under the listener interval (${Math.round(performance.now() - t0)} ms)`);
  assert.ok(Math.abs(r.unit - 0.01) < 0.002, `unit ${r.unit}`);
  assert.match(r.morse, /^[.\- /]+$/);
  assert.ok(r.morse.length > 5000);
});

test('review fixes: the length of a sound file is read from its header before decoding', async () => {
  const { soundFileSeconds } = await import('../../js/lib/spectrum.js');
  // WAV: 8 kHz, 16 bit mono, 20 minutes of data.
  const wav = new Uint8Array(44);
  const w = new DataView(wav.buffer);
  wav.set(enc.encode('RIFF'), 0); wav.set(enc.encode('WAVEfmt '), 8);
  w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, 8000, true); w.setUint32(28, 16000, true);
  wav.set(enc.encode('data'), 36); w.setUint32(40, 16000 * 1200, true);
  assert.equal(soundFileSeconds(wav, wav, 44 + 16000 * 1200), 1200);
  // MP3 at 128 kbit/s without a VBR header: the length follows from the size.
  const mp3 = Uint8Array.from([0xFF, 0xFB, 0x90, 0x64, ...new Array(200).fill(0)]);
  assert.ok(Math.abs(soundFileSeconds(mp3, mp3, 16000 * 60) - 60) < 0.01);
  // MP3 with a Xing header: 1000 frames of 1152 samples at 44.1 kHz.
  const xing = Uint8Array.from([0xFF, 0xFB, 0x90, 0x64, ...new Array(32).fill(0), ...enc.encode('Xing'), 0, 0, 0, 1, 0, 0, 0x03, 0xE8, ...new Array(100).fill(0)]);
  assert.ok(Math.abs(soundFileSeconds(xing, xing, 99999999) - (1000 * 1152) / 44100) < 1e-9);
  // FLAC: 44.1 kHz, 441000 samples.
  const flac = new Uint8Array(42);
  flac.set(enc.encode('fLaC'));
  flac.set([0x0A, 0xC4, 0x40, 0xF0, 0x00, 0x06, 0xBA, 0xA8], 18); // rate 44100 in 20 bits, then 4 + 32 bits of samples
  assert.equal(soundFileSeconds(flac, flac, 1000), 10);
  // MP4/M4A: a movie header with time scale 1000 and 900 000 (15 minutes).
  const mp4 = new Uint8Array(64);
  const m = new DataView(mp4.buffer);
  mp4.set(enc.encode('ftypM4A '), 4);
  mp4.set(enc.encode('mvhd'), 20);
  m.setUint32(36, 1000); m.setUint32(40, 900000);
  assert.equal(soundFileSeconds(mp4, mp4, 64), 900);
  assert.ok(Number.isNaN(soundFileSeconds(enc.encode('not a sound file'), new Uint8Array(0), 16)));
});
