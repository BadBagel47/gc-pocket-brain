// The picture tools (F-015): picture information (EXIF and text in the file), colour
// layers for hidden text, and the QR and barcode reader (picture file or camera).

import { h, raw, field, icon, ICONS } from './dom.js';
import { t } from '../i18n.js';
import { readImageInfo, MAX_SCAN_BYTES } from '../lib/exif.js';
import { applyView, lsbText, VIEWS } from '../lib/imagefx.js';
import { readBarcodes } from '../lib/barcode.js';
import { formatDMM, parseCoordinate } from '../lib/coords.js';
import {
  fileButton, privacyNote, statusLine, sectionTitle, formatBytes, readPicture, paint,
  loadJsQR, barcodeDetector, stopStream, mediaError, canUseCamera, openStream, startStopButton,
  takePendingPicture, lastPictureButton,
} from './mediabase.js';

const PICTURE_TYPES = 'image/*,.jpg,.jpeg,.png,.gif,.webp,.heic';

// ---------- Picture information ----------

const KIND_TEXT = {
  'a zip file': 'a zip file', 'a PDF file': 'a PDF file', 'a RAR file': 'a RAR file', 'a 7z file': 'a 7z file',
  'another JPEG picture': 'another JPEG picture', 'another PNG picture': 'another PNG picture', 'a GIF picture': 'a GIF picture',
  'MP3 audio': 'MP3 audio', 'a RIFF file (WAV or WebP)': 'a RIFF file (WAV or WebP)', 'Ogg audio': 'Ogg audio', text: 'text',
};

