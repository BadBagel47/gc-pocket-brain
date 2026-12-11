// The sound tools (F-015): spectrogram of a sound file, DTMF tones (file, microphone,
// playing) and Morse from sound (file or microphone).

import { h, raw, field, icon } from './dom.js';
import { t, locale } from '../i18n.js';
import { spectrogram } from '../lib/spectrum.js';
import { decodeDtmf, createDtmfDetector, dtmfSequence, DTMF_KEYS } from '../lib/dtmf.js';
import { decodeMorseAudio, createMorseListener } from '../lib/morseaudio.js';
import { heatPalette } from '../lib/imagefx.js';
import {
  fileButton, privacyNote, statusLine, sectionTitle, readSound, newAudioContext, listenMicrophone,
  levelBar, level, mediaError, canUseMicrophone, startStopButton,
} from './mediabase.js';

const SOUND_TYPES = 'audio/*,video/*,.wav,.mp3,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm';
const FLOOR = -120; // the quietest level stored in the spectrogram (dB)

const seconds = (s) => `${s.toLocaleString(locale(), { maximumFractionDigits: s < 10 ? 2 : 1 })} s`;

function readFailed(status, e) {
  const why = e?.message;
  status.textContent = why === 'no audio' ? t('This browser cannot read sound files.')
    : why === 'too large' ? t('That sound file is too large (over 30 MB). Cut out the part you need and try again.')
      : why === 'too long' ? t('That sound is too long (over 15 minutes). Cut out the part you need and try again.')
        : t('Could not read that sound file. Try WAV, MP3, OGG or M4A.');
}

// ---------- Spectrogram ----------

const PRESETS = [[0, 1000], [0, 2000], [0, 4000], [0, 8000], [0, 12000], [4000, 12000], [8000, 16000], [12000, 20000], [16000, 22050]];

function niceStep(raw, steps) {
  return steps.find((s) => s >= raw) || steps[steps.length - 1];
}

