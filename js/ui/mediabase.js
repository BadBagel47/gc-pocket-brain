// Shared parts of the image and audio tools (F-015): file buttons, the life cycle of
// camera and microphone streams, reading pictures and sounds, and the vendored QR
// reader. Files, camera and microphone are used only on this device, only after the
// user taps, and every stream stops when the page is left or the app is hidden.

import { h, icon, ICONS, raw } from './dom.js';
import { t } from '../i18n.js';
import { soundFileSeconds } from '../lib/spectrum.js';

// ---------- Sessions: one per open media tool page ----------

let current = null;
const pagePath = () => location.hash.split('?')[0];

/**
 * Start a new session for a media page (the previous one stops). Streams and audio
 * contexts register a stop function with add(); they all run when the user leaves the
 * page (stop) or the app goes to the background (pause: the page stays, streams end).
 * onLeave() functions run only when the page is left (e.g. freeing a picture preview).
 * Every pause or stop bumps the generation: a camera or microphone start that began in
 * an earlier generation gives up its stream when the permission answer arrives.
 */
export function newSession() {
  current?.stop();
  const stops = new Set();
  const leaves = new Set();
  let generation = 0;
  const session = {
    path: pagePath(),
    stopped: false,
    add(fn) {
      if (session.stopped) { fn(); return () => {}; }
      stops.add(fn);
      return () => stops.delete(fn);
    },
    onLeave(fn) {
      if (session.stopped) { fn(); return () => {}; }
      leaves.add(fn);
      return () => leaves.delete(fn);
    },
    pause() {
      generation += 1;
      for (const fn of [...stops]) { stops.delete(fn); try { fn(); } catch { /* already stopped */ } }
    },
    stop() {
      session.stopped = true;
      session.pause();
      for (const fn of [...leaves]) { leaves.delete(fn); try { fn(); } catch { /* already done */ } }
    },
    get live() { return !session.stopped && current === session; },
    get generation() { return generation; },
    /** True while a start begun in generation g may go on: same page, not paused since, app in view. */
    still(g) { return session.live && generation === g && document.visibilityState !== 'hidden'; },
  };
  current = session;
  return session;
}