export function exifPage(form, output, { session, renderOutput, chain }) {
  const status = statusLine();
  let file = null;
  let preview = '';
  const minSel = h('select', { class: 'select' },
    h('option', { value: '5' }, '5 characters'), h('option', { value: '8' }, '8 characters'), h('option', { value: '12' }, '12 characters'));
  minSel.value = '8';
  const empty = () => output.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Pick a picture to see what it holds.')));

  // The preview is freed when the page is left (not when the app is only hidden).
  session.onLeave(() => { if (preview) URL.revokeObjectURL(preview); preview = ''; });

  const run = async () => {
    if (!file) return;
    if (file.size > MAX_SCAN_BYTES) {
      status.textContent = t('That file is too large (over 100 MB) to read here.');
      return;
    }
    status.textContent = t('Reading {name}…', { name: file.name });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await readImageInfo(bytes, { minLength: Number(minSel.value) });
      if (!session.live) return;
      show(info, bytes.length);
      status.textContent = info.format === 'unknown'
        ? t('Not a JPEG, PNG, WebP or GIF picture: only the readable text is listed.')
        : t('Read {name}.', { name: file.name });
    } catch {
      status.textContent = t('Could not read that file.');
    }
  };

  const show = (info, size) => {
    if (preview) URL.revokeObjectURL(preview);
    preview = info.format !== 'unknown' ? URL.createObjectURL(file) : '';
    const parts = [];
    if (preview) parts.push(h('img', { class: 'media-preview', src: preview, alt: 'The chosen picture' }));
    const rows = [];
    if (info.gps) rows.push(['Position', formatDMM(info.gps)]);
    if (info.date) rows.push(['Taken', info.date]);
    if (info.camera) rows.push(['Camera', info.camera]);
    const dims = info.width && info.height ? ` · ${info.width} × ${info.height}` : '';
    rows.push(['File', `${file.name} · ${info.format === 'unknown' ? t('unknown type') : info.format}${dims} · ${formatBytes(size)}`]);
    parts.push(renderOutput({ rows, ...(info.gps ? { point: info.gps } : {}), note: info.gps ? '' : t('No GPS position in this file.') }, chain));

    if (info.trailing?.camera) {
      parts.push(h('p', { class: 'muted small media-note' }, icon(ICONS.info, { size: 16 }),
        h('span', {}, raw(t('{size} after the end of the picture, starting at byte {offset}: a second picture made by the camera. Phones store a depth map or a preview like this; it is normal and not a hidden file.', { size: formatBytes(info.trailing.length), offset: info.trailing.offset })))));
    } else if (info.trailing) {
      const what = info.trailing.kind ? t(KIND_TEXT[info.trailing.kind] || info.trailing.kind) : t('unknown data');
      parts.push(h('p', { class: 'warning media-warning' }, icon(ICONS.info, { size: 18 }),
        h('span', {}, raw(t('{size} after the end of the picture, starting at byte {offset}: {what}. Puzzle owners sometimes hide a file or a message there.', { size: formatBytes(info.trailing.length), offset: info.trailing.offset, what })))));
    }

    if (info.fields.length) {
      parts.push(sectionTitle('Picture details (EXIF)'));
      parts.push(renderOutput({ table: { head: ['Field', 'Value'], rows: info.fields.map((f) => [f.label.startsWith('EXIF tag') ? f.label.replace('EXIF tag', t('EXIF tag')) : t(f.label), f.value]) } }, chain));
    }

    const texts = [
      ...info.comments.map((c) => [t(info.format === 'GIF' ? 'GIF comment' : 'JPEG comment'), c]),
      ...info.texts.map((x) => [x.label === 'GIF text' ? t('GIF text') : x.label, x.value === '(compressed text that could not be read)' ? t(x.value) : x.value]),
      ...info.xmpFields.map(([k, v]) => [k, v]),
    ];
    if (texts.length) {
      parts.push(sectionTitle('Comments and other text'));
      parts.push(renderOutput({ table: { head: ['Where', 'Text'], rows: texts } }, chain));
    }

    const strings = info.strings;
    const det = h('details', { class: 'media-details' },
      h('summary', {}, icon(['M9 6l6 6-6 6'], { size: 16 }), raw(t('All readable text in the file ({n})', { n: strings.length }))),
      strings.length
        ? renderOutput({ table: { head: ['Byte', 'Text'], rows: strings.map((s) => [info.trailing && s.offset >= info.trailing.offset ? `${s.offset} *` : String(s.offset), s.text]) },
          note: info.trailing ? t('* after the end of the picture') : '' }, chain)
        : h('p', { class: 'muted small' }, 'No readable text found.'));
    parts.push(sectionTitle('Text anywhere in the file'), det);
    output.replaceChildren(...parts);
  };

  minSel.addEventListener('change', run);
  form.replaceChildren(
    sectionTitle('Picture'),
    fileButton('Choose a picture', { onFile: (f) => { file = f; run(); } }),
    lastPictureButton((f) => { file = f; run(); }),
    privacyNote('Read on this device, never sent anywhere.'),
    h('p', { class: 'muted small media-hint' }, 'Any file can be read. On an iPhone, pick photos from Files: the photo library may remove the position.'),
    field('Shortest text to list', minSel),
    status,
  );
  empty();
  // A picture handed over from a share or a cache page (F-037, F-038) loads at once.
  { const handed = takePendingPicture(); if (handed) ((f) => { file = f; run(); })(handed); }
}

// ---------- Colour layers ----------