export function spectrogramPage(form, output, { session }) {
  const status = statusLine();
  let sound = null;
  let spec = null;
  let view = { t0: 0, span: 1, fLo: 0, fHi: 22050 };
  let frame = 0;
  let building = 0;

  const theme = document.documentElement.dataset.theme;
  const dark = () => theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const canvas = h('canvas', { class: 'media-spectro', tabindex: '0', role: 'img', 'aria-label': 'Spectrogram' });
  const wrap = h('div', { class: 'media-spectro-wrap', hidden: true }, canvas,
    h('p', { class: 'muted small media-hint' }, 'Drag the picture, or use the arrow keys, to move along the sound; + and − zoom.'));
  const sizeSel = h('select', { class: 'select' },
    h('option', { value: '512' }, 'Sharp in time'), h('option', { value: '1024' }, 'Balanced'),
    h('option', { value: '2048' }, 'Sharp in pitch'), h('option', { value: '4096' }, 'Very sharp in pitch'));
  sizeSel.value = '1024';
  const colourSel = h('select', { class: 'select' },
    h('option', { value: 'dark' }, 'Dark on light'), h('option', { value: 'light' }, 'Light on dark'), h('option', { value: 'heat' }, 'Heat colours'));
  colourSel.value = dark() ? 'light' : 'dark';
  const floor = h('input', { type: 'range', class: 'range', min: '-120', max: '-30', value: '-90' });
  const freqSel = h('select', { class: 'select' });
  const pos = h('input', { type: 'range', class: 'range', min: '0', max: '1000', value: '0' });
  const zoomIn = h('button', { type: 'button', class: 'button button--small' }, icon(['M5 12h14M12 5v14'], { size: 16 }), 'Zoom in');
  const zoomOut = h('button', { type: 'button', class: 'button button--small' }, icon(['M5 12h14'], { size: 16 }), 'Zoom out');
  const whole = h('button', { type: 'button', class: 'button button--small' }, 'Whole sound');
  const controls = h('div', { class: 'media-spectro-controls', hidden: true },
    h('div', { class: 'button-row' }, zoomIn, zoomOut, whole),
    field('Position in the sound', pos),
    field('Pitches shown', freqSel));

  const palette = () => {
    const pal = new Uint8Array(256 * 3);
    if (colourSel.value === 'heat') return heatPalette();
    for (let v = 0; v < 256; v += 1) {
      const g = colourSel.value === 'dark' ? 255 - v : v;
      pal[v * 3] = pal[v * 3 + 1] = pal[v * 3 + 2] = g;
    }
    return pal;
  };

  const clampView = () => {
    const dur = sound.duration;
    view.span = Math.min(dur, Math.max(Math.min(dur, (spec.hop / spec.sampleRate) * 32), view.span));
    view.t0 = Math.max(0, Math.min(dur - view.span, view.t0));
    pos.value = String(dur > view.span ? Math.round((view.t0 / (dur - view.span)) * 1000) : 0);
  };

  const draw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };

  const render = () => {
    if (!spec || !session.live) return;
    clampView();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(50, Math.round(canvas.clientWidth * dpr));
    const H = Math.max(50, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(W, H);
    const { data: S, bins, frames, hop, size, sampleRate } = spec;
    const fps = sampleRate / hop;
    const binHz = sampleRate / size;
    // The level scale: values are FLOOR … 0 dB in 0 … 255; show floor … loudest.
    const lo = ((Number(floor.value) - FLOOR) / -FLOOR) * 255;
    const top = Math.max(lo + 4, ((Math.min(0, spec.maxDb) - FLOOR) / -FLOOR) * 255);
    const pal = palette();
    const lut = new Uint8Array(256);
    for (let v = 0; v < 256; v += 1) lut[v] = Math.max(0, Math.min(255, Math.round(((v - lo) / (top - lo)) * 255)));
    // Rows: the bins each pixel row covers (top = highest pitch).
    const rowA = new Int32Array(H);
    const rowB = new Int32Array(H);
    for (let y = 0; y < H; y += 1) {
      const fa = view.fHi - ((y + 1) * (view.fHi - view.fLo)) / H;
      const fb = view.fHi - (y * (view.fHi - view.fLo)) / H;
      rowA[y] = Math.max(0, Math.min(bins - 1, Math.floor(fa / binHz)));
      rowB[y] = Math.max(rowA[y] + 1, Math.min(bins, Math.ceil(fb / binHz)));
    }
    const col = new Uint8Array(bins);
    for (let x = 0; x < W; x += 1) {
      const ta = view.t0 + (x * view.span) / W;
      const tb = view.t0 + ((x + 1) * view.span) / W;
      const fa = Math.min(frames - 1, Math.floor(ta * fps));
      const fb = Math.max(fa + 1, Math.min(frames, Math.floor(tb * fps)));
      col.fill(0);
      for (let f = fa; f < fb; f += 1) {
        const row = f * bins;
        for (let b = 0; b < bins; b += 1) if (S[row + b] > col[b]) col[b] = S[row + b];
      }
      for (let y = 0; y < H; y += 1) {
        let m = 0;
        for (let b = rowA[y]; b < rowB[y]; b += 1) if (col[b] > m) m = col[b];
        const c = lut[m] * 3;
        const i = (y * W + x) * 4;
        img.data[i] = pal[c]; img.data[i + 1] = pal[c + 1]; img.data[i + 2] = pal[c + 2]; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Axes: seconds along the bottom, kHz up the left side, on small label boxes.
    const font = Math.round(11 * dpr);
    ctx.font = `600 ${font}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = 'middle';
    const labelBox = (text, x, y, align) => {
      const w = ctx.measureText(text).width + 6 * dpr;
      const bx = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillRect(bx, y - font * 0.7, w, font * 1.4);
      ctx.fillStyle = '#1E2A22';
      ctx.fillText(text, bx + 3 * dpr, y);
    };
    const tStep = niceStep(view.span / (W / (90 * dpr)), [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]);
    for (let s = Math.ceil(view.t0 / tStep) * tStep; s <= view.t0 + view.span; s += tStep) {
      const x = ((s - view.t0) / view.span) * W;
      ctx.fillStyle = 'rgba(196,98,29,0.9)';
      ctx.fillRect(x, H - 6 * dpr, Math.max(1, dpr), 6 * dpr);
      if (x > 30 * dpr && x < W - 30 * dpr) labelBox(seconds(Number(s.toFixed(3))), x, H - 14 * dpr, 'center');
    }
    const span = view.fHi - view.fLo;
    const fStep = niceStep(span / (H / (48 * dpr)), [100, 200, 250, 500, 1000, 2000, 2500, 5000]);
    for (let f = Math.ceil(view.fLo / fStep) * fStep; f <= view.fHi; f += fStep) {
      const y = H - ((f - view.fLo) / span) * H;
      if (y < 10 * dpr || y > H - 26 * dpr) continue;
      ctx.fillStyle = 'rgba(196,98,29,0.9)';
      ctx.fillRect(0, y, 6 * dpr, Math.max(1, dpr));
      labelBox(`${(f / 1000).toLocaleString(locale(), { maximumFractionDigits: 2 })} kHz`, 8 * dpr, y, 'left');
    }
    canvas.setAttribute('aria-label', t('Spectrogram from {a} to {b}, pitches {lo} to {hi} kHz', {
      a: seconds(view.t0), b: seconds(view.t0 + view.span),
      lo: (view.fLo / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }), hi: (view.fHi / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }),
    }));
  };

  const fillPresets = () => {
    const nyq = sound.sampleRate / 2;
    const list = [[0, nyq], ...PRESETS.filter(([, hi]) => hi <= nyq + 1)];
    const k = (x) => (x / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 });
    freqSel.replaceChildren(...list.map(([a, b], i) => h('option', { value: String(i) },
      raw(i === 0 ? t('All ({lo}–{hi} kHz)', { lo: k(a), hi: k(b) }) : `${k(a)}–${k(b)} kHz`))));
    freqSel.onchange = () => { [view.fLo, view.fHi] = list[Number(freqSel.value)]; draw(); };
    view.fLo = 0; view.fHi = nyq;
  };

  const build = async () => {
    if (!sound) return;
    building += 1;
    const mine = building;
    status.textContent = t('Drawing the spectrogram…');
    const s = await spectrogram(sound.samples, sound.sampleRate, {
      size: Number(sizeSel.value), floorDb: FLOOR,
      onProgress: (p) => { if (mine === building) status.textContent = t('Drawing the spectrogram… {p} %', { p: Math.round(p * 100) }); },
    });
    if (mine !== building || !session.live) return;
    spec = s;
    wrap.hidden = false;
    controls.hidden = false;
    status.textContent = t('{d} of sound. Text and pictures show up as shapes; zoom in to read them.', { d: seconds(sound.duration) });
    draw();
  };

  const load = async (file) => {
    status.textContent = t('Reading {name}…', { name: file.name });
    try {
      sound = await readSound(file);
    } catch (e) {
      readFailed(status, e);
      return;
    }
    if (!session.live) return;
    view = { t0: 0, span: sound.duration, fLo: 0, fHi: sound.sampleRate / 2 };
    fillPresets();
    await build();
  };

  const zoomBy = (k) => {
    if (!spec) return;
    const mid = view.t0 + view.span / 2;
    view.span *= k;
    view.t0 = mid - view.span / 2;
    draw();
  };
  zoomIn.addEventListener('click', () => zoomBy(0.5));
  zoomOut.addEventListener('click', () => zoomBy(2));
  whole.addEventListener('click', () => { if (spec) { view.t0 = 0; view.span = sound.duration; draw(); } });
  pos.addEventListener('input', () => { if (spec) { view.t0 = (Number(pos.value) / 1000) * (sound.duration - view.span); draw(); } });
  sizeSel.addEventListener('change', build);
  colourSel.addEventListener('change', draw);
  floor.addEventListener('input', draw);
  canvas.addEventListener('keydown', (e) => {
    if (!spec) return;
    const fSpan = view.fHi - view.fLo;
    const nyq = sound.sampleRate / 2;
    const moves = {
      ArrowLeft: () => { view.t0 -= view.span * 0.1; },
      ArrowRight: () => { view.t0 += view.span * 0.1; },
      ArrowUp: () => { const d = Math.min(nyq - view.fHi, fSpan * 0.25); view.fLo += d; view.fHi += d; },
      ArrowDown: () => { const d = Math.min(view.fLo, fSpan * 0.25); view.fLo -= d; view.fHi -= d; },
      '+': () => zoomBy(0.5), '=': () => zoomBy(0.5), '-': () => zoomBy(2), Home: () => { view.t0 = 0; }, End: () => { view.t0 = sound.duration; },
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    moves[e.key]();
    draw();
  });
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (spec) { drag = { x: e.clientX, t0: view.t0 }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.t0 = drag.t0 - ((e.clientX - drag.x) / canvas.clientWidth) * view.span;
    draw();
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  const onResize = () => draw();
  window.addEventListener('resize', onResize);
  session.add(() => window.removeEventListener('resize', onResize));

  form.replaceChildren(
    sectionTitle('Sound file'),
    fileButton('Choose a sound file', { accept: SOUND_TYPES, onFile: load }),
    field('Detail', sizeSel, 'Sharp in time shows quick changes; sharp in pitch separates close tones.'),
    field('Colours', colourSel),
    field('Quietest sound shown', floor),
    status,
    privacyNote('The sound is read on this device and never sent anywhere.'),
  );
  output.replaceChildren(wrap, controls);
}

// ---------- DTMF tones ----------

export function dtmfPage(form, output, { session, renderOutput, chain }) {
  const fileStatus = statusLine();
  const micStatus = statusLine();
  const bar = levelBar();
  const results = h('div', { class: 'media-results' });
  const micBtn = h('button', { type: 'button', class: 'button' }, 'Listen with the microphone');
  let stopMic = null;
  let heard = '';
  let player = null;

  const showKeys = (keys, note) => {
    results.replaceChildren(keys
      ? renderOutput({ text: keys, note }, chain)
      : h('div', { class: 'output' }, h('p', { class: 'muted' }, 'No DTMF tones found.')));
  };

  const fromFile = async (file) => {
    stopMic?.();
    fileStatus.textContent = t('Reading {name}…', { name: file.name });
    let sound;
    try { sound = await readSound(file); } catch (e) { readFailed(fileStatus, e); return; }
    if (!session.live) return;
    const r = decodeDtmf(sound.samples, sound.sampleRate);
    showKeys(r.keys, r.keys ? t('Times: {list}', { list: r.events.map((e) => `${e.key} ${seconds(Number(e.time.toFixed(2)))}`).join(', ') }) : '');
    fileStatus.textContent = r.keys ? t('Found {n} tones.', { n: r.keys.length }) : t('No DTMF tones found in this sound.');
  };

  const startMic = async () => {
    if (!canUseMicrophone()) { micStatus.textContent = t('This browser cannot use the microphone here. Pick a sound file instead.'); return; }
    micStatus.textContent = t('Starting the microphone…');
    heard = '';
    let det = null;
    try {
      // Only one start runs at a time (startStopButton ignores taps meanwhile).
      stopMic = await listenMicrophone(session, (samples, rate) => {
        det = det || createDtmfDetector(rate);
        bar.set(level(samples));
        const found = det.push(samples);
        if (found.length) {
          heard += found.map((e) => e.key).join('');
          showKeys(heard, '');
        }
      }, () => {
        stopMic = null;
        bar.hidden = true;
        micBtn.textContent = t('Listen with the microphone');
        micStatus.textContent = heard ? t('Stopped. Heard {n} tones.', { n: heard.length }) : t('Stopped. No tones heard.');
      });
    } catch (e) {
      stopMic = null;
      micStatus.textContent = e?.message === 'left' ? t('Stopped.') : mediaError(e, 'microphone');
      return;
    }
    bar.hidden = false;
    micBtn.textContent = t('Stop listening');
    micStatus.textContent = t('Listening… hold the phone near the sound.');
    results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Tones show up here as they are heard.')));
  };
  startStopButton(micBtn, { start: startMic, stop: () => stopMic?.(), isRunning: () => Boolean(stopMic) });

  // Playing tones for typed keys.
  const keysInput = h('input', { class: 'input input--mono', type: 'text', placeholder: 'e.g. 0701234567', inputmode: 'tel', spellcheck: 'false', autocapitalize: 'off' });
  const play = (keys) => {
    const clean = String(keys).toUpperCase().replace(/[^0-9A-D*#\s]/g, '');
    if (!clean.trim()) return;
    if (!player) {
      player = newAudioContext();
      if (!player) return;
      session.add(() => { player?.close?.().catch(() => {}); player = null; });
    }
    player.resume?.();
    const samples = dtmfSequence(clean, player.sampleRate);
    const buffer = player.createBuffer(1, samples.length, player.sampleRate);
    buffer.getChannelData(0).set(samples);
    const src = player.createBufferSource();
    src.buffer = buffer;
    src.connect(player.destination);
    src.start();
  };
  const pad = h('div', { class: 'dtmf-pad', role: 'group', 'aria-label': 'Keypad' },
    [...DTMF_KEYS.join('')].map((k) => h('button', {
      type: 'button', class: 'dtmf-key',
      onclick: () => { keysInput.value += k; play(k); },
    }, raw(k))));

  form.replaceChildren(
    sectionTitle('From a sound file'),
    fileButton('Choose a sound file', { accept: SOUND_TYPES, onFile: fromFile }),
    fileStatus,
    sectionTitle('From the microphone'),
    h('div', { class: 'button-row', hidden: !canUseMicrophone() }, micBtn),
    bar,
    micStatus,
    sectionTitle('Play tones'),
    field('Keys to play', keysInput),
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'button button--primary', onclick: () => play(keysInput.value) }, 'Play'),
      h('button', { type: 'button', class: 'button', onclick: () => { keysInput.value = ''; } }, 'Clear')),
    pad,
    privacyNote('Sound is read on this device. Nothing is recorded, saved or sent, and the microphone turns off when you stop or leave this page.'),
  );
  bar.hidden = true;
  output.replaceChildren(results);
  results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Pick a sound file or listen with the microphone.')));
}

// ---------- Morse from sound ----------

export function morseAudioPage(form, output, { session, renderOutput, chain }) {
  const fileStatus = statusLine();
  const micStatus = statusLine();
  const bar = levelBar();
  const results = h('div', { class: 'media-results' });
  const micBtn = h('button', { type: 'button', class: 'button' }, 'Listen with the microphone');
  const toneInput = h('input', { class: 'input', type: 'text', inputmode: 'numeric', placeholder: 'Found by itself', spellcheck: 'false' });
  let stopMic = null;
  let lastFile = null;

  const tone = () => { const f = Number(String(toneInput.value).replace(',', '.')); return f >= 100 && f <= 5000 ? f : 0; };

  const show = (r, live = false) => {
    if (!r.text && !r.morse) {
      results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, live ? 'Nothing heard yet.' : 'No clear Morse tone found.')));
      return;
    }
    const rows = [['Text', r.text], ['Morse', r.morse]];
    if (r.wpm) rows.push(['Speed', t('{n} words per minute', { n: r.wpm })]);
    if (r.freq) rows.push(['Tone', `${Math.round(r.freq)} Hz`]);
    results.replaceChildren(renderOutput({ rows }, chain));
  };

  const fromFile = async (file) => {
    stopMic?.();
    lastFile = file;
    fileStatus.textContent = t('Reading {name}…', { name: file.name });
    let sound;
    try { sound = await readSound(file); } catch (e) { readFailed(fileStatus, e); return; }
    if (!session.live) return;
    const r = decodeMorseAudio(sound.samples, sound.sampleRate, { freq: tone() });
    show(r);
    fileStatus.textContent = r.error ? t('No clear Morse tone found. If you know the tone, type it under Tone and try again.') : t('Decoded {name}.', { name: file.name });
  };

  const startMic = async () => {
    if (!canUseMicrophone()) { micStatus.textContent = t('This browser cannot use the microphone here. Pick a sound file instead.'); return; }
    micStatus.textContent = t('Starting the microphone…');
    let listener = null;
    let timer = 0;
    try {
      stopMic = await listenMicrophone(session, (samples, rate) => {
        listener = listener || createMorseListener(rate, { freq: tone() });
        bar.set(level(samples));
        listener.push(samples);
      }, () => {
        clearInterval(timer);
        stopMic = null;
        bar.hidden = true;
        micBtn.textContent = t('Listen with the microphone');
        micStatus.textContent = t('Stopped.');
        if (listener) show(listener.result());
      });
    } catch (e) {
      stopMic = null;
      micStatus.textContent = e?.message === 'left' ? t('Stopped.') : mediaError(e, 'microphone');
      return;
    }
    bar.hidden = false;
    micBtn.textContent = t('Stop listening');
    micStatus.textContent = t('Listening… hold the phone near the sound.');
    show({ text: '', morse: '' }, true);
    timer = setInterval(() => {
      if (!listener) return;
      const r = listener.result();
      if (r.error === 'listening') { micStatus.textContent = t('Listening… no steady tone yet.'); return; }
      micStatus.textContent = t('Listening to a tone of {f} Hz.', { f: Math.round(r.freq) });
      if (!r.error) show(r, true);
    }, 400);
  };
  const micControl = startStopButton(micBtn, { start: startMic, stop: () => stopMic?.(), isRunning: () => Boolean(stopMic) });
  toneInput.addEventListener('change', () => { if (lastFile && !stopMic && !micControl.starting) fromFile(lastFile); });

  form.replaceChildren(
    sectionTitle('From a sound file'),
    fileButton('Choose a sound file', { accept: SOUND_TYPES, onFile: fromFile }),
    fileStatus,
    sectionTitle('From the microphone'),
    h('div', { class: 'button-row', hidden: !canUseMicrophone() }, micBtn),
    bar,
    micStatus,
    field('Tone (Hz)', toneInput, 'Leave empty to find the tone by itself, or type it (e.g. 700) when other sounds are louder.'),
    privacyNote('Sound is read on this device. Nothing is recorded, saved or sent, and the microphone turns off when you stop or leave this page.'),
  );
  bar.hidden = true;
  output.replaceChildren(results);
  results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Pick a sound file or listen with the microphone.')));
}