window.addEventListener('hashchange', () => { if (current && pagePath() !== current.path) current.stop(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') current?.pause(); });
window.addEventListener('pagehide', () => current?.pause());

/** Stop every track of a media stream. */
export function stopStream(stream) {
  for (const track of stream?.getTracks?.() || []) track.stop();
}

/** A friendly message for a failed getUserMedia call. */
export function mediaError(err, kind) {
  const name = err?.name || '';
  if (kind === 'camera') {
    if (name === 'NotAllowedError' || name === 'SecurityError') return t('The camera was not allowed. Allow it for this site in the browser settings, or pick a picture instead.');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return t('No camera was found. Pick a picture instead.');
    if (name === 'NotReadableError') return t('The camera is busy in another app. Close it and try again.');
    return t('The camera could not be started. Pick a picture instead.');
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('The microphone was not allowed. Allow it for this site in the browser settings, or pick a sound file instead.');
  if (name === 'NotFoundError') return t('No microphone was found. Pick a sound file instead.');
  if (name === 'NotReadableError') return t('The microphone is busy in another app. Close it and try again.');
  return t('The microphone could not be started. Pick a sound file instead.');
}

export const canUseCamera = () => Boolean(navigator.mediaDevices?.getUserMedia);
export const canUseMicrophone = canUseCamera;

/**
 * Ask for a camera or microphone stream for this session. When the page was left, the
 * app hidden or paused while the permission question was open, the new stream is
 * stopped at once and an Error('left') is thrown, so nothing runs in the background.
 */
export async function openStream(session, constraints) {
  const g = session.generation;
  if (!session.still(g)) throw new Error('left');
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  if (!session.still(g)) { stopStream(stream); throw new Error('left'); }
  return { stream, generation: g };
}

/**
 * Make a start/stop button safe against double taps: while a start is running (the
 * permission question can take seconds) further taps are ignored and the button says so.
 * start() returns a promise; isRunning() tells whether a stream is on (then a tap stops).
 */
export function startStopButton(button, { start, stop, isRunning }) {
  let starting = false;
  button.addEventListener('click', async () => {
    if (starting) return;
    if (isRunning()) { stop(); return; }
    starting = true;
    button.setAttribute('aria-disabled', 'true');
    try { await start(); } finally {
      starting = false;
      button.removeAttribute('aria-disabled');
    }
  });
  return { get starting() { return starting; } };
}

// ---------- Small building blocks ----------

let fileCount = 0;

/** A button that opens the file picker; onFile(file) gets the chosen file. */
export function fileButton(label, { accept = '', onFile, primary = true }) {
  fileCount += 1;
  const id = `media-file-${fileCount}`;
  const input = h('input', { type: 'file', id, class: 'visually-hidden', accept: accept || null });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = ''; // the same file can be picked again
    if (file) onFile(file);
  });
  return h('div', { class: 'media-file' },
    h('label', { class: `button${primary ? ' button--primary' : ''}`, for: id }, icon(ICONS.plus, { size: 18 }), label),
    input);
}

/** A short section heading inside a media page. */
export const sectionTitle = (text) => h('h2', { class: 'media-title' }, text);

/** The privacy line under a media tool. */
export const privacyNote = (text) => h('p', { class: 'muted small media-note' }, icon(ICONS.info, { size: 16 }), h('span', {}, text));

/** A live status line for screen readers and everyone else. */
export const statusLine = () => h('p', { class: 'muted small media-status', role: 'status', 'aria-live': 'polite' });

/** A level bar for microphone input (decorative; the status line says what happens). */
export function levelBar() {
  const fill = h('span', { class: 'levelbar__fill' });
  const bar = h('div', { class: 'levelbar', 'aria-hidden': 'true' }, fill);
  bar.set = (level) => { fill.style.width = `${Math.round(Math.min(1, Math.max(0, level)) * 100)}%`; };
  return bar;
}

export function formatBytes(n) {
  if (n < 1024) return t('{n} bytes', { n });
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} kB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---------- Pictures ----------

export const MAX_PIXELS = 16_000_000; // about the largest canvas phones allow

/**
 * The pixels of a picture file: { img: ImageData, scaled, naturalWidth, naturalHeight }.
 * Colours are read without colour management where the browser allows it, so hidden
 * bits in visible pixels survive. A 2D canvas stores colours premultiplied by
 * transparency, so the colour bits of fully or partly transparent pixels can be lost
 * (the layers page says so). Very large pictures are scaled down to MAX_PIXELS.
 */
export async function readPicture(file, maxPixels = MAX_PIXELS) {
  let source;
  let w;
  let hgt;
  try {
    source = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    w = source.width; hgt = source.height;
  } catch {
    source = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a picture')); };
      img.src = url;
    });
    w = source.naturalWidth; hgt = source.naturalHeight;
  }
  if (!w || !hgt) throw new Error('not a picture');
  const scale = Math.min(1, Math.sqrt(maxPixels / (w * hgt)));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(hgt * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(source, 0, 0, cw, ch);
  source.close?.();
  return { img: ctx.getImageData(0, 0, cw, ch), scaled: scale < 1, naturalWidth: w, naturalHeight: hgt };
}

/** Put RGBA pixels ({ data, width, height }) on a canvas, resizing it to fit. */
export function paint(canvas, pixels) {
  if (canvas.width !== pixels.width) canvas.width = pixels.width;
  if (canvas.height !== pixels.height) canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  const data = pixels instanceof ImageData ? pixels : new ImageData(pixels.data, pixels.width, pixels.height);
  ctx.putImageData(data, 0, 0);
}

// ---------- QR codes: the vendored jsQR (Apache-2.0), loaded when first needed ----------

let jsqrPromise = null;

export function loadJsQR() {
  if (globalThis.jsQR) return Promise.resolve(globalThis.jsQR);
  if (!jsqrPromise) {
    jsqrPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/jsqr/jsQR.js';
      script.onload = () => (globalThis.jsQR ? resolve(globalThis.jsQR) : reject(new Error('jsQR missing')));
      script.onerror = () => { jsqrPromise = null; reject(new Error('jsQR failed to load')); };
      document.head.append(script);
    });
  }
  return jsqrPromise;
}

let detectorPromise = null;

/** The browser's BarcodeDetector for all formats it knows, or null where there is none. */
export function barcodeDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if (!('BarcodeDetector' in globalThis)) return null;
      try {
        const formats = await globalThis.BarcodeDetector.getSupportedFormats();
        return formats.length ? new globalThis.BarcodeDetector({ formats }) : null;
      } catch {
        return null;
      }
    })();
  }
  return detectorPromise;
}

// ---------- Sound ----------

const AudioCtx = () => globalThis.AudioContext || globalThis.webkitAudioContext;

export const MAX_SOUND_BYTES = 30 * 1024 * 1024;
export const MAX_SOUND_SECONDS = 15 * 60;

/** The length of a sound file in seconds from its header (no decoding), or NaN when unknown. */
async function soundDuration(file) {
  const part = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  const head = await part(0, 65536);
  const tail = file.size > 65536 ? await part(Math.max(65536, file.size - 65536), file.size) : head;
  return soundFileSeconds(head, tail, file.size);
}