export function layersPage(form, output, { session }) {
  const status = statusLine();
  let pic = null;
  let frame = 0;
  const canvas = h('canvas', { class: 'media-canvas', role: 'img', 'aria-label': 'The picture in the chosen view' });
  const wrap = h('div', { class: 'media-canvas-wrap' }, canvas);
  const found = h('div', { class: 'media-found' });
  const viewSel = h('select', { class: 'select' }, VIEWS.map(([id, label]) => h('option', { value: id }, label)));
  const chanSel = h('select', { class: 'select' },
    h('option', { value: 'r' }, 'Red'), h('option', { value: 'g' }, 'Green'), h('option', { value: 'b' }, 'Blue'),
    h('option', { value: 'a' }, 'Transparency'), h('option', { value: 'rgb' }, 'All three in colour'));
  const bitSel = h('select', { class: 'select' }, Array.from({ length: 8 }, (_, b) => h('option', { value: String(b) },
    b === 0 ? '0 (lowest)' : b === 7 ? '7 (highest)' : String(b))));
  const black = h('input', { type: 'range', class: 'range', min: '0', max: '254', value: '0' });
  const white = h('input', { type: 'range', class: 'range', min: '1', max: '255', value: '255' });
  const zoomSel = h('select', { class: 'select' },
    h('option', { value: 'fit' }, 'Fit the screen'), h('option', { value: '1' }, '1×'), h('option', { value: '2' }, '2×'),
    h('option', { value: '4' }, '4×'), h('option', { value: '8' }, '8×'));
  const bitsRow = h('div', { class: 'grid-2 media-bits', hidden: true }, field('Colour', chanSel), field('Bit', bitSel));
  const step = (d) => {
    const i = VIEWS.findIndex(([id]) => id === viewSel.value);
    viewSel.value = VIEWS[(i + d + VIEWS.length) % VIEWS.length][0];
    draw();
  };
  const levelText = h('span', { class: 'mono small' });

  const draw = () => {
    bitsRow.hidden = viewSel.value !== 'bits';
    if (Number(black.value) >= Number(white.value)) black.value = String(Number(white.value) - 1);
    levelText.textContent = `${black.value} – ${white.value}`;
    if (!pic) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!session.live) return;
      const out = applyView(pic.img, viewSel.value, { bit: Number(bitSel.value), bitChannel: chanSel.value, black: Number(black.value), white: Number(white.value) });
      paint(canvas, out);
      const label = viewSel.value === 'bits'
        ? t('Bit plane {bit}, {channel}', { bit: bitSel.value, channel: chanSel.options[chanSel.selectedIndex].text.toLowerCase() })
        : viewSel.options[viewSel.selectedIndex].text;
      canvas.setAttribute('aria-label', t('The picture: {view}', { view: label }));
      zoom();
    });
  };
  const zoom = () => {
    const z = zoomSel.value;
    wrap.classList.toggle('media-canvas-wrap--zoom', z !== 'fit');
    canvas.style.width = z === 'fit' || !pic ? '' : `${pic.img.width * Number(z) / (window.devicePixelRatio || 1)}px`;
  };

  const load = async (file) => {
    status.textContent = t('Reading {name}…', { name: file.name });
    try {
      pic = await readPicture(file);
      if (!session.live) return;
      const hidden = [];
      for (const ch of ['rgb', 'r', 'g', 'b']) {
        const text = lsbText(pic.img, { channels: ch, bit: 0 });
        if (text) { hidden.push([t({ rgb: 'Lowest bits of red, green and blue', r: 'Lowest bit of red', g: 'Lowest bit of green', b: 'Lowest bit of blue' }[ch]), text]); break; }
      }
      found.replaceChildren(...[
        hidden.length ? h('div', { class: 'output' }, h('p', { class: 'label' }, 'Text hidden in the lowest bits'),
          h('dl', { class: 'rows' }, hidden.map(([k, v]) => h('div', {}, h('dt', {}, raw(k)), h('dd', {}, raw(v)))))) : null,
        pic.scaled ? h('p', { class: 'muted small' }, 'The picture was very large and is shown smaller; bit planes may look noisy.') : null].filter(Boolean));
      status.textContent = t('{w} × {h} pixels. Pick a view, or step through them with the arrows.', { w: pic.naturalWidth, h: pic.naturalHeight });
      wrap.hidden = false;
      draw();
    } catch {
      status.textContent = t('Could not read that picture. Try a JPEG, PNG, GIF or WebP file.');
    }
  };

  for (const el of [viewSel, chanSel, bitSel]) el.addEventListener('change', draw);
  for (const el of [black, white]) el.addEventListener('input', draw);
  zoomSel.addEventListener('change', zoom);
  form.replaceChildren(
    sectionTitle('Picture'),
    fileButton('Choose a picture', { accept: PICTURE_TYPES, onFile: load }),
    lastPictureButton(load),
    privacyNote('Read on this device, never sent anywhere.'),
    field('View', viewSel),
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'button button--small', onclick: () => step(-1) }, icon(['M15 5l-7 7 7 7'], { size: 16 }), 'Previous view'),
      h('button', { type: 'button', class: 'button button--small', onclick: () => step(1) }, 'Next view', icon(['M9 5l7 7-7 7'], { size: 16 }))),
    bitsRow,
    field('Black point', black),
    field('White point', white),
    h('div', { class: 'media-levels' }, h('span', { class: 'muted small' }, 'Contrast range'), levelText,
      h('button', { type: 'button', class: 'button button--small', onclick: () => { black.value = '0'; white.value = '255'; draw(); } }, 'Reset contrast')),
    field('Zoom', zoomSel),
    status,
  );
  wrap.hidden = true;
  output.replaceChildren(wrap, found,
    h('p', { class: 'muted small media-hint' }, 'Tip: the lowest bit planes (0 and 1) show text hidden in tiny colour differences; "Random colours" shows shapes in areas that look like one colour.'),
    h('p', { class: 'muted small media-hint' }, 'The browser loses the colour of fully transparent pixels and rounds it in partly transparent ones, so bits hidden there cannot be shown.'));
  draw();  // A picture handed over from a share or a cache page (F-037, F-038) loads at once.
  { const handed = takePendingPicture(); if (handed) load(handed); }
}

// ---------- QR and barcode reader ----------

const FORMAT_NAMES = {
  qr_code: 'QR code', ean_13: 'EAN-13', ean_8: 'EAN-8', upc_a: 'UPC-A', upc_e: 'UPC-E', code_128: 'Code 128', code_39: 'Code 39',
  code_93: 'Code 93', codabar: 'Codabar', itf: 'ITF', data_matrix: 'Data Matrix', aztec: 'Aztec', pdf417: 'PDF417',
};

/** A canvas holding the picture scaled to at most maxSide pixels on its longer side. */
function scaledCanvas(source, w, hgt, maxSide) {
  const s = Math.min(1, maxSide / Math.max(w, hgt));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(hgt * s));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/** All codes on a canvas: the browser's detector first, else jsQR and our barcode reader. */
export async function detectCodes(canvas, { thorough = true } = {}) {
  const results = [];
  const add = (format, text) => { if (text && !results.some((r) => r.text === text && r.format === format)) results.push({ format, text }); };
  const det = await barcodeDetector();
  if (det) {
    try { for (const c of await det.detect(canvas)) add(FORMAT_NAMES[c.format] || c.format, c.rawValue); } catch { /* fall back */ }
  }
  if (!results.length) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    try {
      const jsQR = await loadJsQR();
      const q = jsQR(img.data, img.width, img.height, { inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert' });
      if (q) add('QR code', q.data || (q.binaryData ? String.fromCharCode(...q.binaryData) : ''));
    } catch { /* no QR reader */ }
    for (const b of readBarcodes(img, { lines: thorough ? 25 : 9 })) add(b.format, b.text);
  }
  return results;
}

function pointIn(text) {
  const geo = String(text).match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
  if (geo) {
    const lat = Number(geo[1]);
    const lon = Number(geo[2]);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  }
  if (text.length > 60 || !/[NSEW°]|\d+\.\d+.*\d+\.\d+/i.test(text)) return null;
  return parseCoordinate(text);
}

export function qrPage(form, output, { session, renderOutput, chain }) {
  const status = statusLine();
  const video = h('video', { class: 'media-video', playsinline: true, muted: true, autoplay: true, 'aria-label': 'Camera picture' });
  video.muted = true;
  const camWrap = h('div', { class: 'media-camera', hidden: true }, video, h('div', { class: 'media-camera__aim', 'aria-hidden': 'true' }));
  const results = h('div', { class: 'media-results' });
  const camBtn = h('button', { type: 'button', class: 'button' }, icon(ICONS.camera, { size: 18 }), 'Scan with the camera');
  let stopCamera = null;

  const show = (found, source) => {
    if (!found.length) {
      results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, source === 'file'
        ? 'No QR code or barcode found. Try a sharper picture, or crop it to the code.' : 'Nothing found yet.')));
      return;
    }
    results.replaceChildren(...found.map((r) => {
      const point = r.format === 'QR code' ? pointIn(r.text) : null;
      const box = renderOutput({ text: r.text, note: t('Read as {format}', { format: r.format === 'QR code' ? t('QR code') : r.format }), ...(point ? { point } : {}) }, chain);
      if (/^https?:\/\/\S+$/i.test(r.text)) {
        const link = h('a', { class: 'button button--small', href: r.text, target: '_blank', rel: 'noopener noreferrer' }, icon(ICONS.link, { size: 16 }), 'Open the link');
        (box.querySelector('.output__actions') || box).append(link);
      }
      return box;
    }));
  };

  const fromFile = async (file) => {
    stopCamera?.();
    status.textContent = t('Reading {name}…', { name: file.name });
    try {
      const pic = await readPicture(file, 8_000_000);
      const full = document.createElement('canvas');
      paint(full, pic.img);
      let found = await detectCodes(scaledCanvas(full, full.width, full.height, 1200));
      if (!found.length && Math.max(full.width, full.height) > 1200) found = await detectCodes(scaledCanvas(full, full.width, full.height, 2400));
      if (!session.live) return;
      show(found, 'file');
      status.textContent = found.length ? t('Found {n}.', { n: found.length }) : t('Nothing found in the picture.');
    } catch {
      status.textContent = t('Could not read that picture. Try a JPEG, PNG, GIF or WebP file.');
    }
  };

  const startCamera = async () => {
    if (!canUseCamera()) { status.textContent = t('This browser cannot use the camera here. Pick a picture instead.'); return; }
    status.textContent = t('Starting the camera…');
    let stream;
    try {
      // openStream stops the stream at once if the page was left or the app hidden meanwhile.
      ({ stream } = await openStream(session, { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }));
    } catch (e) {
      status.textContent = e?.message === 'left' ? t('Camera stopped.') : mediaError(e, 'camera');
      return;
    }
    let running = true;
    let timer = 0;
    let remove = () => {};
    const stop = () => {
      if (!running) return;
      running = false;
      clearTimeout(timer);
      stopStream(stream);
      video.srcObject = null;
      camWrap.hidden = true;
      camBtn.replaceChildren(icon(ICONS.camera, { size: 18 }), t('Scan with the camera'));
      stopCamera = null;
      remove();
    };
    stopCamera = () => { stop(); status.textContent = t('Camera stopped.'); };
    remove = session.add(() => { stop(); status.textContent = t('Camera stopped.'); });
    video.srcObject = stream;
    camWrap.hidden = false;
    camBtn.replaceChildren(icon(['M6 6h12v12H6z'], { size: 18 }), t('Stop the camera'));
    try { await video.play(); } catch { /* autoplay with muted video normally works */ }
    if (!running) return;
    status.textContent = t('Point the camera at a QR code or barcode.');
    const tick = async () => {
      if (!running) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const c = scaledCanvas(video, video.videoWidth, video.videoHeight, 800);
        const found = await detectCodes(c, { thorough: false });
        if (!running) return;
        if (found.length) {
          stop();
          show(found, 'camera');
          status.textContent = t('Found {n}. The camera is off again.', { n: found.length });
          navigator.vibrate?.(60);
          return;
        }
      }
      timer = setTimeout(tick, 200);
    };
    tick();
  };

  // Taps while the camera is starting are ignored, so two taps never open two streams.
  startStopButton(camBtn, { start: startCamera, stop: () => stopCamera?.(), isRunning: () => Boolean(stopCamera) });
  form.replaceChildren(
    sectionTitle('Picture or camera'),
    h('div', { class: 'button-row media-buttons' },
      fileButton('Choose a picture', { accept: PICTURE_TYPES, onFile: fromFile }),
      lastPictureButton(fromFile),
      canUseCamera() ? camBtn : null),
    status,
    privacyNote('Pictures and camera images are read on this device. Nothing is saved or sent, and the camera turns off when a code is found or you leave this page.'),
  );
  output.replaceChildren(camWrap, results);
  results.replaceChildren(h('div', { class: 'output' }, h('p', { class: 'muted' }, 'Pick a picture of the code, or scan it with the camera.')));
  // A picture handed over from a share or a cache page (F-037, F-038) loads at once.
  { const handed = takePendingPicture(); if (handed) (fromFile)(handed); }
}