/**
 * Decode a sound file to mono samples: { samples, sampleRate, duration, channels }.
 * Decoding holds the whole sound in memory (about 10 MB a minute), so files over
 * 30 MB or 15 minutes are refused with Error('too large') or Error('too long').
 */
export async function readSound(file) {
  if (file.size > MAX_SOUND_BYTES) throw new Error('too large');
  if (await soundDuration(file) > MAX_SOUND_SECONDS) throw new Error('too long');
  const data = await file.arrayBuffer();
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error('no audio');
  // Decoding resamples to the context's rate; 44.1 kHz keeps everything up to 22 kHz.
  const ctx = new Offline(1, 1, 44100);
  const buffer = await new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, reject);
    if (p?.then) p.then(resolve, reject);
  });
  if (buffer.duration > MAX_SOUND_SECONDS) throw new Error('too long');
  const chans = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) chans.push(buffer.getChannelData(c));
  let samples = chans[0];
  if (chans.length > 1) {
    samples = new Float32Array(buffer.length);
    for (const ch of chans) for (let i = 0; i < ch.length; i += 1) samples[i] += ch[i] / chans.length;
  }
  return { samples, sampleRate: buffer.sampleRate, duration: buffer.duration, channels: buffer.numberOfChannels };
}

/** A new AudioContext (started from a tap), or null where Web Audio is missing. */
export function newAudioContext() {
  const C = AudioCtx();
  return C ? new C() : null;
}

/**
 * Listen to the microphone and hand each piece of sound to onSamples(Float32Array, sampleRate).
 * Echo cancelling, noise suppression and automatic gain are turned off: they remove tones.
 * Returns stop(). Registered with the session, so it also stops when the page is left.
 */
export async function listenMicrophone(session, onSamples, onStop) {
  // The audio context is made and started while the tap is still being handled
  // (iPhone Safari only starts sound from a tap), before the permission question.
  const ctx = newAudioContext();
  if (!ctx) throw new Error('no audio');
  const resumed = Promise.resolve(ctx.resume?.()).catch(() => {});
  let stream;
  let generation;
  try {
    ({ stream, generation } = await openStream(session, {
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    }));
    await resumed;
  } catch (e) {
    stopStream(stream);
    ctx.close?.().catch(() => {});
    throw e;
  }
  // Check again after the last wait: from here on everything runs without a pause.
  if (!session.still(generation)) { stopStream(stream); ctx.close?.().catch(() => {}); throw new Error('left'); }
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessorNode is old but works in every browser, including iPhone Safari,
  // without a separate worklet file; it hands over the samples in order without gaps.
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  proc.onaudioprocess = (e) => onSamples(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate);
  source.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
  let stopped = false;
  let remove = () => {};
  const stop = () => {
    if (stopped) return;
    stopped = true;
    proc.onaudioprocess = null;
    try { source.disconnect(); proc.disconnect(); mute.disconnect(); } catch { /* gone */ }
    stopStream(stream);
    ctx.close?.().catch(() => {});
    remove();
    onStop?.();
  };
  remove = session.add(stop);
  return stop;
}

/** The loudness (0–1, rough) of a piece of sound, for the level bar. */
export function level(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 4) { const v = Math.abs(samples[i]); if (v > peak) peak = v; }
  return Math.min(1, Math.sqrt(peak));
}

/** Read a CSS custom property of the page (theme colours for canvases). */
export function cssVar(name, fallback = '#000') {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

// ---------- A picture handed to the image tools (F-037 shared pictures, F-038 listing pictures) ----------

let pending = null; // { file, fresh }

/** Keep a picture for the next image tool page and open that tool ('exif', 'imagelayers' or 'qrscan'). */
export function setPendingPicture(file, tool = 'exif') {
  pending = { file, fresh: true };
  location.hash = `#/tools/${tool}`;
}

/** The handed-over picture, once (a page that loads it calls this); null when there is none. */
export function takePendingPicture() {
  if (!pending?.fresh) return null;
  pending.fresh = false;
  return pending.file;
}

/** The last handed-over picture, also after it was taken, so the other image tools can use it too. */
export function lastPicture() {
  return pending?.file || null;
}

/** "Use the shared picture" for the image tools: loads the last handed-over picture again. */
export function lastPictureButton(onFile) {
  const file = lastPicture();
  if (!file) return null;
  return h('button', { type: 'button', class: 'button button--small', onclick: () => onFile(file) },
    raw(t('Use {name}', { name: file.name || t('the shared picture') })));
}
